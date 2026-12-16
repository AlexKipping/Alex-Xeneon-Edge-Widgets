$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
& (Join-Path $PSScriptRoot 'build-update-checks.ps1')

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$widgets = @(
    @{ Directory = 'xe-player-for-spotify'; Package = 'XE-Player-for-Spotify' },
    @{ Directory = 'xe-sports-tracker'; Package = 'XE-Sports-Tracker' },
    @{ Directory = 'xe-weather-pro'; Package = 'XE-Weather-Pro' },
    @{ Directory = 'xe-toolbox-pro'; Package = 'XE-Toolbox-Pro' }
)

foreach ($widget in $widgets) {
    $source = Join-Path $root $widget.Directory
    $output = Join-Path $root ($widget.Package + '.icuewidget')
    if (Test-Path -LiteralPath $output) {
        Remove-Item -LiteralPath $output -Force
    }

    $stream = [System.IO.File]::Open($output, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::ReadWrite)
    $archive = New-Object System.IO.Compression.ZipArchive(
        $stream,
        [System.IO.Compression.ZipArchiveMode]::Create,
        $false
    )
    try {
        Get-ChildItem -LiteralPath $source -File -Recurse | Sort-Object FullName | ForEach-Object {
            $relative = $_.FullName.Substring($source.Length).TrimStart([char[]]@('\', '/')).Replace('\', '/')
            $entry = $archive.CreateEntry($relative, [System.IO.Compression.CompressionLevel]::Optimal)
            $entryStream = $entry.Open()
            $fileStream = [System.IO.File]::OpenRead($_.FullName)
            try {
                $fileStream.CopyTo($entryStream)
            } finally {
                $fileStream.Dispose()
                $entryStream.Dispose()
            }
        }
    } finally {
        $archive.Dispose()
        $stream.Dispose()
    }

    $archive = [System.IO.Compression.ZipFile]::OpenRead($output)
    try {
        if (-not $archive.GetEntry('manifest.json')) {
            throw "Package is missing its root manifest: $output"
        }
    } finally {
        $archive.Dispose()
    }
}
