[CmdletBinding()]
param([switch]$Elevated)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Runtime = Join-Path $Root 'runtime'
$State = Join-Path $Runtime 'launcher.pid'
$Expected = Join-Path $Root 'tunnel-client.exe'
$ProcessHelper = Join-Path $Root 'scripts\PluginProcessIdentity.ps1'
$ElevationHelper = Join-Path $Root 'scripts\PluginElevation.ps1'
if (-not (Test-Path -LiteralPath $ElevationHelper -PathType Leaf)) { throw "Missing Plugin elevation helper: $ElevationHelper" }
. $ElevationHelper
if (-not (Test-Path -LiteralPath $ProcessHelper -PathType Leaf)) {
    throw "Missing Plugin process identity helper: $ProcessHelper"
}
. $ProcessHelper

function Assert-PluginBackupFilesReady {
    [CmdletBinding()]
    param([int]$Attempts = 15)
    # ZIP tools usually cannot open a file with a conflicting writer handle.
    # Inspect only Plugin-owned mutable files. Never delete or modify SQLite WAL/SHM.
    $Files = @()
    foreach ($folder in @('data', 'logs')) {
        $Dir = Join-Path $Root $folder
        if (Test-Path -LiteralPath $Dir -PathType Container) {
            $Files += @(Get-ChildItem -LiteralPath $Dir -File -Recurse -ErrorAction Stop)
        }
    }
    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        $Locked = @()
        foreach ($file in $Files) {
            $stream = $null
            try {
                $stream = [IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
            } catch {
                $Locked += $file.FullName
            } finally {
                if ($stream) { $stream.Dispose() }
            }
        }
        if ($Locked.Count -eq 0) {
            Write-Host "Plugin data/log files are released for backup ($($Files.Count) checked)."
            return
        }
        if ($attempt -lt $Attempts) { Start-Sleep -Milliseconds 200 }
    }
    throw ("Plugin files are still locked after stop: " + ($Locked -join '; '))
}

if (-not (Test-Path -LiteralPath $State -PathType Leaf)) {
    Write-Host 'No Plugin tunnel PID file was found.'
    Assert-PluginBackupFilesReady
    Write-Host 'OngoingUnderstanding Plugin is stopped and local data/log files are ready for ZIP.'
    return
}

$RawId = (Get-Content -LiteralPath $State -Raw).Trim()
$Id = 0
if (-not [int]::TryParse($RawId,[ref]$Id) -or $Id -le 0) {
    throw 'Invalid tunnel PID file: refusing to stop an unknown process.'
}
$Identity = Get-PluginTunnelProcessIdentity -ProcessId $Id -ExpectedPath $Expected
if ($Identity.State -eq 'unverified') {
    if (-not $Elevated -and -not (Test-PluginIsElevated)) {
        Invoke-PluginElevatedOperatorScript -ScriptName 'Stop-Plugin.ps1' -Root $Root
        if (Test-Path -LiteralPath $State) { throw 'Elevated Stop returned but the launcher PID file remains.' }
        Assert-PluginBackupFilesReady
        return
    }
    throw "Refusing to stop PID ${Id}: Windows cannot verify executable identity, including from an elevated context."
}
if ($Identity.State -eq 'foreign') {
    throw "Refusing to stop PID $Id because it does not belong to this Plugin."
}

