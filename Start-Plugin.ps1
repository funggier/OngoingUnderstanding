[CmdletBinding()]
param(
    [string]$ApiKey,
    [string]$OrganizationId,
    [switch]$NonInteractive,
    [switch]$NoCredentialSave
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Client = Join-Path $Root 'tunnel-client.exe'
$Runtime = Join-Path $Root 'runtime'
$LogDir = Join-Path $Root 'logs'
$State = Join-Path $Runtime 'launcher.pid'
# Exclusive per-folder startup guard, including across Windows sessions.
# A second copy from the same folder must never race past launcher.pid.
New-Item -ItemType Directory -Force -Path $Runtime | Out-Null
$StartGuardFile = Join-Path $Runtime 'start.lock'
try {
    $StartGuard = [IO.File]::Open($StartGuardFile,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
} catch {
    throw 'PLUGIN_START_IN_PROGRESS: Another Start-Plugin operation is already running in this folder.'
}
try {
$Maintenance = Join-Path $Root 'scripts\TunnelClientMaintenance.ps1'
$CredentialHelper = Join-Path $Root 'scripts\SecureCredential.ps1'
$ConnectionHelper = Join-Path $Root 'scripts\ConnectionSettings.ps1'
$SetupScript = Join-Path $Root 'Setup-Plugin.ps1'
$ProcessHelper = Join-Path $Root 'scripts\PluginProcessIdentity.ps1'
$FolderGuardHelper = Join-Path $Root 'scripts\PluginFolderGuard.ps1'
$NodeHelper = Join-Path $Root 'scripts\PluginNode.ps1'

foreach ($Required in @($Maintenance, $CredentialHelper, $ConnectionHelper, $SetupScript, $ProcessHelper, $FolderGuardHelper, $NodeHelper)) {
    if (-not (Test-Path -LiteralPath $Required -PathType Leaf)) {
        throw "Missing Plugin helper: $Required"
    }
}
. $Maintenance
. $CredentialHelper
. $ConnectionHelper
. $ProcessHelper
. $FolderGuardHelper
. $NodeHelper
$NodeRuntime = Resolve-PluginNode -Root $Root
$env:PATH = $NodeRuntime.Dir + [IO.Path]::PathSeparator + $env:PATH

if (-not (Test-Path -LiteralPath $Client)) { throw "Missing tunnel client: $Client. Run Install-Plugin.cmd first." }
if (-not (Test-Path -LiteralPath (Join-Path $Root 'plugin-mcp.mjs') -PathType Leaf)) { throw 'Missing plugin-mcp.mjs. Run Install-Plugin.cmd or deploy the complete package.' }
# A ready portable folder already contains node_modules and does not require npm.

$TunnelClientInfo = Assert-LConnectTunnelClientVersion -ClientPath $Client
Write-Host "Tunnel client: $($TunnelClientInfo.Raw)"

if (-not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\@modelcontextprotocol\sdk'))) {
    Write-Host 'Installing local MCP dependencies...'
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw 'Local MCP dependencies missing and npm is unavailable. Recreate a complete portable package including node_modules.'
    }
    & npm ci --omit=dev --prefix $Root --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed (exit $LASTEXITCODE)." }
}

New-Item -ItemType Directory -Force -Path $Runtime, $LogDir | Out-Null

if (Test-Path -LiteralPath $State) {
    $ExistingText = (Get-Content -LiteralPath $State -Raw).Trim()
    $ExistingId = 0
    if (-not [int]::TryParse($ExistingText,[ref]$ExistingId) -or $ExistingId -le 0) {
        throw "Invalid Plugin tunnel PID file. Inspect runtime\launcher.pid before starting another instance."
    }
    $Identity = Get-PluginTunnelProcessIdentity -ProcessId $ExistingId -ExpectedPath $Client
    switch ($Identity.State) {
        'owned' {
            Write-Host "OngoingUnderstanding Plugin is already running (PID $ExistingId)."
            try {
                $SavedSettings = Get-LConnectConnectionSettings -Root $Root
                $RuntimeHealthFile = Join-Path $Runtime 'health-url.txt'
                if ($SavedSettings -and (Test-Path -LiteralPath $RuntimeHealthFile -PathType Leaf)) {
                    $ConfiguredUrl = 'http://127.0.0.1:' + [int]$SavedSettings.health_port
                    $ActiveUrl = (Get-Content -LiteralPath $RuntimeHealthFile -Raw).Trim().TrimEnd('/')
                    if ($ActiveUrl -match '^http://127[.]0[.]0[.]1:[0-9]+$' -and $ConfiguredUrl -ne $ActiveUrl) {
                        Write-Warning "Saved health port differs from the running tunnel ($ActiveUrl). Use Restart-Plugin.cmd to apply $ConfiguredUrl."
                    }
                }
            } catch {
                Write-Warning ('Could not compare saved and active health ports: ' + $_.Exception.Message)
            }
            return
        }
        'foreign' {
            throw "PID file points to another executable (PID $ExistingId). Refusing to overwrite it."
        }
        'unverified' {
            throw "Cannot verify executable for PID $ExistingId because Windows did not return a readable process path. Refusing to start a duplicate. Run Status-Plugin.cmd or inspect the process permissions."
        }
        'stopped' {
            Remove-Item -LiteralPath $State -Force
        }
        default {
            throw "Unexpected process identity state for PID $ExistingId."
        }
    }
}

Assert-PluginFolderDatabaseReleased -Root $Root
$ConnectionSettings = Get-LConnectConnectionSettings -Root $Root

# One-time compatibility migration for installations that predate separated
# connection settings. Import Tunnel ID/port from mcp-conf.yaml and Organization
# ID from the legacy encrypted credential when both are available.
if (-not $ConnectionSettings) {
    $Legacy = Read-LConnectLegacyProfileConnection -Root $Root
    $CredentialStatus = Get-LConnectCredentialStatus -Root $Root
    if ($Legacy -and $CredentialStatus.exists -and $CredentialStatus.decrypt_pass -and $CredentialStatus.organization_id_configured) {
        $StoredLegacy = Read-LConnectStoredCredential -Root $Root
        Save-LConnectConnectionSettings -Root $Root -TunnelId ([string]$Legacy.tunnel_id) -OrganizationId ([string]$StoredLegacy.OrganizationId) -HealthPort ([int]$Legacy.health_port) | Out-Null
        # Convert the old combined credential to API-key-only after migration.
        Write-LConnectStoredCredential -Root $Root -RuntimeApiKey ([string]$StoredLegacy.RuntimeApiKey) | Out-Null
        Remove-Variable StoredLegacy -ErrorAction SilentlyContinue
        $ConnectionSettings = Get-LConnectConnectionSettings -Root $Root
        Write-Host 'Migrated legacy tunnel profile/credential into separated local connection settings.'
    }
}

if (-not $ConnectionSettings) {
    if ($NonInteractive) {
        throw 'CONNECTION_SETTINGS_NOT_CONFIGURED: Tunnel ID, Organization ID, and health port are unavailable. Run Setup-Plugin.cmd first.'
    }

    Write-Host 'One or more Plugin connection values are missing.'
    Write-Host 'Only missing values will be requested; saved values will be reused.'
    & $SetupScript -FillMissing
    if ($LASTEXITCODE -ne 0) { throw "Setup failed (exit $LASTEXITCODE)." }
    $ConnectionSettings = Get-LConnectConnectionSettings -Root $Root
}

if (-not $ConnectionSettings) {
    throw 'CONNECTION_SETTINGS_NOT_CONFIGURED: Connection setup is incomplete.'
}

Assert-PluginFolderCoexistence -Root $Root -TunnelId ([string]$ConnectionSettings.tunnel_id) -HealthPort ([int]$ConnectionSettings.health_port)
$Profile = Write-LConnectProfile -Root $Root
$ResolvedOrganizationId = if (-not [string]::IsNullOrWhiteSpace($OrganizationId)) {
    [string]$OrganizationId
}
else {
    [string]$ConnectionSettings.organization_id
}

$PreviousApiKeyEnvironment = [Environment]::GetEnvironmentVariable('CONTROL_PLANE_API_KEY', 'Process')
$PreviousOrganizationEnvironment = [Environment]::GetEnvironmentVariable('CONTROL_PLANE_ORGANIZATION_ID', 'Process')
$ResolvedCredential = $null

try {
    $ResolvedCredential = Resolve-LConnectCredential -Root $Root -ApiKey $ApiKey -OrganizationId $ResolvedOrganizationId -NonInteractive:$NonInteractive -NoCredentialSave:$NoCredentialSave
    $ApiKey = $ResolvedCredential.RuntimeApiKey
    $ResolvedOrganizationId = $ResolvedCredential.OrganizationId

    $OrganizationSource = if (-not [string]::IsNullOrWhiteSpace($OrganizationId)) { 'parameter' } else { 'connection-settings' }
    Write-Host "Credential source: Runtime API key=$($ResolvedCredential.ApiKeySource); Organization ID=$OrganizationSource"
    if ($ResolvedCredential.StoredDuringResolution) {
        Write-Host 'Encrypted Runtime API key saved to local-secrets\credentials.json.enc for future non-interactive start/restart.'
    }

    $env:CONTROL_PLANE_API_KEY = $ApiKey
    $env:CONTROL_PLANE_ORGANIZATION_ID = $ResolvedOrganizationId

    Push-Location -LiteralPath $Root
    try {
        & $Client doctor --profile-file $Profile --control-plane.organization-id $ResolvedOrganizationId --pid.file (Join-Path $Runtime 'tunnel-client.pid') --explain 2>&1 | Tee-Object -FilePath (Join-Path $LogDir 'doctor-latest.log')
        $DoctorExitCode = $LASTEXITCODE
    }
    finally {
        Pop-Location
    }

    if ($DoctorExitCode -ne 0) {
        throw "Configuration check failed (exit $DoctorExitCode). See logs\doctor-latest.log."
    }

    $Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $Arguments = @('run', '--profile-file', ('"'+$Profile+'"'), '--control-plane.organization-id', $ResolvedOrganizationId, '--pid.file', ('"'+(Join-Path $Runtime 'tunnel-client.pid')+'"'))
    $Process = Start-Process -FilePath $Client -WorkingDirectory $Root -ArgumentList $Arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $LogDir "tunnel-$Stamp.out.log") -RedirectStandardError (Join-Path $LogDir "tunnel-$Stamp.err.log")
    Set-Content -LiteralPath $State -Value $Process.Id -NoNewline
}
finally {
    if ($null -eq $PreviousApiKeyEnvironment) { Remove-Item Env:CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue } else { $env:CONTROL_PLANE_API_KEY = $PreviousApiKeyEnvironment }
    if ($null -eq $PreviousOrganizationEnvironment) { Remove-Item Env:CONTROL_PLANE_ORGANIZATION_ID -ErrorAction SilentlyContinue } else { $env:CONTROL_PLANE_ORGANIZATION_ID = $PreviousOrganizationEnvironment }
    Remove-Variable ApiKey, OrganizationId, ResolvedOrganizationId, ResolvedCredential -ErrorAction SilentlyContinue
}

Start-Sleep -Seconds 2
if (-not (Get-Process -Id $Process.Id -ErrorAction SilentlyContinue)) {
    Remove-Item -LiteralPath $State -Force -ErrorAction SilentlyContinue
    throw 'Plugin tunnel exited during startup. Check the newest logs\tunnel-*.err.log file.'
}

Write-Host "OngoingUnderstanding Plugin started (PID $($Process.Id))."
Write-Host 'MCP scope: 12 understanding-memory tools only; no shell or unrestricted filesystem tools.'
Write-Host "Tunnel ID: $($ConnectionSettings.tunnel_id)"
Write-Host "Health port: $($ConnectionSettings.health_port)"
Write-Host 'Run Status-Plugin.cmd to check readiness.'
} finally {
    if ($StartGuard) { $StartGuard.Dispose() }
}