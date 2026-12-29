# Copies the daily Koma database, companion files, and tracked projects into Koma Dev's sandbox, never the other way.
[CmdletBinding()]
param(
    # Koma Dev's data folder.
    [string]$DevFolder = (Join-Path $env:LOCALAPPDATA 'io.github.fuzen777.koma.dev'),
    # The daily command line, which knows the projects.
    [string]$Koma = 'D:\Apps\Fuzen\Koma\cli\koma.exe',
    # Optional override for the daily Koma data folder (defaults to local data\ beside Koma.exe or LocalAppData).
    [string]$DailyDataFolder = ''
)
$ErrorActionPreference = 'Stop'
if ((Split-Path $DevFolder -Leaf) -notmatch '\.dev$') { throw "$DevFolder isn't a Dev data folder." }
if (Get-Process | Where-Object { $_.ProcessName -eq 'Koma Dev' -or $_.MainWindowTitle -like 'Koma Dev*' }) { throw 'Close Koma Dev first, so it does not write over the copies.' }

if (-not $DailyDataFolder) {
    $appRoot = Split-Path (Split-Path $Koma -Parent) -Parent
    $localCandidate = Join-Path $appRoot 'data'
    if (Test-Path -LiteralPath (Join-Path $localCandidate 'koma.db') -PathType Leaf) {
        $DailyDataFolder = $localCandidate
    } else {
        $DailyDataFolder = Join-Path $env:LOCALAPPDATA 'io.github.fuzen777.koma'
    }
}

$dailyDb = Join-Path $DailyDataFolder 'koma.db'
if (!(Test-Path -LiteralPath $dailyDb -PathType Leaf)) {
    throw "Daily Koma database not found at $dailyDb."
}

$listed = & $Koma projects list --json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Koma could not list its projects.' }
$projects = @(if ($listed.PSObject.Properties['data']) { $listed.data } else { $listed })

[void][IO.Directory]::CreateDirectory($DevFolder)
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path $DevFolder "before-copy-$timestamp"
$target = Join-Path $DevFolder 'Projects'

if ((Test-Path -LiteralPath $target) -and (Get-ChildItem -LiteralPath $target -Force)) {
    [void][IO.Directory]::CreateDirectory($backupRoot)
    Move-Item -LiteralPath $target -Destination (Join-Path $backupRoot 'Projects')
    Write-Host "Kept Dev's previous boards in $backupRoot"
}

foreach ($file in @('koma.db', 'koma.db-wal', 'koma.db-shm')) {
    $devFile = Join-Path $DevFolder $file
    if (Test-Path -LiteralPath $devFile -PathType Leaf) {
        [void][IO.Directory]::CreateDirectory($backupRoot)
        Move-Item -LiteralPath $devFile -Destination (Join-Path $backupRoot $file)
    }
}

foreach ($file in @('koma.db', 'koma.db-wal', 'koma.db-shm')) {
    $srcFile = Join-Path $DailyDataFolder $file
    if (Test-Path -LiteralPath $srcFile -PathType Leaf) {
        Copy-Item -LiteralPath $srcFile -Destination (Join-Path $DevFolder $file) -Force
    }
}

foreach ($dirName in @('files', 'project-icons')) {
    $srcDir = Join-Path $DailyDataFolder $dirName
    $dstDir = Join-Path $DevFolder $dirName
    if (Test-Path -LiteralPath $dstDir) {
        Remove-Item -LiteralPath $dstDir -Recurse -Force
    }
    if (Test-Path -LiteralPath $srcDir -PathType Container) {
        Copy-Item -LiteralPath $srcDir -Destination $dstDir -Recurse -Force
    }
}

[void][IO.Directory]::CreateDirectory($target)
$localPaths = [ordered]@{}
foreach ($project in $projects) {
    $name = $project.name -replace '[\\/:*?"<>|]', '-'
    $folder = Join-Path $target "$($project.prefix) $name"
    [void][IO.Directory]::CreateDirectory($folder)

    $tracker = @{ uid = $project.uid } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $folder '.koma'), "$tracker`n", [Text.UTF8Encoding]::new($false))
    $localPaths[$project.uid] = $folder

    # If the daily project still has a legacy .tasks folder (pre-cutover), copy it so Koma Dev's
    # upgrade migration can import any legacy checks, releases, or files into its copied DB.
    if ($project.path) {
        $tasks = Join-Path $project.path '.tasks'
        if (Test-Path -LiteralPath (Join-Path $tasks 'project.json') -PathType Leaf) {
            Copy-Item -LiteralPath $tasks -Destination $folder -Recurse -Force
        }
    }
    Write-Host "Prepared $($project.name)"
}

$machinePath = Join-Path $DevFolder 'machine.json'
$machineId = [guid]::NewGuid().ToString()
$machineName = "$env:COMPUTERNAME (Dev)"
if (Test-Path -LiteralPath $machinePath -PathType Leaf) {
    try {
        $existing = Get-Content -LiteralPath $machinePath -Raw | ConvertFrom-Json
        if ($existing.machine_id) { $machineId = $existing.machine_id }
        if ($existing.machine_name) { $machineName = $existing.machine_name }
    } catch { }
}
$machineConfig = [ordered]@{
    machine_id              = $machineId
    machine_name            = $machineName
    backup_interval_minutes = 10
    backup_on_close         = $true
    load_backup_on_open     = $true
    last_backed_up_seq      = 0
    local_project_paths     = $localPaths
}
[IO.File]::WriteAllText(
    $machinePath,
    ($machineConfig | ConvertTo-Json -Depth 5),
    [Text.UTF8Encoding]::new($false)
)
Write-Host "Copied daily SQLite workspace and mapped $($projects.Count) projects into $target"
