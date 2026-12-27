# Genera game/thumbs/<Groups|Plots|Illuminati>/*.jpg (360 px de ancho, JPEG q80)
# para las 421 cartas. Ejecutar desde la raiz del repo:
#   powershell -ExecutionPolicy Bypass -File scripts/build_thumbs.ps1
Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = [System.Drawing.Imaging.EncoderParameters]::new(1)
$ep.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]80)
$root = (Get-Location).Path
$dst = Join-Path $root 'thumbs'
New-Item -ItemType Directory -Force $dst | Out-Null
$n = 0
foreach ($dir in 'Groups','Plots','Illuminati') {
  $outDir = Join-Path $dst $dir
  New-Item -ItemType Directory -Force $outDir | Out-Null
  Get-ChildItem $dir -File -Filter *.png | ForEach-Object {
    $img = [System.Drawing.Image]::FromFile($_.FullName)
    try {
      $w = 360; $h = [int][math]::Round($img.Height * $w / $img.Width)
      $bmp = New-Object System.Drawing.Bitmap($w, $h)
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.DrawImage($img, 0, 0, $w, $h)
      $g.Dispose()
      $bmp.Save((Join-Path $outDir ($_.BaseName + '.jpg')), $codec, $ep)
      $bmp.Dispose(); $n++
    } finally { $img.Dispose() }
  }
}
$ep.Dispose()
Write-Output ("thumbs generated: " + $n)
