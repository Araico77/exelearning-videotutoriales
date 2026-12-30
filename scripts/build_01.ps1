$ErrorActionPreference = 'Stop'

$base   = 'C:\Users\raraicoa\.gemini\antigravity\scratch\exelearning-videotutoriales'
$resDir = Join-Path $base 'tmp\manual_real\content\resources'
$segDir = Join-Path $base 'tmp\segments'
$vidDir = Join-Path $base 'videos'
$assets = Join-Path $base 'assets'

New-Item -ItemType Directory -Force -Path $segDir | Out-Null
New-Item -ItemType Directory -Force -Path $vidDir | Out-Null

$ff = 'C:\Users\raraicoa\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe'
$fp = 'C:\Users\raraicoa\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffprobe.exe'
$srcAudio = Join-Path $base 'entrada\narracion\01_prueba_inicial.mp3'

# 1. Measure original Pista 1 duration
$origDur = [double](& $fp -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $srcAudio)
$introDur = 4.0
$outroDur = 4.0
$totalDur = [math]::Round($introDur + $origDur + $outroDur, 2)
Write-Host "Original Pista 1 duration: $origDur s | Total video duration: $totalDur s"

# 2. Build normalized stereo voice track (uniform linear gain to -16 LUFS, TP -1 dBTP, NO pitch/speed/effects)
$wavNorm = Join-Path $base 'tmp\01_voz_norm.wav'
$flacOut = Join-Path $vidDir '01_prueba_inicial_voz.flac'

# Pass 1 loudnorm on mono padded audio -> exact measured values
$paddedRaw = Join-Path $base 'tmp\01_voz_padded.wav'
& $ff -y -hide_banner -loglevel error -i $srcAudio `
  -af "adelay=4000|4000,apad=pad_dur=4.0,pan=stereo|c0=c0|c1=c0" `
  -ar 48000 -c:a pcm_s24le $paddedRaw

$ErrorActionPreference = 'Continue'
$statsOut = & $ff -hide_banner -i $paddedRaw -af "loudnorm=I=-16:TP=-1:LRA=11:print_format=json" -f null - 2>&1 | Out-String
$ErrorActionPreference = 'Stop'
$jsonMatch = [regex]::Match($statsOut, '\{[\s\S]*?"input_i"[\s\S]*?\}')
if (-not $jsonMatch.Success) { throw "Could not parse loudnorm stats" }
$st = $jsonMatch.Value | ConvertFrom-Json
Write-Host "Padded voice input_i=$($st.input_i) LUFS | input_tp=$($st.input_tp) dBTP | target_offset=$($st.target_offset)"

# Pass 2 loudnorm (linear=true preserves original dynamics/timbre uniformly!)
$lnFilter = "loudnorm=I=-16:TP=-1:LRA=11:measured_I=$($st.input_i):measured_TP=$($st.input_tp):measured_LRA=$($st.input_lra):measured_thresh=$($st.input_thresh):offset=$($st.target_offset):linear=true:print_format=summary"
& $ff -y -hide_banner -loglevel error -i $paddedRaw -af $lnFilter -ar 48000 -c:a pcm_s24le $wavNorm
& $ff -y -hide_banner -loglevel error -i $wavNorm -c:a flac $flacOut

# Verify final audio loudness
$ErrorActionPreference = 'Continue'
$verifyOut = & $ff -hide_banner -i $wavNorm -af "loudnorm=I=-16:TP=-1:LRA=11:print_format=json" -f null - 2>&1 | Out-String
$ErrorActionPreference = 'Stop'
$vMatch = [regex]::Match($verifyOut, '\{[\s\S]*?"input_i"[\s\S]*?\}')
$vst = $vMatch.Value | ConvertFrom-Json
Write-Host "VERIFIED FINAL AUDIO: I=$($vst.input_i) LUFS | TP=$($vst.input_tp) dBTP | LRA=$($vst.input_lra) LU"

# 3. Helper: generate crisp 1920x1080 PNG slides using System.Drawing with exact branding.json palette
Add-Type -AssemblyName System.Drawing

