[CmdletBinding()]
param([switch]$SkipMcpProbe)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$ClientPath = Join-Path $Root 'tunnel-client.exe'
$LauncherFile = Join-Path $Root 'runtime\launcher.pid'
$HealthFile = Join-Path $Root 'runtime\health-url.txt'
$ConnectionHelper = Join-Path $Root 'scripts\ConnectionSettings.ps1'
$ProcessHelper = Join-Path $Root 'scripts\PluginProcessIdentity.ps1'
$NodeHelper = Join-Path $Root 'scripts\PluginNode.ps1'
if (-not (Test-Path -LiteralPath $ProcessHelper -PathType Leaf)) { throw "Missing Plugin process identity helper: $ProcessHelper" }
. $ProcessHelper
. $NodeHelper
$NodeRuntime = Resolve-PluginNode -Root $Root
$env:PATH = $NodeRuntime.Dir + [IO.Path]::PathSeparator + $env:PATH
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
$Identity = Get-PluginTunnelProcessIdentity -ProcessId $ProcessId -ExpectedPath $ClientPath
if ($Identity.State -eq 'stopped') { Write-Host ("Tunnel process: STOPPED (stale PID "+$ProcessId+")"); exit 1 }
if ($Identity.State -eq 'unverified') {
  Write-Host 'Tunnel process: RUNNING but cannot verify executable path; Get-Process/CIM unavailable'
  exit 2
}
if (-not $Identity.Owned) {
  Write-Host 'Tunnel process: PID does not belong to this Plugin'
  exit 2
}
Write-Host ("Tunnel process: RUNNING (PID "+$ProcessId+")")

$BaseUrl = $null
$SavedUrl = $null
$RuntimeUrl = $null
if (Test-Path $ConnectionHelper) {
  . $ConnectionHelper
  try {
    $Settings = Get-LConnectConnectionSettings -Root $Root
    if ($Settings) { $SavedUrl = 'http://127.0.0.1:' + [int]$Settings.health_port }
  } catch { Write-Warning ('Connection settings invalid: ' + $_.Exception.Message) }
}
if (Test-Path -LiteralPath $HealthFile -PathType Leaf) {
  try {
    $Candidate = (Get-Content -LiteralPath $HealthFile -Raw).Trim().TrimEnd('/')
    if ($Candidate -match '^http://127[.]0[.]0[.]1:([0-9]+)$') {
      $RuntimePort = [int]$Matches[1]
      # Verify the saved runtime port really belongs to our tunnel PID.
      $LiveListener = Get-NetTCPConnection -State Listen -LocalPort $RuntimePort -ErrorAction SilentlyContinue |
        Where-Object { $_.OwningProcess -eq $ProcessId }
      if ($LiveListener) { $RuntimeUrl = $Candidate }
      else { Write-Warning 'Runtime health URL is not owned by the expected tunnel process; ignoring it.' }
    }
  } catch { Write-Warning ('Could not verify runtime health URL: ' + $_.Exception.Message) }
}
$BaseUrl = if ($RuntimeUrl) { $RuntimeUrl } else { $SavedUrl }
if ($RuntimeUrl -and $SavedUrl -and $RuntimeUrl -ne $SavedUrl) {
  Write-Warning ("Tunnel currently listens at $RuntimeUrl; saved settings specify $SavedUrl. Restart-Plugin.cmd will apply the saved port.")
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
    & $NodeRuntime.Exe $Probe
    if ($LASTEXITCODE -ne 0) { Write-Warning ("MCP probe failed ("+$LASTEXITCODE+")"); $StatusCode = [Math]::Max($StatusCode,4) }
  }
}
if ($StatusCode -eq 0) { Write-Host 'Status: PASS (tunnel ready and local twelve-tool MCP validated)' }
else { Write-Host ("Status: INCOMPLETE ("+$StatusCode+")") }
exit $StatusCode