# Copies the .tasks folder of every project the daily Koma tracks into Koma Dev's own Projects folder, never the other way.
[CmdletBinding()]
param(
    # Koma Dev's data folder.
    [string]$DevFolder = (Join-Path $env:LOCALAPPDATA 'io.github.fuzen777.koma.dev'),
    # The daily command line, which knows the projects.
    [string]$Koma = 'D:\Apps\Fuzen\Koma\cli\koma.exe'
)
$ErrorActionPreference = 'Stop'
if ((Split-Path $DevFolder -Leaf) -notmatch '\.dev$') { throw "$DevFolder isn't a Dev data folder." }
if (Get-Process | Where-Object { $_.ProcessName -eq 'Koma Dev' -or $_.MainWindowTitle -like 'Koma Dev*' }) { throw 'Close Koma Dev first, so it does not write over the copies.' }

$listed = & $Koma projects list --json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Koma could not list its projects.' }
$projects = @(if ($listed.PSObject.Properties['data']) { $listed.data } else { $listed })
$target = Join-Path $DevFolder 'Projects'
if ((Test-Path -LiteralPath $target) -and (Get-ChildItem -LiteralPath $target -Force)) {
    $kept = Join-Path $DevFolder ('before-copy-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    Move-Item -LiteralPath $target -Destination $kept
    Write-Host "Kept Dev's previous boards in $kept"
}
foreach ($project in $projects) {
    $tasks = Join-Path $project.path '.tasks'
    if (!(Test-Path -LiteralPath (Join-Path $tasks 'project.json') -PathType Leaf)) { continue }
    $name = $project.name -replace '[\\/:*?"<>|]', '-'
    $folder = Join-Path $target "$($project.prefix) $name"
    [void][IO.Directory]::CreateDirectory($folder)
    Copy-Item -LiteralPath $tasks -Destination $folder -Recurse
    Write-Host "Copied $($project.name)"
}
