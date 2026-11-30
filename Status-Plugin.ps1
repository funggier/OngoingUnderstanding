[CmdletBinding()]
param([switch]$SkipMcpProbe)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$ClientPath = Join-Path $Root 'tunnel-client.exe'
$LauncherFile = Join-Path $Root 'runtime\launcher.pid'
$HealthFile = Join-Path $Root 'runtime\health-url.txt'
$ConnectionHelper = Join-Path $Root 'scripts\ConnectionSettings.ps1'
$StatusCode = 0

Write-Host 'OngoingUnderstanding Plugin - Status'
Write-Host ('Root: ' + $Root)
if (-not (Test-Path -LiteralPath $LauncherFile)) { Write-Host 'Tunnel process: STOPPED'; exit 1 }
$TextPid = (Get-Content -LiteralPath $LauncherFile -Raw).Trim()
$ProcessId = 0
if (-not [int]::TryParse($TextPid,[ref]$ProcessId) -or $ProcessId -le 0) {
  Write-Host 'Tunnel process: invalid PID file'
  exit 2
}
$Process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
if (-not $Process) { Write-Host ("Tunnel process: STOPPED (stale PID "+$ProcessId+")"); exit 1 }
if (-not [string]::Equals([IO.Path]::GetFullPath($Process.Path),[IO.Path]::GetFullPath($ClientPath),[StringComparison]::OrdinalIgnoreCase)) {
  Write-Host 'Tunnel process: PID does not belong to this Plugin'
  exit 2
}
Write-Host ("Tunnel process: RUNNING (PID "+$ProcessId+")")

$BaseUrl = $null
if (Test-Path $ConnectionHelper) {
  . $ConnectionHelper
  try {
    $Settings = Get-LConnectConnectionSettings -Root $Root
    if ($Settings) { $BaseUrl = 'http://127.0.0.1:' + [int]$Settings.health_port }
  } catch { Write-Warning ('Connection settings invalid: ' + $_.Exception.Message) }
}
if (-not $BaseUrl -and (Test-Path $HealthFile)) {
  $Candidate = (Get-Content -LiteralPath $HealthFile -Raw).Trim().TrimEnd('/')
  if ($Candidate -match '^http://127[.]0[.]0[.]1:[0-9]+$') { $BaseUrl = $Candidate }
}
if (-not $BaseUrl) {
  Write-Warning 'Health URL: unavailable'
  $StatusCode = [Math]::Max($StatusCode,3)
} else {
  Write-Host ("Health URL: "+$BaseUrl)
  foreach($Endpoint in @('healthz','readyz')) {
    try {
      $Result = Invoke-WebRequest -Uri ($BaseUrl+'/'+$Endpoint) -UseBasicParsing -TimeoutSec 5
      if ($Result.StatusCode -ne 200) { throw ("HTTP "+$Result.StatusCode) }
      Write-Host ($Endpoint+': PASS')
    } catch {
      Write-Warning ($Endpoint+': FAIL '+$_.Exception.Message)
      $StatusCode = [Math]::Max($StatusCode,3)
    }
  }
  try {
    $Obs = Invoke-RestMethod -Uri ($BaseUrl+'/health/mcp') -UseBasicParsing -TimeoutSec 4
    if ($Obs.state -eq 'discovered' -and $Obs.details.tools_list.ok) {
      Write-Host ("Remote observed MCP: discovered; count="+$Obs.details.tools_list.retained_count)
    } else {
      Write-Host ("Remote observed MCP: "+$Obs.state+" (not a failure of independent local probe)")
    }
  } catch { Write-Host 'Remote MCP observation: not available from tunnel health endpoint' }
}
if (-not $SkipMcpProbe) {
  $Probe = Join-Path $Root 'scripts\Probe-PluginMcp.mjs'
  if (-not (Test-Path $Probe)) { Write-Warning 'Missing MCP probe script'; $StatusCode = [Math]::Max($StatusCode,4) }
  else {
    & node $Probe
    if ($LASTEXITCODE -ne 0) { Write-Warning ("MCP probe failed ("+$LASTEXITCODE+")"); $StatusCode = [Math]::Max($StatusCode,4) }
  }
}
if ($StatusCode -eq 0) { Write-Host 'Status: PASS (tunnel ready and local nine-tool MCP validated)' }
else { Write-Host ("Status: INCOMPLETE ("+$StatusCode+")") }
exit $StatusCode
