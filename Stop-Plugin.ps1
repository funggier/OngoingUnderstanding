[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Runtime = Join-Path $Root 'runtime'
$State = Join-Path $Runtime 'launcher.pid'
$Expected = Join-Path $Root 'tunnel-client.exe'

if (-not (Test-Path -LiteralPath $State)) {
    Write-Host 'OngoingUnderstanding Plugin is not running.'
    return
}

$RawId = (Get-Content -LiteralPath $State -Raw).Trim()
$Id = 0
if(-not [int]::TryParse($RawId,[ref]$Id) -or $Id -le 0) { throw 'Invalid tunnel PID file: refusing to stop an unknown process.' }
$Process = Get-Process -Id $Id -ErrorAction SilentlyContinue
if (-not $Process) {
    Remove-Item -LiteralPath $State -Force
    Write-Host 'Removed stale PID file.'
    exit 0
}

$Actual = $Process.Path
if (-not [string]::Equals([IO.Path]::GetFullPath($Actual),[IO.Path]::GetFullPath($Expected),[StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to stop PID $Id because it is not this Plugin tunnel client."
}

Stop-Process -Id $Id -ErrorAction Stop
Start-Sleep -Milliseconds 600
if (Get-Process -Id $Id -ErrorAction SilentlyContinue) { throw "Tunnel process PID $Id did not stop" }
Remove-Item -LiteralPath $State -Force -ErrorAction SilentlyContinue
Write-Host "OngoingUnderstanding Plugin stopped (PID $Id)."
