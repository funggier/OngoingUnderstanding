[CmdletBinding()]
param([string]$ProductPath = 'T:\Space\Products\MCPTools\OngoingUnderstanding')
$ErrorActionPreference='Stop'
$Root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Target=(Resolve-Path -LiteralPath $ProductPath -ErrorAction Stop).Path
if($Root -eq $Target){throw 'Source and product must be different'}
foreach($name in @('src','skills')){
  Copy-Item -LiteralPath (Join-Path $Root $name) -Destination $Target -Recurse -Force
}
foreach($name in @('package.json','package-lock.json','README.md','Reset-Data.bat','Export-Data.bat','Import-Data.bat','Verify-Data.bat')){
  Copy-Item -LiteralPath (Join-Path $Root $name) -Destination (Join-Path $Target $name) -Force
}
$entry=Join-Path $Target 'lconnect-mcp.mjs'
$before=if(Test-Path $entry){Get-Content -LiteralPath $entry -Raw}else{''}
if($before -and $before -notmatch 'OngoingUnderstanding (seven|nine)-tool|registerFilesystemTools'){
  throw 'Existing entrypoint is not an identified LConnect compatibility entrypoint; refusing to overwrite'
}
$backup=Join-Path $Target 'runtime\lconnect-mcp.before-ongoingunderstanding.mjs'
New-Item -ItemType Directory -Path (Join-Path $Target 'runtime') -Force | Out-Null
if($before -and -not(Test-Path $backup)){Copy-Item -LiteralPath $entry -Destination $backup}
$code="// OngoingUnderstanding nine-tool runtime; replaces LConnect's 154-tool catalog.`nimport { startServer } from './src/mcp.mjs';`nawait startServer();`n"
[IO.File]::WriteAllText($entry,$code,[Text.UTF8Encoding]::new($false))
Push-Location $Target
try{
  & npm ci --omit=dev --no-audit --no-fund
  if($LASTEXITCODE -ne 0){throw 'npm ci failed'}
  & node --check lconnect-mcp.mjs
  if($LASTEXITCODE -ne 0){throw 'entrypoint syntax failed'}
}finally{Pop-Location}
Write-Host 'Product deployed: OngoingUnderstanding scoped nine-tool runtime. Connection credentials and data were preserved.'
Write-Host 'Restart existing tunnel to activate the new catalog.'
