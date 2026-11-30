[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$Root,
  [ValidateRange(500,10000)][int]$DelayMilliseconds = 1500,
  [ValidateRange(5,120)][int]$ReadyTimeoutSeconds = 30
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).Path
$LogDir = Join-Path $Root 'logs'
$RuntimeDir = Join-Path $Root 'runtime'
$ExpectedTunnel = Join-Path $Root 'tunnel-client.exe'
$IdentityHelper = Join-Path $Root 'scripts\PluginProcessIdentity.ps1'
if(-not(Test-Path -LiteralPath $IdentityHelper -PathType Leaf)){throw "Missing process identity helper: $IdentityHelper"}
. $IdentityHelper
New-Item -ItemType Directory -Force -Path $LogDir,$RuntimeDir | Out-Null
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$LogFile = Join-Path $LogDir ('restart-'+$Stamp+'.log')
function Log([string]$Message) {
  Add-Content -LiteralPath $LogFile -Value (([DateTimeOffset]::Now.ToString('o'))+' '+$Message) -Encoding UTF8
}
function LogLines([string]$Stage,[object[]]$Lines){
  foreach($line in $Lines) {
    $text=[string]$line
    if($text.Trim()){Log ($Stage+': '+$text)}
  }
}
try {
  Log ('worker_started pid='+$PID)
  Start-Sleep -Milliseconds $DelayMilliseconds
  Log 'stopping_existing_plugin'
  # Invoke scripts directly. Waiting for an external process tree could block
  # forever because the tunnel started by Start-Plugin is intentionally persistent.
  $StopResult = @(& (Join-Path $Root 'Stop-Plugin.ps1') 2>&1)
  LogLines 'stop' $StopResult
  Log 'starting_plugin_noninteractive'
  $StartResult = @(& (Join-Path $Root 'Start-Plugin.ps1') -NonInteractive 2>&1)
  LogLines 'start' $StartResult
  $State = Join-Path $RuntimeDir 'launcher.pid'
  . (Join-Path $Root 'scripts\ConnectionSettings.ps1')
  $Settings = Get-LConnectConnectionSettings -Root $Root
  $Url = 'http://127.0.0.1:'+([int]$Settings.health_port)
  $Deadline = [DateTimeOffset]::UtcNow.AddSeconds($ReadyTimeoutSeconds)
  while([DateTimeOffset]::UtcNow -lt $Deadline) {
    if(Test-Path $State) {
      $TunnelPid = 0
      if([int]::TryParse((Get-Content $State -Raw).Trim(),[ref]$TunnelPid) -and $TunnelPid -gt 0) {
        $TunnelIdentity = Get-PluginTunnelProcessIdentity -ProcessId $TunnelPid -ExpectedPath $ExpectedTunnel
        if(-not $TunnelIdentity.Owned){
          if($TunnelIdentity.State -eq 'foreign' -or $TunnelIdentity.State -eq 'unverified'){
            throw ('Restart cannot confirm the new tunnel PID '+$TunnelPid+' is owned by this Plugin ('+$TunnelIdentity.State+')')
          }
          Start-Sleep -Milliseconds 500
          continue
        }
        try {
          $Ready = Invoke-WebRequest -UseBasicParsing -Uri ($Url+'/readyz') -TimeoutSec 2
          if($Ready.StatusCode -eq 200) {
            Log ('restart_complete pid='+$TunnelPid+' ready=pass')
            exit 0
          }
        } catch { }
      }
    }
    Start-Sleep -Milliseconds 500
  }
  throw ('Restart timeout after '+$ReadyTimeoutSeconds+' seconds')
} catch {
  Log ('restart_failed '+$_.Exception.Message)
  exit 4
}
