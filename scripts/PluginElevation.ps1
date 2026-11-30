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
        public static bool CanTerminate(int pid) {
            IntPtr handle=OpenProcess(0x0001,false,(uint)pid); // PROCESS_TERMINATE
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
