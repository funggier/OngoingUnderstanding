[CmdletBinding()]
param(
  [ValidateRange(500,10000)][int]$DelayMilliseconds = 1500,
  [ValidateRange(5,120)][int]$ReadyTimeoutSeconds = 30,
  [switch]$Elevated
)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$CredentialHelper = Join-Path $Root 'scripts\SecureCredential.ps1'
$ConnectionHelper = Join-Path $Root 'scripts\ConnectionSettings.ps1'
$Worker = Join-Path $Root 'scripts\Restart-PluginWorker.ps1'
$IdentityHelper = Join-Path $Root 'scripts\PluginProcessIdentity.ps1'
$ElevationHelper = Join-Path $Root 'scripts\PluginElevation.ps1'
foreach($required in @($CredentialHelper,$ConnectionHelper,$Worker,$IdentityHelper,$ElevationHelper)) {
  if(-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing restart dependency: $required" }
}
. $CredentialHelper
. $ConnectionHelper
. $IdentityHelper
. $ElevationHelper

# A restart must be able to stop all verified tunnel descendants before
# scheduling a worker. Elevate the operator command through UAC only if needed.
$PidFile = Join-Path $Root 'runtime\launcher.pid'
if (Test-Path -LiteralPath $PidFile -PathType Leaf) {
  $TextPid = (Get-Content -LiteralPath $PidFile -Raw).Trim()
  $ExistingPid = 0
  if (-not [int]::TryParse($TextPid,[ref]$ExistingPid) -or $ExistingPid -le 0) {
    throw 'Invalid Plugin launcher PID file; refusing Restart.'
  }
  $ExistingIdentity = Get-PluginTunnelProcessIdentity -ProcessId $ExistingPid -ExpectedPath (Join-Path $Root 'tunnel-client.exe')
  if ($ExistingIdentity.State -eq 'foreign') { throw 'Restart refused: launcher PID refers to another executable.' }
  $NeedElevation = $ExistingIdentity.State -eq 'unverified'
  if ($ExistingIdentity.Owned) {
    $Snapshot = @(Get-CimInstance Win32_Process -ErrorAction Stop)
    $Children = @(Get-PluginVerifiedDescendants -RootProcessId $ExistingPid -ProcessSnapshot $Snapshot)
    $CheckPids = @($ExistingPid) + @($Children | ForEach-Object { [int]$_.ProcessId })
    foreach ($CheckPid in $CheckPids) {
      if (-not (Test-PluginCanTerminateProcess -ProcessId ([int]$CheckPid))) { $NeedElevation = $true; break }
    }
  }
  if ($NeedElevation) {
    if ($Elevated -or (Test-PluginIsElevated)) {
      throw 'Restart requires termination rights that are not available in this Administrator context. No worker was started.'
    }
    Invoke-PluginElevatedOperatorScript -ScriptName 'Restart-Plugin.ps1' -Root $Root -Options @(
      '-DelayMilliseconds', [string]$DelayMilliseconds, '-ReadyTimeoutSeconds', [string]$ReadyTimeoutSeconds
    )
    return
  }
}
$Settings = Get-LConnectConnectionSettings -Root $Root
if(-not $Settings) { throw 'Connection settings missing: run Setup-Plugin.cmd' }
$Credential = Get-LConnectCredentialStatus -Root $Root
if(-not $Credential.exists -or -not $Credential.decrypt_pass) {
  throw 'Saved Windows DPAPI credential missing or not decryptable: run Setup-PluginCredential.cmd'
}
$PowerShellExe = (Get-Command powershell.exe -ErrorAction Stop).Source
$Command = "& '" + ($Worker -replace "'","''") + "' -Root '" + ($Root -replace "'","''") +
  "' -DelayMilliseconds $DelayMilliseconds -ReadyTimeoutSeconds $ReadyTimeoutSeconds"
$Encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Command))
$Arguments = @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',$Encoded)
$Job = Start-Process -FilePath $PowerShellExe -ArgumentList $Arguments -WorkingDirectory $Root -WindowStyle Hidden -PassThru
if(-not $Job -or $Job.Id -le 0) { throw 'Could not start restart worker' }
Write-Host ('Plugin restart worker started (PID '+$Job.Id+').')
Write-Host 'The worker will stop the existing tunnel and launch the Plugin using the saved credential.'
Write-Host 'Read the latest logs\restart-*.log and run Status-Plugin.cmd after reconnection.'
