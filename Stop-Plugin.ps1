[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Runtime = Join-Path $Root 'runtime'
$State = Join-Path $Runtime 'launcher.pid'
$Expected = Join-Path $Root 'tunnel-client.exe'
$ProcessHelper = Join-Path $Root 'scripts\PluginProcessIdentity.ps1'
if (-not (Test-Path -LiteralPath $ProcessHelper -PathType Leaf)) { throw "Missing Plugin process identity helper: $ProcessHelper" }
. $ProcessHelper

if (-not (Test-Path -LiteralPath $State)) {
    Write-Host 'OngoingUnderstanding Plugin is not running.'
    return
}

$RawId = (Get-Content -LiteralPath $State -Raw).Trim()
$Id = 0
if(-not [int]::TryParse($RawId,[ref]$Id) -or $Id -le 0) { throw 'Invalid tunnel PID file: refusing to stop an unknown process.' }
$Identity = Get-PluginTunnelProcessIdentity -ProcessId $Id -ExpectedPath $Expected
if ($Identity.State -eq 'stopped') {
    Remove-Item -LiteralPath $State -Force
    Write-Host 'Removed stale PID file.'
    return
}
if ($Identity.State -eq 'unverified') {
    throw "Refusing to stop PID ${Id}: executable path is not readable through Get-Process or CIM. Inspect permissions or the PID manually."
}
if (-not $Identity.Owned) {
    throw "Refusing to stop PID $Id because it is not this Plugin tunnel client."
}

Stop-Process -Id $Id -ErrorAction Stop
Start-Sleep -Milliseconds 600
if (Get-Process -Id $Id -ErrorAction SilentlyContinue) { throw "Tunnel process PID $Id did not stop" }
Remove-Item -LiteralPath $State -Force -ErrorAction SilentlyContinue
Write-Host "OngoingUnderstanding Plugin stopped (PID $Id)."
