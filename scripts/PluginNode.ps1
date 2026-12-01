# Prefer Node.js shipped inside the extracted Plugin directory.
function Resolve-PluginNode {
  [CmdletBinding()]
  param([Parameter(Mandatory=$true)][string]$Root,[switch]$RequireBundled)
  $Portable=Join-Path $Root 'bin\node\node.exe'
  if(Test-Path -LiteralPath $Portable -PathType Leaf) {
    $Version=(& $Portable -v).Trim()
    if($LASTEXITCODE -ne 0 -or $Version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {throw "Bundled Node runtime must be version 24 or newer: $Version"}
    return [pscustomobject]@{Exe=$Portable;Bundled=$true;Dir=(Split-Path $Portable -Parent);Version=$Version}
  }
  if($RequireBundled){throw "Portable Node.js missing at bin\node\node.exe. Bundle the runtime with scripts\Prepare-Portable-Node.ps1."}
  $Cmd=Get-Command node.exe -ErrorAction SilentlyContinue
  if(-not $Cmd) {throw "Node.js 24+ missing. This folder has no bundled bin\node\node.exe. Copy the portable runtime to that path or install Node.js."}
  $Version=(& $Cmd.Source -v).Trim()
  if($LASTEXITCODE -ne 0 -or $Version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {throw "Node.js version 24 or newer required; found $Version"}
  return [pscustomobject]@{Exe=$Cmd.Source;Bundled=$false;Dir=(Split-Path $Cmd.Source -Parent);Version=$Version}
}