$cPrimary   = [System.Drawing.ColorTranslator]::FromHtml('#459fa9')
$cSecondary = [System.Drawing.ColorTranslator]::FromHtml('#22323d')
$cAccent    = [System.Drawing.ColorTranslator]::FromHtml('#fc943b')
$cAccentAlt = [System.Drawing.ColorTranslator]::FromHtml('#26ddc7')
$cBg        = [System.Drawing.ColorTranslator]::FromHtml('#ecf0f2')
$cWhite     = [System.Drawing.ColorTranslator]::FromHtml('#ffffff')
$cText      = [System.Drawing.ColorTranslator]::FromHtml('#373737')

$logoSmall = [System.Drawing.Image]::FromFile((Join-Path $assets 'logo_exe.png'))
$logoFull  = [System.Drawing.Image]::FromFile((Join-Path $assets 'logo_exe_completo.png'))

function New-CardFrame {
  param(
    [string]$OutPath,
    [string]$Mode,          # 'intro' | 'outro' | 'slide'
    [string]$Title,
    [string]$Subtitle,
    [string]$SectionLabel,
    [string]$ImagePath,
    [double]$ProgressRatio
  )
  $bmp = New-Object System.Drawing.Bitmap(1920, 1080)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

  $sfCenter = New-Object System.Drawing.StringFormat
  $sfCenter.Alignment = [System.Drawing.StringAlignment]::Center
  $sfCenter.LineAlignment = [System.Drawing.StringAlignment]::Center

  if ($Mode -eq 'intro' -or $Mode -eq 'outro') {
    $g.Clear($cSecondary)
    # Top and bottom accent stripes
    $bPri = New-Object System.Drawing.SolidBrush($cPrimary)
    $bAcc = New-Object System.Drawing.SolidBrush($cAccent)
    $bAlt = New-Object System.Drawing.SolidBrush($cAccentAlt)
    $g.FillRectangle($bPri, 0, 0, 1920, 12)
    $g.FillRectangle($bAcc, 0, 1068, 1920, 12)

    # White rounded-ish card behind official logo for crisp contrast
    $bW = New-Object System.Drawing.SolidBrush($cWhite)
    $g.FillRectangle($bW, 740, 160, 440, 398)
    $g.FillRectangle($bAlt, 740, 558, 440, 6)
    $g.DrawImage($logoFull, 770, 180, 380, 344)

    $fTitle = New-Object System.Drawing.Font('Segoe UI', 44, [System.Drawing.FontStyle]::Bold)
    $fSub   = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Regular)
    $fSmall = New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Regular)
    $bLight = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#d7e6ea'))

    $g.DrawString($Title, $fTitle, $bW, [System.Drawing.RectangleF]::new(120, 610, 1680, 120), $sfCenter)
    $g.DrawString($Subtitle, $fSub, $bLight, [System.Drawing.RectangleF]::new(120, 730, 1680, 60), $sfCenter)

    if ($Mode -eq 'outro') {
      $g.DrawString('Material educativo no oficial basado en eXeLearning · Licencia CC-BY-SA-4.0', $fSmall, $bAlt, [System.Drawing.RectangleF]::new(120, 840, 1680, 40), $sfCenter)
    } else {
      $g.DrawString('eXeLearning 4.0.6 · Audio original sin modificar · Sin música de fondo', $fSmall, $bAlt, [System.Drawing.RectangleF]::new(120, 840, 1680, 40), $sfCenter)
    }

    $bPri.Dispose(); $bAcc.Dispose(); $bAlt.Dispose(); $bW.Dispose(); $bLight.Dispose()
    $fTitle.Dispose(); $fSub.Dispose(); $fSmall.Dispose()
  }
  else {
    # Slide with REAL eXeLearning 4.0.6 screenshot
    $g.Clear($cBg)
    $bSec = New-Object System.Drawing.SolidBrush($cSecondary)
    $bPri = New-Object System.Drawing.SolidBrush($cPrimary)
    $bAcc = New-Object System.Drawing.SolidBrush($cAccent)
    $bW   = New-Object System.Drawing.SolidBrush($cWhite)
    $bTxt = New-Object System.Drawing.SolidBrush($cText)

    # Top header bar (official branding)
    $g.FillRectangle($bSec, 0, 0, 1920, 78)
    $g.FillRectangle($bPri, 0, 78, 1920, 4)
    $g.FillRectangle($bW, 24, 12, 236, 54)
    $g.DrawImage($logoSmall, 27, 11, 230, 55)

    $fHead = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold)
    $g.DrawString($SectionLabel, $fHead, $bW, 286, 20)

    $fVer = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Regular)
    $sfRight = New-Object System.Drawing.StringFormat
    $sfRight.Alignment = [System.Drawing.StringAlignment]::Far
    $g.DrawString('eXeLearning 4.0.6 · Captura real del manual oficial', $fVer, [System.Drawing.Brushes]::LightGray, [System.Drawing.RectangleF]::new(1100, 26, 790, 32), $sfRight)

    # Image frame area (y: 106 to 916, max box: 1800 x 810)
    if (Test-Path $ImagePath) {
      $srcImg = [System.Drawing.Image]::FromFile($ImagePath)
      $maxW = 1760.0; $maxH = 770.0
      $scale = [math]::Min($maxW / $srcImg.Width, $maxH / $srcImg.Height)
      # Avoid excessive upscaling of tiny images (> 2.2x)
      if ($scale -gt 2.2) { $scale = 2.2 }
      $drawW = [int]($srcImg.Width * $scale)
      $drawH = [int]($srcImg.Height * $scale)
      $drawX = [int]((1920 - $drawW) / 2)
      $drawY = [int](104 + (790 - $drawH) / 2)

      # Subtle border + white matte card
      $bMat = New-Object System.Drawing.SolidBrush($cWhite)
      $penB = New-Object System.Drawing.Pen($cPrimary, 3)
      $g.FillRectangle($bMat, $drawX - 10, $drawY - 10, $drawW + 20, $drawH + 20)
      $g.DrawRectangle($penB, $drawX - 10, $drawY - 10, $drawW + 20, $drawH + 20)
      $g.DrawImage($srcImg, $drawX, $drawY, $drawW, $drawH)
      $srcImg.Dispose(); $bMat.Dispose(); $penB.Dispose()
    }

    # Lower third ribbon (clean, accessible, high contrast)
    $g.FillRectangle($bSec, 48, 926, 1180, 108)
    $g.FillRectangle($bAcc, 48, 926, 10, 108)

    $fLt1 = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold)
    $fLt2 = New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Regular)
    $bSub = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#d7e6ea'))
    $g.DrawString($Title, $fLt1, $bW, 78, 940)
    $g.DrawString($Subtitle, $fLt2, $bSub, 80, 988)

    # Bottom progress bar (official primary color)
    $bBarBg = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#c8d4d9'))
    $g.FillRectangle($bBarBg, 0, 1068, 1920, 12)
    $pw = [int]([math]::Max(1, [math]::Min(1920, [math]::Round(1920 * $ProgressRatio))))
    $g.FillRectangle($bPri, 0, 1068, $pw, 12)

    $bSec.Dispose(); $bPri.Dispose(); $bAcc.Dispose(); $bW.Dispose(); $bTxt.Dispose()
    $bSub.Dispose(); $bBarBg.Dispose(); $fHead.Dispose(); $fVer.Dispose(); $fLt1.Dispose(); $fLt2.Dispose(); $sfRight.Dispose()
  }

  $sfCenter.Dispose()
  $g.Dispose()
  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# 4. Exact timeline segments synced to Pista 1 (total = $totalDur)
