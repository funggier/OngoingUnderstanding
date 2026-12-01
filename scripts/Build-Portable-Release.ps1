[CmdletBinding()]
param(
    [string]$Version = 'v0.3.0',
    [string]$ProductPath,
    [string]$OutputDirectory,
    [string]$VendorLicensesDirectory
)
$ErrorActionPreference='Stop'
$Source=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if([string]::IsNullOrWhiteSpace($ProductPath)){
    $ProductPath=Join-Path $Source '..\..\..\Products\MCPTools\OngoingUnderstanding'
}
$Product=(Resolve-Path -LiteralPath $ProductPath -ErrorAction Stop).Path
if([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory=Join-Path $Source 'dist'
}
if([string]::IsNullOrWhiteSpace($VendorLicensesDirectory)) {
    $VendorLicensesDirectory=Join-Path $Source 'dist\vendor-notices'
}
$Output=[IO.Path]::GetFullPath($OutputDirectory)
$Vendor=[IO.Path]::GetFullPath($VendorLicensesDirectory)
if($Version -notmatch '^v\d+\.\d+\.\d+$'){throw 'Version must match vMAJOR.MINOR.PATCH'}
if($Product -eq $Source){throw 'Source and installed Product must be distinct folders'}
$RequiredProduct=@('bin\node\node.exe','node_modules\@modelcontextprotocol\sdk','node_modules\zod','tunnel-client.exe')
foreach($relative in $RequiredProduct){
    if(-not(Test-Path -LiteralPath (Join-Path $Product $relative))){throw ('Missing Product runtime: '+$relative)}
}
$RequiredLicenses=@(
    'Node.js-v24.18.0-LICENSE.txt',
    'tunnel-client-LICENSE.txt',
    'tunnel-client-NOTICE.txt',
    'tunnel-client-v0.0.21-windows-amd64-licenses.txt'
)
foreach($relative in $RequiredLicenses){
    if(-not(Test-Path -LiteralPath (Join-Path $Vendor $relative) -PathType Leaf)){
        throw "Third-party license missing: $relative. Obtain original vendor license files before publishing."
    }
}
$NodeVersion=(& (Join-Path $Product 'bin\node\node.exe') -v).Trim()
if($NodeVersion -ne 'v24.18.0'){throw "Node version $NodeVersion does not match bundled redistribution notices"}
$TunnelVersion=(& (Join-Path $Product 'tunnel-client.exe') --version 2>&1 | Out-String).Trim()
if($TunnelVersion -notmatch '^0[.]0[.]21\+'){throw "Tunnel client $TunnelVersion does not match bundled license report"}
# Stage only explicit public code and upstream binaries. Never copy Product data,
# connection settings, credentials, logs, runtime PID files, or personal backups.
$Parent=Join-Path $Output ('build-'+[guid]::NewGuid().ToString('N'))
$Stage=Join-Path $Parent 'OngoingUnderstanding'
$Archive=Join-Path $Output ('OngoingUnderstanding-Windows-x64-Portable-'+$Version+'.zip')
New-Item -ItemType Directory -Path $Output,$Stage -Force | Out-Null
try {
    $AllowedSourceFolders=@('src','scripts','docs','skills','tests')
    foreach($folder in $AllowedSourceFolders){
        Copy-Item -LiteralPath (Join-Path $Source $folder) -Destination (Join-Path $Stage $folder) -Recurse -Force -ErrorAction Stop
    }
    $SourceFiles=@(Get-ChildItem -LiteralPath $Source -File -Force | Where-Object {
        $_.Extension -in @('.bat','.cmd','.ps1','.mjs','.json') -or
        $_.Name -in @('README.md','LICENSE')
    })
    foreach($file in $SourceFiles){
        Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $Stage $file.Name) -Force
    }
    $NodeTarget=Join-Path $Stage 'bin\node'
    New-Item -ItemType Directory -Path $NodeTarget -Force|Out-Null
    Copy-Item -LiteralPath (Join-Path $Product 'bin\node\node.exe') -Destination (Join-Path $NodeTarget 'node.exe') -Force
    Copy-Item -LiteralPath (Join-Path $Product 'tunnel-client.exe') -Destination (Join-Path $Stage 'tunnel-client.exe') -Force
    # The exact npm dependency tree, including individual package licenses.
    Copy-Item -LiteralPath (Join-Path $Product 'node_modules') -Destination (Join-Path $Stage 'node_modules') -Recurse -Force
    $Notices=Join-Path $Stage 'THIRD_PARTY_LICENSES'
    New-Item -ItemType Directory -Path $Notices -Force|Out-Null
    foreach($file in $RequiredLicenses){
        Copy-Item -LiteralPath (Join-Path $Vendor $file) -Destination (Join-Path $Notices $file) -Force
    }
    @'
Third-party components and licenses / ส่วนประกอบภายนอก
- Node.js v24.18.0: https://nodejs.org/ and https://github.com/nodejs/node
- Secure MCP Tunnel Client v0.0.21: https://github.com/openai/tunnel-client
- npm dependencies: individual LICENSE files shipped with each package in node_modules

This archive is an unconfigured standalone Portable program.
No local-secrets, API keys, user settings, personal SQLite data, runtime PID/log
files, or previous backups are included.
'@ | Set-Content -LiteralPath (Join-Path $Notices 'README.txt') -Encoding UTF8
    'OngoingUnderstanding '+$Version | Set-Content -LiteralPath (Join-Path $Stage 'VERSION.txt') -Encoding ASCII

    # Inspect the complete staging tree before compressing, fail-closed.
    $Bad=@(Get-ChildItem -LiteralPath $Stage -Recurse -Force | Where-Object {
        $Rel=$_.FullName.Substring($Stage.Length+1).Replace('\','/')
        $PathParts=$Rel.Split('/')
        if($PathParts[0] -eq 'node_modules'){return $false}
        ($PathParts -contains 'local-secrets') -or ($PathParts -contains 'data') -or
        ($PathParts -contains 'runtime') -or ($PathParts -contains 'logs') -or
        ($PathParts -contains 'local-backups') -or
        $Rel -match '(^|/)(mcp-conf[.]yaml|credentials[.]json[.]enc|understanding[.]sqlite.*)$'
    })
    if($Bad.Count){throw ('Sensitive files found in release staging: '+(($Bad|Select-Object -First 5 -ExpandProperty FullName) -join '; '))}
    foreach($required in @('docs\USER_GUIDE_TH.md','docs\RELEASE_NOTES_v0.3.0_TH.md','src\admin.mjs','Reset-Data.bat','Start-Plugin.cmd','THIRD_PARTY_LICENSES\Node.js-v24.18.0-LICENSE.txt')){
        if(-not(Test-Path -LiteralPath (Join-Path $Stage $required) -PathType Leaf)){throw "Missing required staged release file: $required"}
    }

    $Node=Join-Path $Stage 'bin\node\node.exe'
    & $Node --check (Join-Path $Stage 'src\admin.mjs')
    if($LASTEXITCODE -ne 0){throw 'Staged Reset CLI syntax failed'}
    # Probe MCP in an isolated fresh data path to avoid contaminating the ZIP.
    $ProbeData=Join-Path $Parent 'probe-data'
    $env:OU_DATA_DIR=$ProbeData
    Push-Location $Stage
    try {
        & $Node (Join-Path $Stage 'scripts\Probe-PluginMcp.mjs')
        if($LASTEXITCODE -ne 0){throw 'Portable staged MCP probe failed'}
    } finally {
        Pop-Location
        Remove-Item Env:OU_DATA_DIR -ErrorAction SilentlyContinue
    }
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if(Test-Path -LiteralPath $Archive){Remove-Item -LiteralPath $Archive -Force}
    [IO.Compression.ZipFile]::CreateFromDirectory($Stage,$Archive,[IO.Compression.CompressionLevel]::Optimal,$true)
    $Zip=[IO.Compression.ZipFile]::OpenRead($Archive)
    try {
        $Entries=@($Zip.Entries | ForEach-Object {$_.FullName.Replace('\','/')})
        $Leaks=@($Entries|Where-Object {
            if($_ -match '/node_modules/'){return $false}
            $_ -match '(?i)(^|/)(data|local-secrets|runtime|logs|local-backups)/|mcp-conf[.]yaml|credentials[.]json[.]enc|understanding[.]sqlite'
        })
        if($Leaks.Count){throw ('Sensitive paths in generated ZIP: '+($Leaks -join '; '))}
        if(@($Entries|Where-Object{$_ -match '/docs/USER_GUIDE_TH[.]md$'}).Count -ne 1) {throw 'Thai user guide absent from ZIP'}
        if(@($Entries|Where-Object{$_ -match '/bin/node/node[.]exe$'}).Count -ne 1){throw 'Node runtime absent from ZIP'}
        Write-Host ('ZIP_ENTRIES='+$Entries.Count)
    } finally {$Zip.Dispose()}
    Write-Host ('RELEASE_FILE='+$Archive)
    Write-Host ('RELEASE_SIZE_MIB='+[Math]::Round((Get-Item $Archive).Length/1MB,2))
    Write-Host ('RELEASE_SHA256='+(Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash)
    Write-Host 'PORTABLE_RELEASE_PACKAGE_PASS'
} finally {
    if(Test-Path -LiteralPath $Parent){Remove-Item -LiteralPath $Parent -Recurse -Force -ErrorAction SilentlyContinue}
}
