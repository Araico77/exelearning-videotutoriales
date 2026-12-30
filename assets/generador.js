/* Generador de vídeo educativo desde audio (Web Audio API + Canvas + MediaRecorder) */
(function () {
  'use strict';

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  function ensureCtx() {
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  // Catálogo real de capturas oficiales de eXeLearning 4.0.6 (extraídas del manual oficial)
  const SCENES = [
    { id: 'interfaz', label: 'Interfaz general (eXeLearning 4.0.6)', src: 'assets/manual/interfaz.png', keywords: ['exelearning', 'interfaz', 'idevice', 'idevices', 'herramienta', 'molde', 'panel', 'combinar'] },
    { id: 'rosco', label: 'Rosco · Vista inicial', src: 'assets/manual/manual406-rosco-inicial.jpg', keywords: ['rosco', 'pasapalabra', 'letras', 'infantil', 'animales', 'vocabulario'] },
    { id: 'rosco_opt', label: 'Rosco · Opciones', src: 'assets/manual/manual406-rosco-opciones.jpg', keywords: ['definiciones', 'tiempo', 'bachillerato', 'terminología', 'palabras'] },
    { id: 'puzzle', label: 'Puzzle · Vista inicial', src: 'assets/manual/manual406-puzzle-inicial.jpg', keywords: ['puzzle', 'puzle', 'mapa', 'obra de arte', 'circuito', 'célula'] },
    { id: 'puzzle_opt', label: 'Puzzle · Opciones', src: 'assets/manual/manual406-puzzle-opciones.jpg', keywords: ['fácil', 'programar', 'rellenas', 'pruebas', 'listo', 'minuto'] },
    { id: 'relaciona', label: 'Relaciona · Vista inicial', src: 'assets/manual/manual406-relaciona-inicial.jpg', keywords: ['relaciona', 'relacionar', 'unir', 'sonidos', 'capitales', 'fórmulas'] },
    { id: 'crucigrama', label: 'Crucigrama · Vista inicial', src: 'assets/manual/manual406-crucigrama-inicial.jpg', keywords: ['crucigrama', 'lengua', 'matemáticas', 'música', 'educación física', 'inglés'] },
    { id: 'crucigrama_opt', label: 'Crucigrama · Opciones por niveles', src: 'assets/manual/manual406-crucigrama-opciones.jpg', keywords: ['niveles', 'aula', 'alumnado', 'apoyo', 'reto', 'ayudas', 'pistas', 'ritmo'] },
    { id: 'cuestionario', label: 'Cuestionario adaptativo', src: 'assets/manual/manual406-adaptativo-inicial.jpg', keywords: ['cuestionario', 'evaluar', 'receta', 'partitura', 'deportiva', 'preguntas'] },
    { id: 'texto', label: 'Texto con imagen', src: 'assets/manual/idevice-texto-complejo.png', keywords: ['texto', 'imagen', 'cuento', 'instrucciones', 'ficha', 'biografía'] },
    { id: 'proyectos', label: 'Gestor de proyectos (.elpx)', src: 'assets/manual/gestor-proyectos.png', keywords: ['guardar', 'compartir', 'compártelo', 'proyecto', 'biblioteca', 'compañeras', 'compañeros'] },
    { id: 'propiedades', label: 'Propiedades del proyecto', src: 'assets/manual/propiedades-proyecto-1.png', keywords: ['propiedades', 'adaptarán', 'docente', 'actualizado', 'cambia'] },
    { id: 'menu', label: 'Menú superior', src: 'assets/manual/menu.png', keywords: ['menú', 'archivo', 'exportar', 'vista previa'] }
  ];

  // Coordenadas normalizadas (0..1) sobre la imagen real para el foco del ratón y el recuadro de resaltado
  const FOCUS_PRESETS = {
    centro: { label: 'Centro', x: 0.50, y: 0.50, w: 0.44, h: 0.36 },
    panel_izq: { label: 'Panel izq.', x: 0.16, y: 0.52, w: 0.24, h: 0.56 },
    superior: { label: 'Barra superior', x: 0.46, y: 0.24, w: 0.56, h: 0.16 },
    opciones: { label: 'Opciones', x: 0.50, y: 0.56, w: 0.62, h: 0.30 },
    derecha: { label: 'Panel der.', x: 0.78, y: 0.48, w: 0.28, h: 0.42 }
  };

  const imgCache = {};
  function preloadImage(src) {
    if (imgCache[src]) return imgCache[src];
    const img = new Image();
    img.src = src;
    imgCache[src] = img;
    return img;
  }
  const logoSmall = preloadImage('assets/logo_exe.png');
  const logoFull = preloadImage('assets/logo_exe_completo.png');
  SCENES.forEach((s) => preloadImage(s.src));

  // Estado
  const state = {
    p1Buffer: null,
    p1Name: '',
    p2Buffer: null,
    p2Name: '',
    segments: [],
    playing: false,
    recording: false,
    rafId: null,
    startTimeCtx: 0,
    activeSources: [],
    recorder: null,
    recordedChunks: [],
    totalDur: 0
  };

  // DOM
  const canvas = document.getElementById('stage-canvas');
  const ctx2d = canvas.getContext('2d');
  const elInputP1 = document.getElementById('g-input-p1');
  const elInputP2 = document.getElementById('g-input-p2');
  const elP1Name = document.getElementById('g-p1-name');
  const elP2Name = document.getElementById('g-p2-name');
  const elTranscript = document.getElementById('g-transcript');
  const elTitle = document.getElementById('g-title');
  const elSub = document.getElementById('g-sub');
  const elMusicDb = document.getElementById('g-music-db');
  const elChkMaq = document.getElementById('g-chk-maquetado');
  const elProgress = document.getElementById('g-progress');
  const elStatus = document.getElementById('g-status');
  const elTbody = document.getElementById('g-tbody');

  const btnAnalyze = document.getElementById('g-btn-analyze');
  const btnPreview = document.getElementById('g-btn-preview');
  const btnStop = document.getElementById('g-btn-stop');
  const btnExport = document.getElementById('g-btn-export');
  const btnAddRow = document.getElementById('g-btn-add-row');
  const btnJson = document.getElementById('g-btn-json');
  const btnVtt = document.getElementById('g-btn-vtt');

  function setStatus(msg) { elStatus.textContent = msg; }
  function fmtSec(s) {
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return `${String(m).padStart(2, '0')}:${r.toFixed(2).padStart(5, '0')}`;
  }
  function fmtVttTime(s) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${r.toFixed(3).padStart(6, '0')}`;
  }
  function dbToGain(db) { return Math.pow(10, db / 20); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // Carga de audio
  async function decodeFile(file, track) {
    try {
      setStatus(`Decodificando "${file.name}"...`);
      const ac = ensureCtx();
      const ab = await file.arrayBuffer();
      const buf = await ac.decodeAudioData(ab);
      if (track === 1) {
        state.p1Buffer = buf;
        state.p1Name = file.name;
        elP1Name.textContent = `Cargada: ${file.name} (${fmtSec(buf.duration)})`;
        btnAnalyze.disabled = false;
        setStatus(`Pista 1 cargada (${fmtSec(buf.duration)}). Pulsa «1. Analizar audio y crear guion».`);
      } else {
        state.p2Buffer = buf;
        state.p2Name = file.name;
        elP2Name.textContent = `Cargada: ${file.name} (${fmtSec(buf.duration)})`;
        setStatus(`Pista 2 (música) cargada (${fmtSec(buf.duration)}). Se adaptará a la Pista 1 con ducking.`);
      }
    } catch (err) {
      setStatus(`Error al decodificar "${file.name}": ${err.message}`);
    }
  }

  document.getElementById('g-btn-p1').addEventListener('click', () => elInputP1.click());
  document.getElementById('g-btn-p2').addEventListener('click', () => elInputP2.click());
  elInputP1.addEventListener('change', (e) => { if (e.target.files[0]) decodeFile(e.target.files[0], 1); e.target.value = ''; });
  elInputP2.addEventListener('change', (e) => { if (e.target.files[0]) decodeFile(e.target.files[0], 2); e.target.value = ''; });

  function bindDrop(id, track) {
    const el = document.getElementById(id);
    ['dragenter', 'dragover'].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.add('is-dragover'); }));
    ['dragleave', 'drop'].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.remove('is-dragover'); }));
    el.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) decodeFile(e.dataTransfer.files[0], track); });
  }
  bindDrop('g-drop-p1', 1);
  bindDrop('g-drop-p2', 2);

  // Detección de tramos de voz/silencio en Pista 1 + coincidencia con guion
  function detectSpeechBlocks(buffer) {
    const data = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const winSec = 0.2;
    const winLen = Math.floor(sr * winSec);
    const nWin = Math.floor(data.length / winLen);
    const rms = [];
    for (let i = 0; i < nWin; i++) {
      let sum = 0;
      const off = i * winLen;
      for (let j = 0; j < winLen; j += 4) {
        const v = data[off + j];
        sum += v * v;
      }
      rms.push(Math.sqrt(sum / (winLen / 4)));
    }
    const maxRms = Math.max(0.01, ...rms);
    const thresh = maxRms * 0.08;
    const silences = [];
    let silStart = -1;
    for (let i = 0; i < rms.length; i++) {
      if (rms[i] < thresh) {
        if (silStart === -1) silStart = i * winSec;
      } else if (silStart !== -1) {
        const d = i * winSec - silStart;
        if (d >= 0.45 && silStart > 2.0 && i * winSec < buffer.duration - 2.0) {
          silences.push(Number((silStart + d / 2).toFixed(2)));
        }
        silStart = -1;
      }
    }
    return silences;
  }

  function matchScene(text, fallbackIdx) {
    const t = (text || '').toLowerCase();
    for (const sc of SCENES) {
      if (sc.keywords.some((kw) => t.includes(kw))) return sc.id;
    }
    return SCENES[fallbackIdx % SCENES.length].id;
  }

  function analyzeAudioAndBuildTimeline() {
    if (!state.p1Buffer) return;
    const dur = state.p1Buffer.duration;
    const rawText = elTranscript.value.trim();

    let lines = [];
    if (rawText) {
      lines = rawText
        .split(/\r?\n|(?<=[.!?])\s+/)
        .map((l) => l.replace(/^\[\d+:\d+\]\s*/, '').replace(/^\d+\s*$/, '').trim())
        .filter((l) => l.length > 3 && !l.includes('-->'));
    }

    const silences = detectSpeechBlocks(state.p1Buffer);
    const segments = [];

    if (lines.length >= 2) {
      const totalChars = lines.reduce((acc, l) => acc + l.length, 0);
      let cur = 0;
      lines.forEach((line, idx) => {
        const weight = line.length / totalChars;
        const segDur = Math.max(2.5, dur * weight);
        const end = idx === lines.length - 1 ? dur : Math.min(dur, cur + segDur);
        const sceneId = matchScene(line, idx);
        const focusKey = sceneId.includes('opt') ? 'opciones' : (sceneId === 'interfaz' ? 'panel_izq' : 'superior');
        segments.push({
          tStart: Number(cur.toFixed(2)),
          tEnd: Number(end.toFixed(2)),
          sceneId,
          text: line.slice(0, 120),
          focus: focusKey,
          zoom: sceneId.includes('opt') ? 1.25 : 1.0
        });
        cur = end;
      });
    } else {
      // Sin texto: divide usando los silencios reales detectados
      const cuts = [0, ...silences.slice(0, 11), dur];
      for (let i = 0; i < cuts.length - 1; i++) {
        if (cuts[i + 1] - cuts[i] < 1.5) continue;
        const sc = SCENES[i % SCENES.length];
        segments.push({
          tStart: Number(cuts[i].toFixed(2)),
          tEnd: Number(cuts[i + 1].toFixed(2)),
          sceneId: sc.id,
          text: sc.label,
          focus: i % 2 === 0 ? 'superior' : 'opciones',
          zoom: i % 3 === 1 ? 1.2 : 1.0
        });
      }
    }

    state.segments = segments;
    renderTable();
    drawFrameAt(0);
    btnPreview.disabled = false;
    btnExport.disabled = false;
    btnAddRow.disabled = false;
    btnJson.disabled = false;
    btnVtt.disabled = false;
    setStatus(`Análisis completado: ${segments.length} escenas creadas a partir de ${fmtSec(dur)} de narración (con ${silences.length} pausas detectadas).`);
  }

  function renderTable() {
    elTbody.innerHTML = '';
    state.segments.forEach((seg, idx) => {
      const tr = document.createElement('tr');
      const sceneOpts = SCENES.map((s) => `<option value="${s.id}" ${s.id === seg.sceneId ? 'selected' : ''}>${s.label}</option>`).join('');
      const focusOpts = Object.entries(FOCUS_PRESETS).map(([k, v]) => `<option value="${k}" ${k === seg.focus ? 'selected' : ''}>${v.label}</option>`).join('');
      tr.innerHTML = `
        <td><input type="number" step="0.1" value="${seg.tStart}" data-k="tStart" data-i="${idx}"></td>
        <td><input type="number" step="0.1" value="${seg.tEnd}" data-k="tEnd" data-i="${idx}"></td>
        <td><select data-k="sceneId" data-i="${idx}">${sceneOpts}</select></td>
        <td><input type="text" value="${seg.text.replace(/"/g, '&quot;')}" data-k="text" data-i="${idx}"></td>
        <td><select data-k="focus" data-i="${idx}">${focusOpts}</select></td>
        <td><input type="number" step="0.05" min="1" max="1.6" value="${seg.zoom}" data-k="zoom" data-i="${idx}"></td>
        <td><button type="button" class="btn btn-danger" style="padding:0.2rem 0.45rem;" data-del="${idx}">✕</button></td>
      `;
      elTbody.appendChild(tr);
    });

    elTbody.querySelectorAll('input, select').forEach((el) => {
      el.addEventListener('change', () => {
        const i = Number(el.dataset.i);
        const k = el.dataset.k;
        state.segments[i][k] = (k === 'tStart' || k === 'tEnd' || k === 'zoom') ? Number(el.value) : el.value;
        drawFrameAt(elChkMaq.checked ? 4 + state.segments[i].tStart + 0.5 : state.segments[i].tStart + 0.5);
      });
    });
    elTbody.querySelectorAll('button[data-del]').forEach((b) => {
      b.addEventListener('click', () => {
        state.segments.splice(Number(b.dataset.del), 1);
        renderTable();
      });
    });
  }

  btnAddRow.addEventListener('click', () => {
    const lastEnd = state.segments.length ? state.segments[state.segments.length - 1].tEnd : 0;
    state.segments.push({ tStart: lastEnd, tEnd: Number((lastEnd + 5).toFixed(2)), sceneId: 'interfaz', text: 'Nueva escena', focus: 'centro', zoom: 1.0 });
    renderTable();
  });

  // Renderizador visual 16:9 con capturas reales, cursor animado (150 %), halo, clic expansivo, resaltado y zoom
  function drawFrameAt(globalT) {
    const W = canvas.width;
    const H = canvas.height;
    const maq = elChkMaq.checked;
    const introDur = maq ? 4.0 : 0;
    const outroDur = maq ? 4.0 : 0;
    const narrDur = state.p1Buffer ? state.p1Buffer.duration : 10;
    const totalDur = introDur + narrDur + outroDur;
    state.totalDur = totalDur;

    // Entradilla / Cierre
    if (maq && (globalT < introDur || globalT >= introDur + narrDur)) {
      const isIntro = globalT < introDur;
      ctx2d.fillStyle = '#22323d';
      ctx2d.fillRect(0, 0, W, H);
      ctx2d.fillStyle = '#459fa9';
      ctx2d.fillRect(0, 0, W, 10);
      ctx2d.fillStyle = '#fc943b';
      ctx2d.fillRect(0, H - 10, W, 10);

      ctx2d.fillStyle = '#ffffff';
      ctx2d.fillRect(W / 2 - 140, 105, 280, 250);
      ctx2d.fillStyle = '#26ddc7';
      ctx2d.fillRect(W / 2 - 140, 355, 280, 5);
      if (logoFull.complete) ctx2d.drawImage(logoFull, W / 2 - 125, 118, 250, 224);

      ctx2d.textAlign = 'center';
      ctx2d.fillStyle = '#ffffff';
      ctx2d.font = 'bold 34px Segoe UI, sans-serif';
      ctx2d.fillText(isIntro ? elTitle.value : 'https://exelearning.net', W / 2, 430);
      ctx2d.fillStyle = '#d7e6ea';
      ctx2d.font = '20px Segoe UI, sans-serif';
      ctx2d.fillText(isIntro ? elSub.value : 'Manual oficial: https://exelearning.net/ayuda/', W / 2, 472);
      ctx2d.fillStyle = '#26ddc7';
      ctx2d.font = '14px Segoe UI, sans-serif';
      ctx2d.fillText('Material educativo no oficial basado en eXeLearning · CC-BY-SA-4.0', W / 2, 540);
      return;
    }

    const narrT = Math.max(0, globalT - introDur);
    let segIdx = state.segments.findIndex((s) => narrT >= s.tStart && narrT < s.tEnd);
    if (segIdx === -1) segIdx = Math.max(0, state.segments.length - 1);
    const seg = state.segments[segIdx];
    const prevSeg = state.segments[Math.max(0, segIdx - 1)] || seg;
    const sc = SCENES.find((s) => s.id === (seg ? seg.sceneId : 'interfaz')) || SCENES[0];
    const img = preloadImage(sc.src);

    // Fondo oficial claro
    ctx2d.fillStyle = '#ecf0f2';
    ctx2d.fillRect(0, 0, W, H);

    // Barra superior oficial
    ctx2d.fillStyle = '#22323d';
    ctx2d.fillRect(0, 0, W, 56);
    ctx2d.fillStyle = '#459fa9';
    ctx2d.fillRect(0, 56, W, 4);
    ctx2d.fillStyle = '#ffffff';
    ctx2d.fillRect(16, 9, 160, 38);
    if (logoSmall.complete) ctx2d.drawImage(logoSmall, 18, 9, 156, 37);
    ctx2d.textAlign = 'left';
    ctx2d.fillStyle = '#ffffff';
    ctx2d.font = 'bold 17px Segoe UI, sans-serif';
    ctx2d.fillText(sc.label, 194, 34);

    // Área de imagen real con zoom suave
    const localT = seg ? Math.max(0, narrT - seg.tStart) : 0;
    const segLen = seg ? Math.max(1, seg.tEnd - seg.tStart) : 5;
    const moveP = easeInOut(Math.min(1, localT / 0.85));
    const zoom = seg ? 1 + (seg.zoom - 1) * moveP : 1;

    const areaX = 48, areaY = 76, areaW = W - 96, areaH = H - 178;
    ctx2d.save();
    ctx2d.fillStyle = '#ffffff';
    ctx2d.strokeStyle = '#459fa9';
    ctx2d.lineWidth = 2;
    ctx2d.fillRect(areaX - 6, areaY - 6, areaW + 12, areaH + 12);
    ctx2d.strokeRect(areaX - 6, areaY - 6, areaW + 12, areaH + 12);

    ctx2d.beginPath();
    ctx2d.rect(areaX, areaY, areaW, areaH);
    ctx2d.clip();

    const fNow = FOCUS_PRESETS[seg ? seg.focus : 'centro'] || FOCUS_PRESETS.centro;
    const fPrev = FOCUS_PRESETS[prevSeg ? prevSeg.focus : 'centro'] || FOCUS_PRESETS.centro;

    if (img.complete && img.naturalWidth > 0) {
      const scale = Math.min(areaW / img.naturalWidth, areaH / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = areaX + (areaW - dw) / 2;
      const dy = areaY + (areaH - dh) / 2;

      const cx = dx + dw * fNow.x;
      const cy = dy + dh * fNow.y;
      ctx2d.translate(cx, cy);
      ctx2d.scale(zoom, zoom);
      ctx2d.translate(-cx, -cy);
      ctx2d.drawImage(img, dx, dy, dw, dh);

      // Recuadro de resaltado en el color de acento oficial (#fc943b)
      const rx = dx + dw * (fNow.x - fNow.w / 2);
      const ry = dy + dh * (fNow.y - fNow.h / 2);
      ctx2d.strokeStyle = '#fc943b';
      ctx2d.lineWidth = 3;
      ctx2d.strokeRect(rx, ry, dw * fNow.w, dh * fNow.h);

      // Cursor animado (tamaño grande + halo #fc943b + círculo expansivo de clic)
      const curX = dx + dw * (fPrev.x + (fNow.x - fPrev.x) * moveP);
      const curY = dy + dh * (fPrev.y + (fNow.y - fPrev.y) * moveP);

      // Onda de clic al llegar al elemento
      if (localT > 0.7 && localT < 1.55) {
        const rp = (localT - 0.7) / 0.85;
        ctx2d.beginPath();
        ctx2d.arc(curX, curY, 10 + rp * 34, 0, Math.PI * 2);
        ctx2d.strokeStyle = `rgba(252, 148, 59, ${1 - rp})`;
        ctx2d.lineWidth = 3;
        ctx2d.stroke();
      }

      // Halo suave
      ctx2d.beginPath();
      ctx2d.arc(curX, curY, 22, 0, Math.PI * 2);
      ctx2d.fillStyle = 'rgba(252, 148, 59, 0.28)';
      ctx2d.fill();

      // Puntero nítido (150 %)
      ctx2d.beginPath();
      ctx2d.moveTo(curX, curY);
      ctx2d.lineTo(curX, curY + 26);
      ctx2d.lineTo(curX + 7, curY + 20);
      ctx2d.lineTo(curX + 13, curY + 30);
      ctx2d.lineTo(curX + 17, curY + 27);
      ctx2d.lineTo(curX + 11, curY + 17);
      ctx2d.lineTo(curX + 19, curY + 17);
      ctx2d.closePath();
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fill();
      ctx2d.strokeStyle = '#22323d';
      ctx2d.lineWidth = 2;
      ctx2d.stroke();
    }
    ctx2d.restore();

    // Cinta inferior + subtítulo sincronizado
    if (seg && maq) {
      ctx2d.fillStyle = 'rgba(34, 50, 61, 0.92)';
      ctx2d.fillRect(140, H - 84, W - 280, 62);
      ctx2d.fillStyle = '#fc943b';
      ctx2d.fillRect(140, H - 84, 7, 62);
      ctx2d.textAlign = 'center';
      ctx2d.fillStyle = '#ffffff';
      ctx2d.font = 'bold 20px Segoe UI, sans-serif';
      const txt = seg.text.length > 76 ? `${seg.text.slice(0, 73)}...` : seg.text;
      ctx2d.fillText(txt, W / 2, H - 46);
    }

    // Barra de progreso inferior
    ctx2d.fillStyle = '#c8d4d9';
    ctx2d.fillRect(0, H - 10, W, 10);
    ctx2d.fillStyle = '#459fa9';
    ctx2d.fillRect(0, H - 10, W * Math.min(1, globalT / Math.max(1, totalDur)), 10);
  }

  function stopAll() {
    state.playing = false;
    state.activeSources.forEach((s) => { try { s.stop(); } catch (_) {} });
    state.activeSources = [];
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = null;
    if (state.recorder && state.recorder.state === 'recording') {
      state.recorder.stop();
    }
    btnStop.disabled = true;
    btnPreview.disabled = !state.segments.length;
    btnExport.disabled = !state.segments.length;
  }

  function startRun(doRecord) {
    if (!state.p1Buffer || !state.segments.length) return;
    stopAll();
    const ac = ensureCtx();
    const maq = elChkMaq.checked;
    const introDur = maq ? 4.0 : 0;
    const outroDur = maq ? 4.0 : 0;
    const totalDur = introDur + state.p1Buffer.duration + outroDur;
    state.totalDur = totalDur;
    state.playing = true;
    state.recording = doRecord;
    btnStop.disabled = false;
    btnPreview.disabled = true;
    btnExport.disabled = true;

    const mixDest = ac.createMediaStreamDestination();
    const now = ac.currentTime + 0.08;
    state.startTimeCtx = now;

    // Pista 1 (narración original)
    const p1Src = ac.createBufferSource();
    p1Src.buffer = state.p1Buffer;
    p1Src.connect(mixDest);
    if (!doRecord) p1Src.connect(ac.destination);
    p1Src.start(now + introDur);
    state.activeSources.push(p1Src);

    // Pista 2 (música adaptada en bucle con ducking)
    if (state.p2Buffer) {
      const mSrc = ac.createBufferSource();
      mSrc.buffer = state.p2Buffer;
      mSrc.loop = true;
      const mGain = ac.createGain();
      const baseDb = Math.min(-10, Number(elMusicDb.value) || -24);
      const hiGain = dbToGain(-12);
      const loGain = dbToGain(baseDb);
      mGain.gain.setValueAtTime(0.0001, now);
      mGain.gain.linearRampToValueAtTime(hiGain, now + Math.min(2.5, introDur + 1));
      if (introDur > 0) {
        mGain.gain.setValueAtTime(hiGain, now + Math.max(0, introDur - 0.5));
        mGain.gain.linearRampToValueAtTime(loGain, now + introDur);
      } else {
        mGain.gain.setValueAtTime(loGain, now);
      }
      mGain.gain.setValueAtTime(loGain, now + introDur + state.p1Buffer.duration);
      if (outroDur > 0) {
        mGain.gain.linearRampToValueAtTime(hiGain, now + introDur + state.p1Buffer.duration + 0.7);
      }
      mGain.gain.linearRampToValueAtTime(0.0001, now + totalDur);

      mSrc.connect(mGain);
      mGain.connect(mixDest);
      if (!doRecord) mGain.connect(ac.destination);
      mSrc.start(now);
      mSrc.stop(now + totalDur);
      state.activeSources.push(mSrc);
    }

    if (doRecord) {
      const canvasStream = canvas.captureStream(30);
      const combined = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...mixDest.stream.getAudioTracks()
      ]);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      state.recordedChunks = [];
      state.recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 2500000 });
      state.recorder.ondataavailable = (e) => { if (e.data.size > 0) state.recordedChunks.push(e.data); };
      state.recorder.onstop = () => {
        const blob = new Blob(state.recordedChunks, { type: mime });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'videotutorial_exelearning.webm';
        a.click();
        state.recording = false;
        setStatus(`Vídeo generado y descargado: videotutorial_exelearning.webm (${(blob.size / 1048576).toFixed(2)} MB).`);
      };
      state.recorder.start();
      setStatus(`Grabando vídeo en tiempo real (${fmtSec(totalDur)})... No cierres esta pestaña.`);
    } else {
      setStatus(`Previsualizando con cursor, resaltados y zoom (${fmtSec(totalDur)})...`);
    }

    function loop() {
      if (!state.playing) return;
      const elapsed = Math.max(0, ac.currentTime - state.startTimeCtx);
      drawFrameAt(elapsed);
      elProgress.style.width = `${Math.min(100, (elapsed / totalDur) * 100)}%`;
      if (elapsed >= totalDur) {
        stopAll();
        if (!doRecord) setStatus('Previsualización finalizada.');
        return;
      }
      state.rafId = requestAnimationFrame(loop);
    }
    loop();
  }

  btnAnalyze.addEventListener('click', analyzeAudioAndBuildTimeline);
  btnPreview.addEventListener('click', () => startRun(false));
  btnExport.addEventListener('click', () => startRun(true));
  btnStop.addEventListener('click', stopAll);

  // Cargar ejemplo real del vídeo 01
  document.getElementById('g-btn-demo').addEventListener('click', async () => {
    try {
      setStatus('Cargando audio y guion del vídeo 01...');
      const [mp4Res, vttRes] = await Promise.all([
        fetch('videos/01_prueba_inicial.mp4'),
        fetch('videos/01_prueba_inicial.vtt')
      ]);
      if (!mp4Res.ok) throw new Error(`HTTP ${mp4Res.status}`);
      const ab = await mp4Res.arrayBuffer();
      const ac = ensureCtx();
      state.p1Buffer = await ac.decodeAudioData(ab);
      state.p1Name = '01_prueba_inicial.mp4';
      elP1Name.textContent = `Cargada: ${state.p1Name} (${fmtSec(state.p1Buffer.duration)})`;
      if (vttRes.ok) elTranscript.value = await vttRes.text();
      btnAnalyze.disabled = false;
      analyzeAudioAndBuildTimeline();
    } catch (err) {
      setStatus(`No se pudo cargar el ejemplo: ${err.message}`);
    }
  });

  // Descargar JSON y VTT
  btnJson.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ titulo: elTitle.value, pista1: state.p1Name, pista2: state.p2Name, segmentos: state.segments }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'timeline_guion_tecnico.json';
    a.click();
  });
  btnVtt.addEventListener('click', () => {
    const off = elChkMaq.checked ? 4.0 : 0;
    let out = 'WEBVTT\n\n';
    state.segments.forEach((s, i) => {
      out += `${i + 1}\n${fmtVttTime(s.tStart + off)} --> ${fmtVttTime(s.tEnd + off)}\n${s.text}\n\n`;
    });
    const blob = new Blob([out], { type: 'text/vtt' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'subtitulos_generados.vtt';
    a.click();
  });

  drawFrameAt(0);
})();
