[CmdletBinding()]
param(
    [string]$ProductPath
)
$ErrorActionPreference='Stop'
if([string]::IsNullOrWhiteSpace($ProductPath)) {
    $SourceRepository=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
    $ProductPath=Join-Path $SourceRepository '..\..\..\Products\MCPTools\OngoingUnderstanding'
}
$Source=(Resolve-Path -LiteralPath $ProductPath).Path
$TemporaryRoot=Join-Path (Split-Path $Source -Parent) ('OU-relocation-test-'+[guid]::NewGuid().ToString('N'))
$Copies=@((Join-Path $TemporaryRoot 'Copy-A'),(Join-Path $TemporaryRoot 'Copy-B'))
$Logs=Join-Path $TemporaryRoot 'test-logs'
New-Item -ItemType Directory -Path $Logs -Force | Out-Null
try {
    foreach($Target in $Copies){
        New-Item -ItemType Directory -Path $Target -Force|Out-Null
        $Excluded=@(
            (Join-Path $Source 'data'),(Join-Path $Source 'logs'),(Join-Path $Source 'runtime'),
            (Join-Path $Source 'local-secrets'),(Join-Path $Source 'local-backups')
        )
        $SkipFiles=@((Join-Path $Source 'mcp-conf.yaml'),(Join-Path $Source 'mcp-conf.zip'))
        & robocopy.exe $Source $Target /E /XD $Excluded /XF $SkipFiles /R:0 /W:0 /NFL /NDL /NJH /NJS /NP | Out-Null
        if($LASTEXITCODE -ge 8){throw "Robocopy failed for $Target (code $LASTEXITCODE)"}
        foreach($relative in @('bin\node\node.exe','tunnel-client.exe','plugin-mcp.mjs','scripts\Probe-PluginMcp.mjs')){
            if(-not(Test-Path -LiteralPath (Join-Path $Target $relative) -PathType Leaf)){throw "Missing portable file $relative"}
        }
        if((Test-Path (Join-Path $Target 'local-secrets')) -or (Test-Path (Join-Path $Target 'mcp-conf.yaml'))){
            throw 'Unexpected copied secrets or Cloud Tunnel profile'
        }
        Write-Output ('RELOCATED_COPY='+$Target)
    }
    # Both copies must run their own Node/MCP code, databases, and logs
    # concurrently; this does NOT create two Cloud Tunnel connections.
    $Processes=@()
    for($i=0;$i -lt 2;$i++){
        $Folder=$Copies[$i];$Node=Join-Path $Folder 'bin\node\node.exe'
        $Probe=Join-Path $Folder 'scripts\Probe-PluginMcp.mjs'
        $Out=Join-Path $Logs ("probe-$i.out.txt");$Err=Join-Path $Logs ("probe-$i.err.txt")
        $Processes+= [pscustomobject]@{
            Process=(Start-Process -FilePath $Node -WorkingDirectory $Folder -ArgumentList ('"'+$Probe+'"') -RedirectStandardOutput $Out -RedirectStandardError $Err -PassThru)
            Out=$Out; Err=$Err; Folder=$Folder
        }
    }
    foreach($Item in $Processes){
        if(-not $Item.Process.WaitForExit(20000)){throw 'Portable MCP probe timed out'}
        $Result=Get-Content $Item.Out -Raw -ErrorAction SilentlyContinue
        $ExitCode=$Item.Process.ExitCode
        # Windows PowerShell 5.1 Start-Process may leave ExitCode null even after
        # WaitForExit; treat the protocol probe output as authoritative.
        if(($null -ne $ExitCode -and $ExitCode -ne 0) -or $Result -notmatch 'MCP_PROBE_PASS tools=9'){
            throw ("Portable MCP probe failed in "+$Item.Folder+" STDERR="+(Get-Content $Item.Err -Raw -ErrorAction SilentlyContinue))
        }
        if(-not(Test-Path (Join-Path $Item.Folder 'data\understanding.sqlite'))){throw 'Relocated MCP database was not created inside its folder'}
        Write-Output ('PORTABLE_MCP_PASS='+$Item.Folder)
    }
    if([string]::Equals((Join-Path $Copies[0] 'data\understanding.sqlite'),(Join-Path $Copies[1] 'data\understanding.sqlite'),[StringComparison]::OrdinalIgnoreCase)){
        throw 'Relocated copies unexpectedly share the same database path'
    }
    Write-Output 'RELOCATION_TWO_SEPARATE_FOLDERS_PASS'
} finally {
    foreach($Item in $Processes){
        if($Item.Process -and -not $Item.Process.HasExited){
            try{Stop-Process -Id $Item.Process.Id -Force -ErrorAction SilentlyContinue}catch{}
        }
    }
    if(Test-Path -LiteralPath $TemporaryRoot){Remove-Item -LiteralPath $TemporaryRoot -Recurse -Force -ErrorAction Stop}
    Write-Output 'TEST_COPIES_REMOVED'
}