$lastSegDur = [math]::Round($totalDur - 144.0 - $outroDur, 3)
$segments = @(
  @{ id='00_entradilla'; mode='intro'; dur=4.0;  img=''; sec='Entradilla'; title='eXeLearning · Un mismo iDevice, muchas etapas'; sub='Cómo adaptar iDevices a cualquier etapa, área y nivel' },
  @{ id='01_interfaz';   mode='slide'; dur=14.0; img='interfaz.png'; sec='Un iDevice es un molde'; title='Entorno real de eXeLearning 4.0.6'; sub='Panel de iDevices, árbol de contenidos y área de edición' },
  @{ id='02_rosco_1';    mode='slide'; dur=10.0; img='manual406-rosco-inicial.jpg'; sec='Un mismo iDevice, muchas etapas'; title='Rosco'; sub='Infantil (animales), primaria (vocabulario), secundaria y FP' },
  @{ id='03_rosco_2';    mode='slide'; dur=12.0; img='manual406-rosco-opciones.jpg'; sec='Un mismo iDevice, muchas etapas'; title='Rosco · Opciones reales'; sub='Ajusta palabras, definiciones, imágenes y tiempo límite' },
  @{ id='04_puzzle';     mode='slide'; dur=7.0;  img='manual406-puzzle-inicial.jpg'; sec='Un mismo iDevice, muchas etapas'; title='Puzzle'; sub='Mapa en primaria, obra de arte en secundaria o esquema técnico' },
  @{ id='05_relaciona';  mode='slide'; dur=7.0;  img='manual406-relaciona-inicial.jpg'; sec='Un mismo iDevice, muchas etapas'; title='Relaciona'; sub='Une animales y sonidos, países y capitales o fórmulas' },
  @{ id='06_crucigrama'; mode='slide'; dur=8.0;  img='manual406-crucigrama-inicial.jpg'; sec='Un mismo iDevice, muchas áreas'; title='Crucigrama'; sub='Útil en Lengua, Matemáticas, Música, Ed. Física o Inglés' },
  @{ id='07_cuestion';   mode='slide'; dur=6.0;  img='manual406-adaptativo-inicial.jpg'; sec='Un mismo iDevice, muchas áreas'; title='Cuestionario adaptativo'; sub='Evalúa recetas, técnicas deportivas o partituras musicales' },
  @{ id='08_texto';      mode='slide'; dur=6.0;  img='idevice-texto-complejo.png'; sec='Un mismo iDevice, muchas áreas'; title='Texto con imagen'; sub='Cuentos, instrucciones, fichas de laboratorio o biografías' },
  @{ id='09_niveles';    mode='slide'; dur=22.0; img='manual406-crucigrama-opciones.jpg'; sec='Un mismo aula, varios niveles'; title='Adaptación por niveles'; sub='Más ayudas para apoyo o más reto con la misma estética' },
  @{ id='10_combinar';   mode='slide'; dur=8.0;  img='interfaz.png'; sec='Un mismo aula, varios niveles'; title='Combina iDevices en un recurso'; sub='Explicación, práctica, juego y evaluación integrados' },
  @{ id='11_compartir';  mode='slide'; dur=14.0; img='gestor-proyectos.png'; sec='Hazlo tuyo y compártelo'; title='Gestor de proyectos (.elpx)'; sub='Guarda, abre y comparte recursos entre docentes' },
  @{ id='12_editar';     mode='slide'; dur=11.0; img='propiedades-proyecto-1.png'; sec='Hazlo tuyo y compártelo'; title='Propiedades del proyecto'; sub='Personaliza textos, imágenes y metadatos en minutos' },
  @{ id='13_facil';      mode='slide'; dur=15.0; img='manual406-puzzle-opciones.jpg'; sec='Fácil de usar'; title='Configuración visual sin programar'; sub='Elige el iDevice, rellena opciones, prueba y listo' },
  @{ id='14_final';      mode='slide'; dur=$lastSegDur; img='interfaz.png'; sec='A crear'; title='El material lo haces tú'; sub='Elige un iDevice, ponle tu toque y compártelo' },
  @{ id='15_cierre';     mode='outro'; dur=4.0;  img=''; sec='Cierre'; title='https://exelearning.net'; sub='Manual oficial: https://exelearning.net/ayuda/' }
)

