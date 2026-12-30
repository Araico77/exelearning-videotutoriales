# Informe de producción y control de calidad

## 1. Confirmación de pistas de audio
- **Pista 1 (narración, obligatoria y base de toda la edición):** `01_prueba_inicial.mp3` (copia intacta de `C:\Users\raraicoa\Downloads\ElevenLabs_2026-12-29T17_47_55_Mikel - Adulto (idioma español)_pvc_s50_sim75_v4.mp3`).
  - Duración original: `160.29 s` (`02:40.29`), mono, 44100 Hz, 128 kbps.
  - Original sin modificar: se trabajó exclusivamente sobre una copia en `entrada/narracion/`.
- **Pista 2 (música de fondo):** **ninguna** (no se aportó archivo de música; se continuó sin música según las reglas).
- **Licencia de música:** no aplica en esta entrega.

## 2. Entorno e identidad visual
- **Aplicación verificada:** eXeLearning **4.0.6** (INTEF) en `C:\Program Files\exelearning\eXeLearning.exe`.
- **Fuente documental real:** `Manual de eXeLearning (1).elpx` (1.532 archivos; capturas reales de la versión 4.0.6).
- **Identidad visual oficial** (`assets/branding.json`, extraída de `https://exelearning.net/`):
  - Principal: `#459fa9` (`--ast-global-color-7`)
  - Secundario: `#22323d` (`--ast-global-color-3`)
  - Acento: `#fc943b` (`--ast-global-color-0`)
  - Acento alt.: `#26ddc7` (`--ast-global-color-1`)
  - Fondo: `#ecf0f2` (`--ast-global-color-4`) / claro `#ffffff` (`--ast-global-color-5`)
  - Texto: `#373737` (`--ast-global-color-6`)
- **Logotipos oficiales:** `assets/logo_exe.png` y `assets/logo_exe_completo.png`.

## 3. Mediciones de audio (Vídeo 01)
- **Original (Pista 1 con silencios de 4 s al inicio y 4 s al final):** `-24.27 LUFS`, pico real `-2.59 dBTP`.
- **Ajuste aplicado:** normalización EBU R128 en dos pasadas (`loudnorm`, `linear=true`) para ajuste de ganancia uniforme sin alterar timbre, velocidad ni tono; conversión estéreo 48 kHz; sin cortes ni efectos.
- **WAV normalizado / FLAC aislado (`01_prueba_inicial_voz.flac`):** `-16.01 LUFS`, pico real `-0.99 dBTP`, LRA `4.00 LU`.
- **MP4 final (`01_prueba_inicial.mp4`, AAC 192 kbps):** `-16.02 LUFS`, pico real `-0.93 dBTP`, LRA `4.00 LU`. *(El pico AAC sube +0.06 dBTP por la compresión lossy; totalmente dentro de margen sin clipping).*
- **Diferencia voz-música:** no aplica (sin música).
- **Comprobación de voz original:** misma grabación, misma persona, mismas palabras y mismo orden que la Pista 1 original; exportada como `videos/01_prueba_inicial_voz.flac` (13,14 MB, excluida del repo público por `PUBLICAR_AUDIOS = no`).

## 4. Detalles técnicos del MP4 generado
- Archivo: `videos/01_prueba_inicial.mp4`
- Tamaño: **5,91 MB** (`6.193.377` bytes, muy por debajo del límite de 95 MB)
- Duración total: **168,27 s** (`02:48.27` = 4 s entradilla + 160,29 s narración + 4 s cierre)
- Vídeo: `h264` High, `1920x1080`, `30 fps`, `yuv420p`, `+faststart`
- Audio: `aac` LC, `48000 Hz`, estéreo, `182.651 bps`
- Subtítulos: `01_prueba_inicial.vtt` y `01_prueba_inicial.srt` (0 errores de marca de tiempo, 0 líneas mayores de 42 caracteres).

## 5. Lista de comprobación de calidad (Vídeo 01)
- [x] La voz del vídeo es la de la Pista 1 original, sin modificar (misma persona, mismas palabras, mismo orden, sin cambio de tono ni velocidad).
- [x] Toda la edición se ha hecho a partir de la Pista 1.
- [x] Sin música de fondo (no aplica ducking ni diferencia voz-música).
- [x] Mezcla final a `-16.02 LUFS` (objetivo `-16 LUFS`), pico real `-0.93 dBTP`, sin clics ni saturación.
- [x] Todo lo que se ve procede de capturas 100 % reales de eXeLearning 4.0.6 (`Manual de eXeLearning (1).elpx`). Ninguna interfaz inventada.
- [x] Los nombres de iDevices coinciden con la interfaz y el manual real (`Rosco`, `Puzzle`, `Relaciona`, `Crucigrama`, `Cuestionario adaptativo`, `Texto`).
- [x] Los colores y logotipos corresponden a `assets/branding.json`.
- [x] No hay datos personales, rutas privadas, correos, marcadores, pestañas ni notificaciones.
- [x] Textos y subtítulos en castellano, sin erratas, máx. 2 líneas × 42 caracteres.
- [x] Contraste AA/AAA en rótulos y web.
- [x] El archivo pesa menos de 95 MB (5,91 MB).

## 6. Incidencia pendiente para Fase 3 (despliegue en GitHub)
- La instalación automática de **GitHub CLI (`gh`)** vía `winget` se canceló con código `1602` (requiere autorización UAC interactiva o instalación manual).
- Para publicar el repositorio público `exelearning-videotutoriales` y activar GitHub Pages:
  1. Instala `gh` manualmente (o con `winget install GitHub.cli` aceptando el aviso de Windows) y ejecuta `gh auth login`.
  2. Confirma la cuenta/organización de GitHub de destino y la lista de archivos a subir.
