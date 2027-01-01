param([switch]$GitHubUpdates)

$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $options = @('build', '--locked', '--release', '--target', 'x86_64-pc-windows-msvc')
    if ($GitHubUpdates) { $options += @('--features', 'github-updates') }
    & cargo @options
    if ($LASTEXITCODE -ne 0) { throw 'Cargo build failed' }

    $metadata = cargo metadata --no-deps --locked --format-version 1 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Could not locate the cargo target directory' }
    $source = Join-Path $metadata.target_directory 'x86_64-pc-windows-msvc/release/lounge-hub.exe'
    $dist = New-Item -ItemType Directory -Force -Path "$PSScriptRoot/dist"
    $output = Join-Path $dist.FullName 'Lounge-Hub-Windows-x64.exe'
    Copy-Item -LiteralPath $source -Destination $output -Force
    Write-Output $output
}
finally {
    Pop-Location
}