$concatList = @()
$timelineJson = @()
$cursor = 0.0

foreach ($seg in $segments) {
  $pngPath = Join-Path $segDir "$($seg.id).png"
  $mp4Path = Join-Path $segDir "$($seg.id).mp4"
  $imgFull = if ($seg.img) { Join-Path $resDir $seg.img } else { '' }
  $progress = ($cursor + $seg.dur) / $totalDur

  New-CardFrame -OutPath $pngPath -Mode $seg.mode -Title $seg.title -Subtitle $seg.sub -SectionLabel $seg.sec -ImagePath $imgFull -ProgressRatio $progress

  # Smooth 0.3s fade in/out for crisp transitions
  $fadeOutStart = [math]::Round($seg.dur - 0.3, 3)
  $vf = "fade=t=in:st=0:d=0.3,fade=t=out:st=${fadeOutStart}:d=0.3,format=yuv420p"

  & $ff -y -hide_banner -loglevel error -loop 1 -i $pngPath -t $seg.dur -r 30 `
    -vf $vf -c:v libx264 -profile:v high -level 4.1 -crf 22 -preset medium -pix_fmt yuv420p $mp4Path

  $concatList += "file '$($mp4Path -replace '\\','/')'"
  $timelineJson += [ordered]@{
    id = $seg.id
    t_inicio = [math]::Round($cursor, 2)
    t_fin = [math]::Round($cursor + $seg.dur, 2)
    duracion = [math]::Round($seg.dur, 2)
    seccion = $seg.sec
    titulo = $seg.title
    recurso_real = if ($seg.img) { "Manual de eXeLearning (1).elpx :: content/resources/$($seg.img)" } else { "Tarjeta oficial con branding.json" }
  }
  $cursor += $seg.dur
}

$logoSmall.Dispose()
$logoFull.Dispose()

# 5. Concatenate segments + mux normalized original Pista 1 audio (+faststart)
$listFile = Join-Path $segDir 'concat.txt'
Set-Content -Path $listFile -Value ($concatList -join "`n") -Encoding ASCII

$videoSilent = Join-Path $base 'tmp\01_video_silent.mp4'
& $ff -y -hide_banner -loglevel error -f concat -safe 0 -i $listFile -c copy $videoSilent

$finalMp4 = Join-Path $vidDir '01_prueba_inicial.mp4'
& $ff -y -hide_banner -loglevel error -i $videoSilent -i $wavNorm `
  -c:v libx264 -profile:v high -level 4.1 -crf 23 -preset medium -pix_fmt yuv420p `
  -c:a aac -b:a 192k -ar 48000 -ac 2 `
  -movflags +faststart -shortest $finalMp4

# 6. Extract thumbnail from real frame (t=22s, Rosco section)
$thumbJpg = Join-Path $vidDir '01_prueba_inicial.jpg'
& $ff -y -hide_banner -loglevel error -ss 22 -i $finalMp4 -frames:v 1 -q:v 2 $thumbJpg

# 7. Export final timeline JSON with real measured stats
$finalSize = (Get-Item $finalMp4).Length
$finalDur  = [double](& $fp -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $finalMp4)
$meta = [ordered]@{
  id = '01_prueba_inicial'
  titulo = 'Un mismo iDevice, muchas etapas'
  archivo_video = 'videos/01_prueba_inicial.mp4'
  miniatura = 'videos/01_prueba_inicial.jpg'
  subtitulos_srt = 'videos/01_prueba_inicial.srt'
  subtitulos_vtt = 'videos/01_prueba_inicial.vtt'
  voz_aislada_flac = 'videos/01_prueba_inicial_voz.flac'
  pista_1_origen = 'ElevenLabs_2026-12-29T17_47_55_Mikel - Adulto (idioma español)_pvc_s50_sim75_v4.mp3'
  pista_2_musica = 'ninguna (sin música de fondo)'
  version_exelearning = '4.0.6 (INTEF)'
  resolucion = '1920x1080'
  fps = 30
  duracion_total_s = [math]::Round($finalDur, 2)
  duracion_narracion_s = [math]::Round($origDur, 2)
  tamano_bytes = $finalSize
  tamano_mb = [math]::Round($finalSize / 1MB, 2)
  audio_mediciones = [ordered]@{
    lufs_original = [double]$st.input_i
    pico_original_dbtp = [double]$st.input_tp
    lufs_final = [double]$vst.input_i
    pico_final_dbtp = [double]$vst.input_tp
    lra_final_lu = [double]$vst.input_lra
    objetivo_lufs = -16.0
    objetivo_pico_dbtp = -1.0
    alteracion_velocidad_tono = 'ninguna (solo ganancia lineal uniforme)'
  }
  segmentos = $timelineJson
}
$meta | ConvertTo-Json -Depth 5 | Set-Content -Path (Join-Path $vidDir '01_prueba_inicial.json') -Encoding UTF8

Write-Host "=== DONE ==="
Write-Host "MP4: $finalMp4 ($([math]::Round($finalSize/1MB,2)) MB | $([math]::Round($finalDur,2)) s)"
Write-Host "THUMB: $thumbJpg ($((Get-Item $thumbJpg).Length) B)"
Write-Host "FLAC: $flacOut ($([math]::Round((Get-Item $flacOut).Length/1MB,2)) MB)"
