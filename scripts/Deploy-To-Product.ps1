[CmdletBinding()]
param(
  [string]$ProductPath,
  [switch]$SkipDependencyInstall
)
$ErrorActionPreference='Stop'
$Source=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if([string]::IsNullOrWhiteSpace($ProductPath)) {
  $ProductPath=Join-Path $Source '..\..\..\Products\MCPTools\OngoingUnderstanding'
}
$Target=(Resolve-Path -LiteralPath $ProductPath -ErrorAction Stop).Path
if([string]::Equals($Source,$Target,[StringComparison]::OrdinalIgnoreCase)){throw 'Source and product cannot be the same'}
$Client=Join-Path $Target 'tunnel-client.exe'
if(-not(Test-Path $Client -PathType Leaf)){throw 'tunnel-client.exe is missing in Product; install the tunnel client first'}
$PidFile=Join-Path $Target 'runtime\launcher.pid'
if(Test-Path $PidFile){
  $Raw=(Get-Content $PidFile -Raw).Trim()
  $Id=0
  if([int]::TryParse($Raw,[ref]$Id) -and $Id -gt 0 -and (Get-Process -Id $Id -ErrorAction SilentlyContinue)){
    throw "Product tunnel is running as PID $Id; use Stop-Plugin.cmd first. No running binaries will be replaced."
  }
}
$Commands=@(
  'Start-Plugin','Stop-Plugin','Restart-Plugin','Status-Plugin','Backup-Plugin','Setup-Plugin',
  'Install-Plugin','Refresh-Plugin','Setup-PluginCredential','Status-PluginCredential',
  'Clear-PluginCredential','Clear-PluginSettings','Install-PluginAutostart',
  'Remove-PluginAutostart','Status-PluginAutostart','Update-TunnelClient'
)
$RootFiles=@('plugin-mcp.mjs','package.json','package-lock.json','README.md','LICENSE','plugin.json','.app.json','mcp.json','Reset-Data.bat','Export-Data.bat','Import-Data.bat','Verify-Data.bat','Start-MCP.cmd')
foreach($cmd in $Commands){ $RootFiles+=($cmd+'.ps1');$RootFiles+=($cmd+'.cmd') }
$ScriptFiles=@('ConnectionSettings.ps1','SecureCredential.ps1','TunnelClientMaintenance.ps1',
  'PluginAutostart.ps1','Restart-PluginWorker.ps1','Probe-PluginMcp.mjs','PluginProcessIdentity.ps1','PluginElevation.ps1','PluginFolderGuard.ps1','PluginNode.ps1','Prepare-Portable-Node.ps1')
$Required=@($RootFiles|ForEach-Object{Join-Path $Source $_})+
          @($ScriptFiles|ForEach-Object{Join-Path $Source ('scripts\'+$_)})
foreach($f in $Required){if(-not(Test-Path -LiteralPath $f -PathType Leaf)){throw "Missing source file: $f"}}
$when=Get-Date -Format 'yyyyMMdd-HHmmss'
$Backup=Join-Path $Target ('local-backups\plugin-migration-'+$when)
New-Item -Path $Backup -ItemType Directory -Force|Out-Null
$Backed=@()
function BackupFile([string]$SourceFile,[string]$Subfolder){
  if(-not(Test-Path -LiteralPath $SourceFile -PathType Leaf)){return}
  $Destination=Join-Path $Backup (Join-Path $Subfolder ([IO.Path]::GetFileName($SourceFile)))
  New-Item -ItemType Directory -Force -Path ([IO.Path]::GetDirectoryName($Destination))|Out-Null
  Copy-Item -LiteralPath $SourceFile -Destination $Destination -Force
  $script:Backed+=@([pscustomobject]@{source=$SourceFile;backup=$Destination})
}
# Keep an exact rollback copy of entrypoints and command scripts before changing them.
foreach($f in $RootFiles){BackupFile (Join-Path $Target $f) 'existing-root'}
foreach($f in $ScriptFiles){BackupFile (Join-Path $Target ('scripts\'+$f)) 'existing-scripts'}
$LegacyRoot=@(Get-ChildItem $Target -File -ErrorAction Stop|Where-Object{
 $_.Name -match 'LConnect' -or $_.Name -in @('lconnect-mcp.mjs','lconnect-config.json','mcp-conf.zip')
})
$LegacyScripts=@(Get-ChildItem (Join-Path $Target 'scripts') -File -ErrorAction SilentlyContinue|Where-Object {
 $_.Name -notin $ScriptFiles -and $_.Name -ne 'Deploy-To-Product.ps1'
})
foreach($file in $LegacyRoot){BackupFile $file.FullName 'legacy-root'}
foreach($file in $LegacyScripts){BackupFile $file.FullName 'legacy-scripts'}
Write-Host ('Backed up '+$Backed.Count+' existing files to '+$Backup)
try {
  foreach($d in @('src','skills','docs')){
    Copy-Item -LiteralPath (Join-Path $Source $d) -Destination $Target -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path (Join-Path $Target 'scripts')|Out-Null
  foreach($file in $ScriptFiles){
    Copy-Item -LiteralPath (Join-Path $Source ('scripts\'+$file)) -Destination (Join-Path $Target ('scripts\'+$file)) -Force
  }
  foreach($file in $RootFiles){
    Copy-Item -LiteralPath (Join-Path $Source $file) -Destination (Join-Path $Target $file) -Force
  }
  Push-Location $Target
  try{
    if(-not $SkipDependencyInstall){
      & npm ci --omit=dev --no-audit --no-fund
      if($LASTEXITCODE -ne 0){throw 'npm ci failed'}
    }
    $NodeExecutable=if(Test-Path 'bin\node\node.exe') {(Join-Path $Target 'bin\node\node.exe')} else {'node'}
    & $NodeExecutable --check plugin-mcp.mjs
    if($LASTEXITCODE -ne 0){throw 'Plugin entrypoint syntax error'}
    & $NodeExecutable scripts\Probe-PluginMcp.mjs
    if($LASTEXITCODE -ne 0){throw 'MCP twelve-tool probe failed'}
  } finally {Pop-Location}

  foreach($f in $LegacyRoot){Remove-Item -LiteralPath $f.FullName -Force}
  foreach($f in $LegacyScripts){Remove-Item -LiteralPath $f.FullName -Force}
  Write-Host 'OngoingUnderstanding Plugin files deployed and legacy LConnect commands archived.'
  Write-Host 'Credentials, connection settings, tunnel client, memory database and exports/imports were preserved.'
  Write-Host 'Run Start-Plugin.cmd or Start-Plugin.ps1 -NonInteractive, then Status-Plugin.cmd.'
} catch {
  $Failure=$_.Exception.Message
  Write-Warning ('Deploy failed; restoring backed up entrypoints/scripts: '+$Failure)
  foreach($entry in $Backed){Copy-Item -LiteralPath $entry.backup -Destination $entry.source -Force}
  throw
}