[CmdletBinding()]
param(
    [string]$RootPath,
    [string]$NodeExecutable
)
$ErrorActionPreference='Stop'
if([string]::IsNullOrWhiteSpace($RootPath)){
    $RootPath=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
}
$Target=(Resolve-Path -LiteralPath $RootPath -ErrorAction Stop).Path
if([string]::IsNullOrWhiteSpace($NodeExecutable)){
    $NodeExecutable=(Get-Command node.exe -ErrorAction Stop).Source
}
if(-not(Test-Path -LiteralPath $NodeExecutable -PathType Leaf)){throw 'Node executable was not found'}
$Version=(& $NodeExecutable -v).Trim()
if($LASTEXITCODE -ne 0 -or $Version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24){
    throw "Portable runtime requires Node.js >=24; detected $Version"
}
$Folder=Join-Path $Target 'bin\node'
New-Item -ItemType Directory -Force -Path $Folder|Out-Null
$Destination=Join-Path $Folder 'node.exe'
if(-not [string]::Equals([IO.Path]::GetFullPath($NodeExecutable),[IO.Path]::GetFullPath($Destination),[StringComparison]::OrdinalIgnoreCase)) {
    Copy-Item -LiteralPath $NodeExecutable -Destination $Destination -Force
}
if((Get-FileHash -LiteralPath $NodeExecutable).Hash -ne (Get-FileHash -LiteralPath $Destination).Hash){throw 'Portable Node copy hash mismatch'}
$FromVersion=(& $Destination -v).Trim()
if($FromVersion -ne $Version){throw "Portable Node runtime version mismatch: $FromVersion vs $Version"}
Write-Host "Bundled Node.js $Version in $Destination"
Write-Host 'Runtime is relocatable. Include bin/node/node.exe and node_modules in folder copies.'
Write-Host 'The Node runtime and other third-party components must retain their respective redistribution licenses.'
