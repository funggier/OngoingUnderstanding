[CmdletBinding()]
param(
    [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$StopScript = Join-Path $Root 'Stop-Plugin.ps1'
if (-not (Test-Path -LiteralPath $StopScript -PathType Leaf)) { throw 'Missing Stop-Plugin.ps1' }
if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory = Join-Path (Split-Path -Parent $Root) 'OngoingUnderstanding-Backups'
}
$Target = [IO.Path]::GetFullPath($OutputDirectory)
$Product = [IO.Path]::GetFullPath($Root).TrimEnd('\','/')
$Comparison = [StringComparison]::OrdinalIgnoreCase
if ($Target.Equals($Product,$Comparison) -or
    $Target.StartsWith($Product+[IO.Path]::DirectorySeparatorChar,$Comparison)) {
    throw 'Backup destination must be OUTSIDE the Product folder to prevent recursive/incomplete archives.'
}

Write-Host 'OngoingUnderstanding - Offline full-folder ZIP backup'
Write-Host 'The backup includes local-secrets and connection configuration. Keep the ZIP private.'
Write-Host 'Stopping Plugin and checking file locks...'
& $StopScript
if (-not $?) { throw 'Stop-Plugin.ps1 did not succeed. No ZIP will be produced.' }
if (Test-Path -LiteralPath (Join-Path $Root 'runtime\launcher.pid')) {
    throw 'Plugin still has a launcher PID file; refusing backup.'
}

# Recheck all existing SQLite and log files with exclusive read access.
# This catches a process that opens the database again after Stop.
$Checked = 0
foreach ($folder in @('data','logs')) {
    $Dir = Join-Path $Root $folder
    if (-not (Test-Path -LiteralPath $Dir -PathType Container)) { continue }
    foreach ($File in @(Get-ChildItem -LiteralPath $Dir -File -Recurse -ErrorAction Stop)) {
        $Reader = $null
        try {
            $Reader = [IO.File]::Open($File.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
            $Checked++
        } catch {
            throw ("Cannot back up while file is locked: "+$File.FullName+". "+$_.Exception.Message)
        } finally {
            if ($Reader) { $Reader.Dispose() }
        }
    }
}
Write-Host ("Data/log files exclusively readable: "+$Checked)
New-Item -ItemType Directory -Path $Target -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Archive = Join-Path $Target ('OngoingUnderstanding-'+$Stamp+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)+'.zip')
try {
    [IO.Compression.ZipFile]::CreateFromDirectory($Root,$Archive,[IO.Compression.CompressionLevel]::Optimal,$true)
    $Zip = [IO.Compression.ZipFile]::OpenRead($Archive)
    try {
        $Names = @($Zip.Entries | ForEach-Object {$_.FullName.Replace('\','/')})
        # Match only the real installation root, not historical local-backups
        # or arbitrary nested directories that can contain extra plugin files.
        $ZipRoot=[IO.Path]::GetFileName($Product)
        $ExpectedSqlite=$ZipRoot+'/data/understanding.sqlite'
        $ExpectedMcp=$ZipRoot+'/plugin-mcp.mjs'
        $Sqlite=@($Names | Where-Object {$_ -eq $ExpectedSqlite}).Count
        $Mcp=@($Names | Where-Object {$_ -eq $ExpectedMcp}).Count
        if ($Sqlite -ne 1 -or $Mcp -ne 1) {
            throw ("Backup verification failed: SQLite="+$Sqlite+" MCP="+$Mcp+
              "; expected "+$ExpectedSqlite+" and "+$ExpectedMcp)
        }
        Write-Host ("ZIP validated: "+$Names.Count+" entries")
    } finally { $Zip.Dispose() }
    Write-Host ("Backup completed: "+$Archive)
    Write-Host ("ZIP size: "+[Math]::Round((Get-Item -LiteralPath $Archive).Length/1MB,2)+" MiB")
    Write-Host 'Plugin is STOPPED. To use it again, run Start-Plugin.cmd.'
} catch {
    if (Test-Path -LiteralPath $Archive) {
        Remove-Item -LiteralPath $Archive -Force -ErrorAction SilentlyContinue
    }
    throw
}
