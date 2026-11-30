# Shared fail-closed tunnel identity validation for Windows / PowerShell 5.1.
# Windows may return an empty Get-Process.Path (or deny access); never pass
# an unverified process image path to [IO.Path]::GetFullPath().
function Get-PluginCanonicalProcessPath {
    [CmdletBinding()]
    param([AllowNull()][AllowEmptyString()][string]$ImagePath)
    if ([string]::IsNullOrWhiteSpace($ImagePath)) { return $null }
    if (-not [IO.Path]::IsPathRooted($ImagePath.Trim())) { return $null }
    try { return [IO.Path]::GetFullPath($ImagePath.Trim()) }
    catch { return $null }
}

function Get-PluginProcessImageFromWin32 {
    [CmdletBinding()]
    param([Parameter(Mandatory=$true)][int]$ProcessId)
    # QueryFullProcessImageName needs only PROCESS_QUERY_LIMITED_INFORMATION.
    # It can work when Get-Process.Path or CIM ExecutablePath are inaccessible.
    try {
        if (-not ('OngoingUnderstanding.PluginProcessImageReader' -as [type])) {
            Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace OngoingUnderstanding {
  public static class PluginProcessImageReader {
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder value, ref uint length);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool CloseHandle(IntPtr handle);
    public static string GetPath(int pid) {
      IntPtr h = OpenProcess(0x1000, false, (uint)pid);
      if (h == IntPtr.Zero) return null;
      try {
        uint capacity=32768;
        var builder=new StringBuilder((int)capacity);
        return QueryFullProcessImageName(h, 0, builder, ref capacity)
          ? builder.ToString() : null;
      } finally { CloseHandle(h); }
    }
  }
}
'@ -ErrorAction Stop
        }
        return Get-PluginCanonicalProcessPath -ImagePath ([OngoingUnderstanding.PluginProcessImageReader]::GetPath($ProcessId))
    } catch {
        return $null
    }
}

function Get-PluginTunnelProcessIdentity {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory=$true)][ValidateRange(1,2147483647)][int]$ProcessId,
        [Parameter(Mandatory=$true)][string]$ExpectedPath,
        [switch]$SkipPrimaryPath
    )
    $Expected = Get-PluginCanonicalProcessPath -ImagePath $ExpectedPath
    if (-not $Expected) {
        throw 'Plugin tunnel executable path is missing or invalid. Check the installation folder.'
    }

    $Process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if (-not $Process) {
        return [pscustomobject]@{
            State = 'stopped'; Running = $false; Owned = $false
            ProcessId = $ProcessId; ImagePath = $null
            Reason = 'PID not running'
        }
    }

    $Candidates = @()
    if (-not $SkipPrimaryPath) {
        try {
            $Primary = Get-PluginCanonicalProcessPath -ImagePath ([string]$Process.Path)
            if ($Primary) { $Candidates += [pscustomobject]@{ Source='Get-Process'; Value=$Primary } }
        } catch { }
    }

    # CIM is a supported Windows fallback when Process.Path is empty or unreadable.
    # Only query CIM if required, avoiding redundant process lookups.
    if ($Candidates.Count -eq 0) {
        try {
            $CimProcess = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction Stop
            if ($CimProcess) {
                $FromCim = Get-PluginCanonicalProcessPath -ImagePath ([string]$CimProcess.ExecutablePath)
                if ($FromCim) { $Candidates += [pscustomobject]@{ Source='Win32_Process'; Value=$FromCim } }
            }
        } catch { }
    }

    if ($Candidates.Count -eq 0) {
        $Native = Get-PluginProcessImageFromWin32 -ProcessId $ProcessId
        if ($Native) {
            $Candidates += [pscustomobject]@{ Source='QueryFullProcessImageName'; Value=$Native }
        }
    }
    if ($Candidates.Count -eq 0) {
        if (-not (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
            return [pscustomobject]@{
                State='stopped'; Running=$false; Owned=$false; ProcessId=$ProcessId
                ImagePath=$null; Reason='PID exited during identity verification'
            }
        }
        return [pscustomobject]@{
            State = 'unverified'; Running = $true; Owned = $false
            ProcessId = $ProcessId; ImagePath = $null
            Reason = 'Windows did not provide a readable executable path through Get-Process or CIM'
        }
    }
    $Actual = $Candidates[0].Value
    $Match = [string]::Equals($Actual,$Expected,[StringComparison]::OrdinalIgnoreCase)
    return [pscustomobject]@{
        State = $(if($Match){'owned'}else{'foreign'})
        Running = $true; Owned = $Match; ProcessId = $ProcessId
        ImagePath = $Actual; Reason = $Candidates[0].Source
    }
}

# A PID alone is not sufficient to prove parentage: Windows retains ParentProcessId
# even after the original parent has exited, and IDs can subsequently be reused.
# Compare each child's start time to its actual parent's start time to exclude
# unrelated older system processes (csrss/winlogon/dwm etc.).
function Get-PluginVerifiedDescendants {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory=$true)][int]$RootProcessId,
        [Parameter(Mandatory=$true)][object[]]$ProcessSnapshot
    )
    $RootProcess = @($ProcessSnapshot | Where-Object { [int]$_.ProcessId -eq $RootProcessId } | Select-Object -First 1)
    if ($RootProcess.Count -ne 1) { throw "Cannot obtain the running Plugin process creation time for PID $RootProcessId" }
    $AllowNames = @('node.exe','codex.exe','conhost.exe','cloudflared.exe','cmd.exe','powershell.exe','pwsh.exe')
    $Seen = New-Object 'System.Collections.Generic.HashSet[int]'
    [void]$Seen.Add($RootProcessId)
    $Queue = New-Object 'System.Collections.ArrayList'
    [void]$Queue.Add([pscustomobject]@{
        ProcessId=$RootProcessId
        Started=[DateTime]$RootProcess[0].CreationDate
        Depth=0
    })
    $Found = New-Object 'System.Collections.ArrayList'
    for ($index = 0; $index -lt $Queue.Count; $index++) {
        $Parent = $Queue[$index]
        foreach ($Candidate in $ProcessSnapshot) {
            $ChildId = [int]$Candidate.ProcessId
            if ([int]$Candidate.ParentProcessId -ne [int]$Parent.ProcessId -or $Seen.Contains($ChildId)) { continue }
            $Created = [DateTime]$Candidate.CreationDate
            if ($Created -lt $Parent.Started) {
                # Stale parent PID points to a different lifetime, not our child.
                continue
            }
            if ([string]$Candidate.Name -notin $AllowNames) {
                throw "Unrecognized live descendant PID $ChildId ($($Candidate.Name)). Refusing unsafe process-tree shutdown."
            }
            [void]$Seen.Add($ChildId)
            $Item = [pscustomobject]@{
                ProcessId=$ChildId
                ParentProcessId=[int]$Parent.ProcessId
                Started=$Created
                Name=[string]$Candidate.Name
                Depth=[int]$Parent.Depth + 1
            }
            [void]$Found.Add($Item)
            [void]$Queue.Add([pscustomobject]@{
                ProcessId=$ChildId
                Started=$Created
                Depth=[int]$Item.Depth
            })
        }
    }
    return $Found.ToArray()
}
