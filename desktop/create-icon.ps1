param([Parameter(Mandatory=$true)][string]$Source)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$image = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $Source).Path)
try {
    $frames = @()
    foreach ($size in @(16, 32, 48, 64, 128, 256)) {
        $bitmap = [System.Drawing.Bitmap]::new($size, $size)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try {
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.DrawImage($image, 0, 0, $size, $size)
            $stream = [System.IO.MemoryStream]::new()
            $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
            $frames += ,$stream.ToArray()
            $stream.Dispose()
        } finally { $graphics.Dispose(); $bitmap.Dispose() }
    }
    $output = [System.IO.BinaryWriter]::new([System.IO.File]::Create((Join-Path $PSScriptRoot 'icon.ico')))
    try {
        $output.Write([uint16]0); $output.Write([uint16]1); $output.Write([uint16]$frames.Count)
        $offset = 6 + 16 * $frames.Count
        $sizes = @(16, 32, 48, 64, 128, 256)
        for ($i = 0; $i -lt $frames.Count; $i++) {
            $dimension = [byte]($sizes[$i] % 256)
            $output.Write($dimension); $output.Write($dimension); $output.Write([byte]0); $output.Write([byte]0)
            $output.Write([uint16]1); $output.Write([uint16]32)
            $output.Write([uint32]$frames[$i].Length); $output.Write([uint32]$offset)
            $offset += $frames[$i].Length
        }
        foreach ($frame in $frames) { $output.Write([byte[]]$frame) }
    } finally { $output.Dispose() }
} finally { $image.Dispose() }
