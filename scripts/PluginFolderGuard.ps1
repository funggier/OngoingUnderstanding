function Assert-PluginFolderDatabaseReleased {
    [CmdletBinding()]
    param([Parameter(Mandatory=$true)][string]$Root)
    # A killed tunnel can leave an orphan MCP worker holding SQLite open.
    # A second Start in the same directory must refuse to launch in that case.
    $Database=Join-Path $Root 'data\understanding.sqlite'
    if(-not(Test-Path -LiteralPath $Database -PathType Leaf)){return}
    $Handle=$null
    try {
        $Handle=[IO.File]::Open($Database,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
    } catch {
        throw 'PLUGIN_DATABASE_IN_USE: SQLite is still opened by another process in this folder. Stop the previous Plugin/MCP worker before starting again.'
    } finally {
        if($Handle){$Handle.Dispose()}
    }
}
# One folder = one running Plugin tunnel. Different folders can run side by
# side when they have their own health ports and Cloud Tunnel IDs.
function Assert-PluginFolderCoexistence {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory=$true)][string]$Root,
        [Parameter(Mandatory=$true)][string]$TunnelId,
        [Parameter(Mandatory=$true)][int]$HealthPort
    )
    if (-not (Test-LConnectPortAvailable -Port $HealthPort)) {
        throw "HEALTH_PORT_IN_USE: Port $HealthPort is already bound. A copy in another folder must use a unique port (Setup-Plugin.cmd)."
    }
    $CanonicalRoot=[IO.Path]::GetFullPath($Root).TrimEnd('\')
    # Check only other currently running tunnel-client processes. A saved
    # configuration in an inactive folder is not a collision.
    $OtherClients=@(Get-CimInstance Win32_Process -Filter "Name='tunnel-client.exe'" -ErrorAction SilentlyContinue)
    foreach($Process in $OtherClients) {
        $Executable=[string]$Process.ExecutablePath
        if([string]::IsNullOrWhiteSpace($Executable)) { continue }
        $OtherRoot=Split-Path -Path $Executable -Parent
        if([string]::Equals($CanonicalRoot,[IO.Path]::GetFullPath($OtherRoot).TrimEnd('\'),[StringComparison]::OrdinalIgnoreCase)) { continue }
        $Profile=Join-Path $OtherRoot 'mcp-conf.yaml'
        if(-not (Test-Path -LiteralPath $Profile -PathType Leaf)) { continue }
        try {
            $Yaml=Get-Content -LiteralPath $Profile -Raw -ErrorAction Stop
            $Matched=[regex]::Match($Yaml,'(?m)^\s*tunnel_id:\s*["'']?([^"''\r\n#]+)')
            if($Matched.Success -and [string]::Equals($Matched.Groups[1].Value.Trim(),$TunnelId,[StringComparison]::OrdinalIgnoreCase)) {
                throw "CLOUD_TUNNEL_ID_IN_USE: Another running Plugin folder already uses the same Tunnel ID. Configure a distinct Tunnel ID for this folder."
            }
        } catch {
            if($_.Exception.Message -like 'CLOUD_TUNNEL_ID_IN_USE:*') { throw }
            Write-Warning "Cannot inspect running tunnel configuration in another folder. Health port isolation still applies."
        }
    }
}
