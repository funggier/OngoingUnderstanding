[CmdletBinding()]
param(
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$PidFile = Join-Path $Root 'runtime\launcher.pid'
if(Test-Path $PidFile){
    $RawPid=(Get-Content $PidFile -Raw).Trim();$ActivePid=0
    if([int]::TryParse($RawPid,[ref]$ActivePid) -and $ActivePid -gt 0 -and (Get-Process -Id $ActivePid -ErrorAction SilentlyContinue)){
        throw 'Stop-Plugin.cmd before clearing the saved connection credential.'
    }
}
$Helper = Join-Path $Root 'scripts\SecureCredential.ps1'

if (-not (Test-Path -LiteralPath $Helper -PathType Leaf)) {
    throw "Missing secure credential helper: $Helper"
}
. $Helper

$Status = Get-LConnectCredentialStatus -Root $Root
if (-not $Status.exists) {
    Write-Host 'No encrypted Plugin credential is configured.'
    exit 0
}

if (-not $Force) {
    $Answer = Read-Host 'Delete the encrypted Plugin credential file? [y/N]'
    if ($Answer -notmatch '^(?i)y(es)?$') {
        Write-Host 'Credential clear cancelled.'
        exit 0
    }
}

$Result = Remove-LConnectStoredCredential -Root $Root
if ($Result.removed) {
    Write-Host 'Encrypted Plugin credential file removed.'
    Write-Host 'No claim of secure media erasure is made; only the local encrypted file was deleted.'
}
else {
    Write-Host 'No encrypted Plugin credential file was present.'
}
