param(
    [ValidateSet('dev', 'web', 'check', 'build')]
    [string]$Mode = 'dev'
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

# Refresh paths so a terminal opened before installation also works.
# Each folder is added once: re-running the script in the same terminal used to
# grow PATH past the Windows limit, after which cmd could no longer find node or tauri.
$seenPaths = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$pathParts = foreach ($entry in @(
        [Environment]::GetEnvironmentVariable('Path', 'User'),
        [Environment]::GetEnvironmentVariable('Path', 'Machine'),
        $env:Path
    ) -join ';' -split ';') {
    $folder = $entry.Trim()
    if ($folder -and $seenPaths.Add($folder.TrimEnd('\'))) { $folder }
}
$env:Path = $pathParts -join ';'

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'Node.js 24 LTS and npm must be installed first.'
}
if ($Mode -in @('dev', 'build') -and -not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw 'Install Rust with the x86_64-pc-windows-msvc toolchain first.'
}
if (-not (Test-Path 'node_modules')) {
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

switch ($Mode) {
    'dev' { & npm.cmd run tauri -- dev }
    'web' { & npm.cmd run dev }
    'build' { & npm.cmd run tauri -- build --bundles nsis }
    'check' {
        foreach ($task in @('build', 'lint', 'test')) {
            & npm.cmd run $task
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
    }
}
exit $LASTEXITCODE