if ($Identity.State -eq 'owned') {
    # Snapshot the exact Plugin process descendants. A reused Windows PID can
    # appear as ParentProcessId on older unrelated system processes, so reject
    # such stale links with process creation-time comparisons.
    $AllProcesses = @(Get-CimInstance Win32_Process -ErrorAction Stop)
    $RootProcess = @($AllProcesses | Where-Object { [int]$_.ProcessId -eq $Id } | Select-Object -First 1)
    if ($RootProcess.Count -ne 1) {
        throw "Tunnel PID $Id exited while collecting its process tree; rerun Stop-Plugin.cmd."
    }
    $RootCreated = [DateTime]$RootProcess[0].CreationDate
    $Descendants = @(Get-PluginVerifiedDescendants -RootProcessId $Id -ProcessSnapshot $AllProcesses)
    # Capture every child's verified image BEFORE the tunnel parent is stopped.
    # Windows clears ExePath on a process exiting after its parent terminates.
    # A missing image on a still-running child is a preflight blocker, not a
    # reason to leave a partially stopped process tree.
    foreach ($Child in $Descendants) {
        $ChildId = [int]$Child.ProcessId
        $SnapshotChild = @($AllProcesses | Where-Object { [int]$_.ProcessId -eq $ChildId } | Select-Object -First 1)
        if ($SnapshotChild.Count -ne 1) { throw "Missing Plugin descendant in process snapshot: PID $ChildId" }
        $Image = Get-PluginCanonicalProcessPath -ImagePath ([string]$SnapshotChild[0].ExecutablePath)
        if (-not $Image) { $Image = Get-PluginProcessImageFromWin32 -ProcessId $ChildId }
        if (-not $Image -and (Get-Process -Id $ChildId -ErrorAction SilentlyContinue)) {
            throw "Cannot verify executable path of live Plugin descendant PID $ChildId; refusing partial shutdown."
        }
        $Child | Add-Member -NotePropertyName VerifiedImage -NotePropertyValue $Image -Force
    }
    # Preflight termination rights for the entire verified process set. Avoid
    # stopping only the parent, then discovering a child requires elevation.
    $CannotTerminate = @(@($Id) + @($Descendants | ForEach-Object { [int]$_.ProcessId }) |
        Where-Object { -not (Test-PluginCanTerminateProcess -ProcessId ([int]$_)) })
    if ($CannotTerminate.Count -gt 0) {
        if (-not $Elevated -and -not (Test-PluginIsElevated)) {
            Write-Host ('Administrator permission required for verified Plugin PID(s): '+($CannotTerminate -join ','))
            Invoke-PluginElevatedOperatorScript -ScriptName 'Stop-Plugin.ps1' -Root $Root
            if (Test-Path -LiteralPath $State) { throw 'Elevated Stop returned but the launcher PID file remains.' }
            Assert-PluginBackupFilesReady
            return
        }
        throw ('Access denied: unable to terminate verified Plugin PID(s) '+($CannotTerminate -join ',')+'. Run as the owner Administrator or inspect process security; no unsafe fallback will be attempted.')
    }
    Write-Host "Stopping verified Plugin tunnel PID $Id and $($Descendants.Count) verified descendant(s)."

    # Do not use taskkill /T: its generic parent-PID traversal may include
    # unrelated system processes when Windows has reused an old PID.
    $BeforeStop = Get-PluginTunnelProcessIdentity -ProcessId $Id -ExpectedPath $Expected
    if (-not $BeforeStop.Owned) {
        throw "Plugin tunnel identity changed during Stop (state $($BeforeStop.State)); refusing to terminate another process."
    }
    $CurrentRoot = Get-CimInstance Win32_Process -Filter "ProcessId=$Id" -ErrorAction SilentlyContinue
    if (-not $CurrentRoot -or [DateTime]$CurrentRoot.CreationDate -ne $RootCreated) {
        throw "Tunnel PID $Id changed lifetime while stopping. Retry after inspecting the launcher PID file."
    }
    # Stop-Process can demand more Windows process rights than PROCESS_TERMINATE.
    # Terminate the already validated image/lifetime via a single native handle.
    Invoke-PluginTerminateVerifiedProcess -ProcessId $Id -ExpectedPath $Expected -ExpectedCreationTime $RootCreated

    # Terminate precisely the observed children, deepest first. Recheck the
    # original creation time, parent and executable name to exclude reused PIDs.
    foreach ($Child in @($Descendants | Sort-Object Depth -Descending)) {
        $ChildId = [int]$Child.ProcessId
        $Live = Get-CimInstance Win32_Process -Filter "ProcessId=$ChildId" -ErrorAction SilentlyContinue
        if (-not $Live) { continue }
        if ([DateTime]$Live.CreationDate -ne $Child.Started -or
            [string]$Live.Name -ne [string]$Child.Name -or
            [int]$Live.ParentProcessId -ne [int]$Child.ParentProcessId) {
            Write-Warning "PID $ChildId no longer matches the verified Plugin descendant. Will not stop it."
            continue
        }
        if (-not $Child.VerifiedImage) {
            # An unresolvable child has already exited since the initial snapshot.
            # A still-running child without a verified image must not be killed.
            throw "Missing preflight-verified image for Plugin descendant PID $ChildId."
        }
        Invoke-PluginTerminateVerifiedProcess -ProcessId $ChildId -ExpectedPath $Child.VerifiedImage -ExpectedCreationTime ([DateTime]$Child.Started)
    }

    $Tracked = @([pscustomobject]@{
        ProcessId=$Id; Started=$RootCreated; Name=[string]$RootProcess[0].Name
    }) + @($Descendants)
    $Remaining = @()
    for ($Attempt=0; $Attempt -lt 20; $Attempt++) {
        $Remaining = @()
        foreach ($TrackedProcess in $Tracked) {
            $Live = Get-CimInstance Win32_Process -Filter ("ProcessId="+[int]$TrackedProcess.ProcessId) -ErrorAction SilentlyContinue
            if ($Live -and [DateTime]$Live.CreationDate -eq [DateTime]$TrackedProcess.Started -and
                [string]$Live.Name -eq [string]$TrackedProcess.Name) {
                $Remaining += [int]$TrackedProcess.ProcessId
            }
        }
        if ($Remaining.Count -eq 0) { break }
        Start-Sleep -Milliseconds 250
    }
    if ($Remaining.Count -gt 0) {
        throw ("Verified Plugin processes did not close: " + ($Remaining -join ','))
    }
    Write-Host "Plugin tunnel and verified descendants stopped ($($Tracked.Count) process(es))."
} else {
    Write-Host "Tunnel PID $Id was already stopped; checking for leftover file locks."
}

# Do not remove the launcher PID file until the critical files are all released,
# so a failure remains diagnosable. The PID can become stale in this case.
Assert-PluginBackupFilesReady
if (Test-Path -LiteralPath $State -PathType Leaf) {
    Remove-Item -LiteralPath $State -Force -ErrorAction Stop
}
$ChildPidFile = Join-Path $Runtime 'tunnel-client.pid'
if (Test-Path -LiteralPath $ChildPidFile -PathType Leaf) {
    $ChildText = (Get-Content -LiteralPath $ChildPidFile -Raw).Trim()
    if ($ChildText -eq [string]$Id) {
        Remove-Item -LiteralPath $ChildPidFile -Force
    }
}
Write-Host 'OngoingUnderstanding Plugin stopped. Data/log files are ready for ZIP.'