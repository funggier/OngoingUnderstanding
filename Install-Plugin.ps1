[CmdletBinding()]
param(
    [string]$TunnelClientVersion = 'latest',
    [switch]$SkipTunnelClientDownload
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Client = Join-Path $Root 'tunnel-client.exe'
$Maintenance = Join-Path $Root 'scripts\TunnelClientMaintenance.ps1'
$CredentialHelper = Join-Path $Root 'scripts\SecureCredential.ps1'
$NodeHelper = Join-Path $Root 'scripts\PluginNode.ps1'
if(-not(Test-Path -LiteralPath $NodeHelper -PathType Leaf)){throw 'Portable Node resolver missing'}
. $NodeHelper
$NodeRuntime=Resolve-PluginNode -Root $Root
$env:PATH=$NodeRuntime.Dir+[IO.Path]::PathSeparator+$env:PATH
if (-not (Test-Path -LiteralPath $Maintenance)) {
    throw "Missing maintenance script: $Maintenance"
}
if (-not (Test-Path -LiteralPath $CredentialHelper)) {
    throw "Missing secure credential helper: $CredentialHelper"
}

. $Maintenance
. $CredentialHelper

if (-not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\@modelcontextprotocol\sdk'))) {
    if(-not(Get-Command npm -ErrorAction SilentlyContinue)) {throw 'Dependencies not bundled and npm missing; include node_modules for true Portable use.'}
    Write-Host 'Installing missing Node dependencies...'
    & npm ci --omit=dev --no-audit --no-fund --prefix $Root
    if ($LASTEXITCODE -ne 0) {throw "npm install failed (exit $LASTEXITCODE)."}
} else {
    Write-Host 'Using existing local node_modules (no system npm required).'
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root 'runtime'), (Join-Path $Root 'logs') | Out-Null
Initialize-LConnectSecretDirectory -Root $Root | Out-Null

if (-not $SkipTunnelClientDownload) {
    Install-LConnectTunnelClient -Root $Root -TunnelClientVersion $TunnelClientVersion | Out-Null
}
else {
    Assert-LConnectTunnelClientVersion -ClientPath $Client | Out-Null
}

Write-Host ''
Write-Host 'OngoingUnderstanding Plugin installation completed.'
Write-Host 'No tunnel configuration was created or changed.'
Write-Host 'Created/preserved local-secrets\ with CurrentUser/SYSTEM-only ACL for encrypted DPAPI credentials.'
Write-Host 'Create and maintain your tunnel configuration locally; mcp-conf.yaml is intentionally ignored by Git.'
Write-Host "Required tunnel-client: $script:LConnectMinimumTunnelClientVersion or newer."
Write-Host 'The MCP exposes only the scoped understanding-memory tools.'
Write-Host ''
Write-Host 'FIRST-RUN NEXT STEP:'
Write-Host '  Run Setup-Plugin.cmd to configure the tunnel and credential.'
Write-Host '  Setup-Plugin.cmd generates mcp-conf.yaml from saved connection settings.'
Write-Host '  See docs\PLUGIN_COMMANDS_TH.md for Plugin command usage.'