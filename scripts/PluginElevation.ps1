# Windows operator privilege checks for Plugin lifecycle commands.
function Test-PluginIsElevated {
    [CmdletBinding()]
    param()
    $Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    return ([Security.Principal.WindowsPrincipal]$Identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Test-PluginCanTerminateProcess {
    [CmdletBinding()]
    param([Parameter(Mandatory=$true)][int]$ProcessId)
    if (-not (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) { return $true }
    try {
        if (-not ('OngoingUnderstanding.PluginProcessStopAccess' -as [type])) {
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace OngoingUnderstanding {
    public static class PluginProcessStopAccess {
        [DllImport("kernel32.dll",SetLastError=true)]
        private static extern IntPtr OpenProcess(uint desiredAccess, bool inheritHandle, uint processId);
        [DllImport("kernel32.dll",SetLastError=true)]
        private static extern bool CloseHandle(IntPtr processHandle);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
        private static extern bool QueryFullProcessImageName(IntPtr handle, uint flags, System.Text.StringBuilder value, ref uint size);
        [DllImport("kernel32.dll",SetLastError=true)]
        private static extern bool GetProcessTimes(IntPtr handle, out long created, out long exited, out long kernel, out long user);
        [DllImport("kernel32.dll",SetLastError=true)]
        private static extern bool TerminateProcess(IntPtr handle, uint exitCode);
        public static string TerminateVerified(int pid, string expectedImage, long expectedCreationUtcTicks) {
            // Only PROCESS_TERMINATE + PROCESS_QUERY_LIMITED_INFORMATION are required.
            // Retaining the handle eliminates PID-reuse between checking and termination.
            IntPtr handle=OpenProcess(0x1001,false,(uint)pid);
            if(handle==IntPtr.Zero) return "OPEN_FAILED:"+Marshal.GetLastWin32Error();
            try {
                uint length=32768;
                var text=new System.Text.StringBuilder((int)length);
                if(!QueryFullProcessImageName(handle,0,text,ref length))
                    return "IMAGE_QUERY_FAILED:"+Marshal.GetLastWin32Error();
                if(!string.Equals(System.IO.Path.GetFullPath(text.ToString()),System.IO.Path.GetFullPath(expectedImage),StringComparison.OrdinalIgnoreCase))
                    return "IMAGE_MISMATCH";
                long created,exited,kernel,user;
                if(!GetProcessTimes(handle,out created,out exited,out kernel,out user))
                    return "CREATE_TIME_QUERY_FAILED:"+Marshal.GetLastWin32Error();
                long actualTicks=DateTime.FromFileTimeUtc(created).Ticks;
                if(Math.Abs(actualTicks-expectedCreationUtcTicks)>TimeSpan.TicksPerSecond)
                    return "CREATION_TIME_MISMATCH";
                if(!TerminateProcess(handle,0))
                    return "TERMINATE_FAILED:"+Marshal.GetLastWin32Error();
                return "TERMINATED";
            } finally { CloseHandle(handle); }
        }
        public static bool CanTerminate(int pid) {
            IntPtr handle=OpenProcess(0x1001,false,(uint)pid); // PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION
            if(handle==IntPtr.Zero) return false;
            CloseHandle(handle);
            return true;
        }
    }
}
'@ -ErrorAction Stop
        }
        return [OngoingUnderstanding.PluginProcessStopAccess]::CanTerminate($ProcessId)
    } catch {
        return $false
    }
}

function Invoke-PluginTerminateVerifiedProcess {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory=$true)][int]$ProcessId,
        [Parameter(Mandatory=$true)][string]$ExpectedPath,
        [Parameter(Mandatory=$true)][DateTime]$ExpectedCreationTime
    )
    $Path = Get-PluginCanonicalProcessPath -ImagePath $ExpectedPath
    if (-not $Path) { throw "Refusing to terminate PID ${ProcessId}: process executable path cannot be verified." }
    # The native helper checks the image and creation timestamp on the SAME
    # process handle that it terminates. This requests fewer privileges than
    # System.Diagnostics.Process.Kill used by Stop-Process on some Windows builds.
    $Status = [OngoingUnderstanding.PluginProcessStopAccess]::TerminateVerified(
        $ProcessId, $Path, $ExpectedCreationTime.ToUniversalTime().Ticks
    )
    if ($Status -ne 'TERMINATED') {
        if (-not (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) { return }
        throw "Verified Plugin PID ${ProcessId} not terminated: $Status"
    }
}

function Invoke-PluginElevatedOperatorScript {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory=$true)][ValidateSet('Stop-Plugin.ps1','Restart-Plugin.ps1')][string]$ScriptName,
        [Parameter(Mandatory=$true)][string]$Root,
        [string[]]$Options = @()
    )
    if (Test-PluginIsElevated) {
        throw 'Process termination was denied even in an elevated session. Check ownership/security software; no unsafe fallback will be attempted.'
    }
    $Path = Join-Path $Root $ScriptName
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Cannot elevate missing Plugin script: $Path" }
    $Powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if (-not (Test-Path -LiteralPath $Powershell -PathType Leaf)) { throw 'Windows PowerShell not found' }
    $Extras = if($Options.Count) { ' ' + ($Options -join ' ') } else { '' }
    $Parameters = '-NoProfile -ExecutionPolicy Bypass -File "'+$Path+'" -Elevated'+$Extras
    Write-Host 'Windows denied permission to terminate the verified Plugin process.'
    Write-Host 'Requesting Administrator approval through Windows User Account Control (UAC)...'
    try {
        $ElevatedProcess = Start-Process -FilePath $Powershell -Verb RunAs -ArgumentList $Parameters -WorkingDirectory $Root -PassThru -ErrorAction Stop
    } catch {
        throw ('Administrator approval was canceled or unavailable: '+$_.Exception.Message+'. The Plugin was not stopped.')
    }
    # Wait for only this operator PowerShell process. Restart creates a
    # long-lived tunnel descendant, so Start-Process -Wait is inappropriate.
    if (-not $ElevatedProcess.WaitForExit(120000)) {
        throw "Elevated $ScriptName did not exit within 120 seconds. Inspect its console and Plugin status."
    }
    if ($ElevatedProcess.ExitCode -ne 0) {
        throw ("Elevated $ScriptName returned exit code $($ElevatedProcess.ExitCode). See the Administrator console for details.")
    }
    Write-Host ("Elevated $ScriptName completed.")
}
