[CmdletBinding()]
param(
  [ValidateRange(500,10000)][int]$DelayMilliseconds = 1500,
  [ValidateRange(5,120)][int]$ReadyTimeoutSeconds = 30
)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$CredentialHelper = Join-Path $Root 'scripts\SecureCredential.ps1'
$ConnectionHelper = Join-Path $Root 'scripts\ConnectionSettings.ps1'
$Worker = Join-Path $Root 'scripts\Restart-PluginWorker.ps1'
foreach($required in @($CredentialHelper,$ConnectionHelper,$Worker)) {
  if(-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing restart dependency: $required" }
}
. $CredentialHelper
. $ConnectionHelper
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
