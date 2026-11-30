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
