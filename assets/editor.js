/* Editor multipista de audio en el navegador (Web Audio API, sin dependencias externas) */
(function () {
  'use strict';

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;

  function ensureCtx() {
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function dbToGain(db) {
    return Math.pow(10, db / 20);
  }

  function fmtTime(sec) {
    const s = Math.max(0, sec || 0);
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return `${String(m).padStart(2, '0')}:${r.toFixed(2).padStart(5, '0')}`;
  }

  // Estado del proyecto
  const state = {
    tracks: {
      1: { id: 1, name: 'Pista 1 · Narración', color: '#459fa9', gainDb: 0, mute: false, solo: false, clips: [] },
      2: { id: 2, name: 'Pista 2 · Música', color: '#fc943b', gainDb: -18, mute: false, solo: false, clips: [] }
    },
    sources: {},      // sourceId -> { name, buffer, peaks }
    nextSourceId: 1,
    nextClipId: 1,
    selectedClipId: null,
    clipboard: null,
    playhead: 0,
    zoom: 14,         // px por segundo
    isPlaying: false,
    playStartCtx: 0,
    playStartPos: 0,
    activeNodes: [],
    rafId: null,
    history: [],
    redoStack: [],
    ducking: true,
    duckDb: -12
  };

  // DOM
  const elPlay = document.getElementById('btn-play');
  const elStop = document.getElementById('btn-stop');
  const elReadout = document.getElementById('time-readout');
  const elSplit = document.getElementById('btn-split');
  const elCopy = document.getElementById('btn-copy');
  const elPaste = document.getElementById('btn-paste');
  const elDelete = document.getElementById('btn-delete');
  const elUndo = document.getElementById('btn-undo');
  const elRedo = document.getElementById('btn-redo');
  const elZoom = document.getElementById('zoom-range');
  const elStatus = document.getElementById('status-msg');

  const elRefVideo = document.getElementById('ref-video');
  const elChkSync = document.getElementById('chk-sync-video');
  const elInputVideo = document.getElementById('input-video');

  const scrollEls = [
    document.getElementById('scroll-ruler'),
    document.getElementById('scroll-p1'),
    document.getElementById('scroll-p2')
  ];
  const canvasRuler = document.getElementById('canvas-ruler');
  const canvasP1 = document.getElementById('canvas-p1');
  const canvasP2 = document.getElementById('canvas-p2');

  const elClipEmpty = document.getElementById('clip-empty');
  const elClipProps = document.getElementById('clip-props');
  const elClipName = document.getElementById('clip-name');
  const elClipStart = document.getElementById('clip-start');
  const elClipGain = document.getElementById('clip-gain');
  const elClipFadeIn = document.getElementById('clip-fadein');
  const elClipFadeOut = document.getElementById('clip-fadeout');

  const elChkDuck = document.getElementById('chk-ducking');
  const elDuckDb = document.getElementById('duck-db');
  const elDuckLabel = document.getElementById('duck-db-label');

  function setStatus(msg) {
    elStatus.textContent = msg;
  }

  // Sincronización de scroll horizontal
  let syncingScroll = false;
  scrollEls.forEach((el) => {
    el.addEventListener('scroll', () => {
      if (syncingScroll) return;
      syncingScroll = true;
      const left = el.scrollLeft;
      scrollEls.forEach((other) => {
        if (other !== el) other.scrollLeft = left;
      });
      syncingScroll = false;
    });
  });

  // Historial Deshacer / Rehacer
  function snapshot() {
    return JSON.stringify({
      t1: { gainDb: state.tracks[1].gainDb, mute: state.tracks[1].mute, solo: state.tracks[1].solo, clips: state.tracks[1].clips },
      t2: { gainDb: state.tracks[2].gainDb, mute: state.tracks[2].mute, solo: state.tracks[2].solo, clips: state.tracks[2].clips },
      selectedClipId: state.selectedClipId
    });
  }

  function pushHistory() {
    state.history.push(snapshot());
    if (state.history.length > 50) state.history.shift();
    state.redoStack = [];
    updateButtons();
  }

  function applySnapshot(jsonStr) {
    const s = JSON.parse(jsonStr);
    Object.assign(state.tracks[1], s.t1);
    Object.assign(state.tracks[2], s.t2);
    state.selectedClipId = s.selectedClipId;
    syncTrackControls();
    updateInspector();
    updateButtons();
    renderAll();
  }

  function getTotalDuration() {
    let maxT = 10;
    [1, 2].forEach((tid) => {
      state.tracks[tid].clips.forEach((c) => {
        if (c.start + c.duration > maxT) maxT = c.start + c.duration;
      });
    });
    if (elRefVideo.duration && isFinite(elRefVideo.duration)) {
      maxT = Math.max(maxT, elRefVideo.duration);
    }
    return maxT + 4;
  }

  function findClip(clipId) {
    for (const tid of [1, 2]) {
      const idx = state.tracks[tid].clips.findIndex((c) => c.id === clipId);
      if (idx !== -1) return { track: state.tracks[tid], clip: state.tracks[tid].clips[idx], index: idx };
    }
    return null;
  }

  function computePeaks(buffer, buckets) {
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
    const step = Math.max(1, Math.floor(buffer.length / buckets));
    const peaks = new Float32Array(buckets);
    for (let i = 0; i < buckets; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(buffer.length, start + step);
      for (let j = start; j < end; j += Math.max(1, Math.floor(step / 16))) {
        const v = Math.max(Math.abs(ch0[j]), Math.abs(ch1[j]));
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
    return peaks;
  }

  async function loadAudioFile(trackId, file) {
    try {
      setStatus(`Decodificando "${file.name}" en la Pista ${trackId}...`);
      const ctx = ensureCtx();
      const ab = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(ab);
      const sourceId = state.nextSourceId++;
      const buckets = Math.min(8000, Math.max(600, Math.ceil(buffer.duration * 60)));
      state.sources[sourceId] = {
        name: file.name,
        buffer,
        peaks: computePeaks(buffer, buckets)
      };

      pushHistory();
      const track = state.tracks[trackId];
      let startPos = 0;
      if (track.clips.length > 0) {
        startPos = Math.max(...track.clips.map((c) => c.start + c.duration));
      } else if (trackId === 1) {
        startPos = 0;
      }

      const clip = {
        id: state.nextClipId++,
        sourceId,
        name: file.name,
        start: Number(startPos.toFixed(2)),
        offset: 0,
        duration: Number(buffer.duration.toFixed(3)),
        gainDb: 0,
        fadeIn: trackId === 2 ? 2.0 : 0.02,
        fadeOut: trackId === 2 ? 3.0 : 0.02
      };
      track.clips.push(clip);
      state.selectedClipId = clip.id;
      updateInspector();
      updateButtons();
      renderAll();
      setStatus(`Cargado "${file.name}" (${fmtTime(buffer.duration)}) en Pista ${trackId}.`);
    } catch (err) {
      setStatus(`No se pudo cargar "${file.name}": ${err.message}`);
    }
  }

  // Dibujo de regla y pistas
  function getCanvasWidth() {
    const minW = scrollEls[0].clientWidth || 900;
    return Math.max(minW, Math.ceil(getTotalDuration() * state.zoom));
  }

  function renderRuler() {
    const w = getCanvasWidth();
    canvasRuler.width = w;
    const ctx = canvasRuler.getContext('2d');
    ctx.clearRect(0, 0, w, 30);
    ctx.fillStyle = '#edf3f5';
    ctx.fillRect(0, 0, w, 30);
    ctx.strokeStyle = '#9db0b8';
    ctx.fillStyle = '#22323d';
    ctx.font = '11px ui-monospace, monospace';

    const secStep = state.zoom < 10 ? 10 : state.zoom < 24 ? 5 : state.zoom < 55 ? 2 : 1;
    const total = Math.ceil(w / state.zoom);
    for (let s = 0; s <= total; s += secStep) {
      const x = s * state.zoom;
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.lineTo(x, 30);
      ctx.stroke();
      ctx.fillText(fmtTime(s).slice(0, 5), x + 4, 14);
    }

    // Playhead
    const px = state.playhead * state.zoom;
    ctx.fillStyle = '#fc943b';
    ctx.fillRect(px - 1, 0, 2, 30);
    ctx.beginPath();
    ctx.moveTo(px - 6, 0);
    ctx.lineTo(px + 6, 0);
    ctx.lineTo(px, 9);
    ctx.closePath();
    ctx.fill();
  }

  function renderTrack(trackId, canvas) {
    const track = state.tracks[trackId];
    const w = getCanvasWidth();
    const h = canvas.height;
    canvas.width = w;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    // Líneas guía de fondo
    ctx.fillStyle = track.mute ? '#f2f2f2' : '#fafcfd';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e6edf0';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Clips
    track.clips.forEach((clip) => {
      const src = state.sources[clip.sourceId];
      if (!src) return;
      const x = clip.start * state.zoom;
      const cw = Math.max(8, clip.duration * state.zoom);
      const isSel = clip.id === state.selectedClipId;

      ctx.save();
      ctx.fillStyle = isSel
        ? (trackId === 1 ? '#d7f0f3' : '#ffe8d1')
        : (trackId === 1 ? '#e8f5f6' : '#fff3e6');
      ctx.strokeStyle = isSel ? '#22323d' : track.color;
      ctx.lineWidth = isSel ? 2.5 : 1.5;
      ctx.fillRect(x, 8, cw, h - 16);
      ctx.strokeRect(x, 8, cw, h - 16);

      // Forma de onda real
      const bufDur = src.buffer.duration;
      const peaks = src.peaks;
      const pStart = Math.floor((clip.offset / bufDur) * peaks.length);
      const pEnd = Math.min(peaks.length, Math.ceil(((clip.offset + clip.duration) / bufDur) * peaks.length));
      const visualGain = Math.min(1.6, dbToGain(clip.gainDb + track.gainDb * 0.35));

      ctx.fillStyle = track.mute ? '#9aa6ab' : track.color;
      const mid = h / 2;
      const ampMax = (h - 40) / 2;
      const pxCols = Math.max(1, Math.floor(cw));
      for (let i = 0; i < pxCols; i++) {
        const pi = pStart + Math.floor((i / pxCols) * Math.max(1, pEnd - pStart));
        const val = Math.min(1, (peaks[pi] || 0) * visualGain);
        const bh = Math.max(1, val * ampMax);
        ctx.fillRect(x + i, mid - bh, 1, bh * 2);
      }

      // Etiqueta superior del clip
      ctx.fillStyle = '#22323d';
      ctx.fillRect(x, 8, Math.min(cw, 260), 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px Segoe UI, sans-serif';
      const label = `${clip.name} (${clip.gainDb >= 0 ? '+' : ''}${clip.gainDb} dB)`;
      ctx.beginPath();
      ctx.rect(x + 4, 8, Math.max(0, cw - 8), 20);
      ctx.clip();
      ctx.fillText(label, x + 6, 22);
      ctx.restore();
    });

    // Playhead
    const px = state.playhead * state.zoom;
    ctx.fillStyle = '#fc943b';
    ctx.fillRect(px - 1, 0, 2, h);
  }

  function renderAll() {
    renderRuler();
    renderTrack(1, canvasP1);
    renderTrack(2, canvasP2);
    elReadout.textContent = `${fmtTime(state.playhead)} / ${fmtTime(getTotalDuration() - 4)}`;
  }

  function syncTrackControls() {
    [1, 2].forEach((tid) => {
      const t = state.tracks[tid];
      document.getElementById(`vol-p${tid}`).value = t.gainDb;
      document.getElementById(`vol-p${tid}-label`).textContent = `${t.gainDb.toFixed(1)} dB`;
      const mBtn = document.getElementById(`mute-p${tid}`);
      const sBtn = document.getElementById(`solo-p${tid}`);
      mBtn.classList.toggle('is-active', t.mute);
      mBtn.setAttribute('aria-pressed', String(t.mute));
      sBtn.classList.toggle('is-active', t.solo);
      sBtn.setAttribute('aria-pressed', String(t.solo));
    });
  }

  function updateInspector() {
    const found = findClip(state.selectedClipId);
    if (!found) {
      elClipEmpty.hidden = false;
      elClipProps.hidden = true;
      return;
    }
    elClipEmpty.hidden = true;
    elClipProps.hidden = false;
    elClipName.textContent = `Pista ${found.track.id} · ${found.clip.name} (${fmtTime(found.clip.duration)})`;
    elClipStart.value = found.clip.start.toFixed(2);
    elClipGain.value = found.clip.gainDb.toFixed(1);
    elClipFadeIn.value = found.clip.fadeIn.toFixed(2);
    elClipFadeOut.value = found.clip.fadeOut.toFixed(2);
  }

  function updateButtons() {
    const hasSel = Boolean(findClip(state.selectedClipId));
    elSplit.disabled = !hasSel;
    elCopy.disabled = !hasSel;
    elDelete.disabled = !hasSel;
    elPaste.disabled = !state.clipboard;
    elUndo.disabled = state.history.length === 0;
    elRedo.disabled = state.redoStack.length === 0;
  }

  // Operaciones de edición
  function splitSelected() {
    const found = findClip(state.selectedClipId);
    if (!found) return;
    const { track, clip, index } = found;
    const t = state.playhead;
    if (t <= clip.start + 0.05 || t >= clip.start + clip.duration - 0.05) {
      setStatus('Coloca el cabezal dentro del clip seleccionado para dividirlo.');
      return;
    }
    pushHistory();
    const firstDur = Number((t - clip.start).toFixed(3));
    const secondDur = Number((clip.duration - firstDur).toFixed(3));
    const second = {
      id: state.nextClipId++,
      sourceId: clip.sourceId,
      name: clip.name,
      start: Number(t.toFixed(3)),
      offset: Number((clip.offset + firstDur).toFixed(3)),
      duration: secondDur,
      gainDb: clip.gainDb,
      fadeIn: 0.02,
      fadeOut: clip.fadeOut
    };
    clip.duration = firstDur;
    clip.fadeOut = 0.02;
    track.clips.splice(index + 1, 0, second);
    state.selectedClipId = second.id;
    updateInspector();
    updateButtons();
    renderAll();
    setStatus(`Clip dividido en ${fmtTime(t)}.`);
  }

  function copySelected() {
    const found = findClip(state.selectedClipId);
    if (!found) return;
    state.clipboard = { trackId: found.track.id, clip: JSON.parse(JSON.stringify(found.clip)) };
    updateButtons();
    setStatus(`Clip "${found.clip.name}" copiado.`);
  }

  function pasteClip() {
    if (!state.clipboard) return;
    pushHistory();
    const targetTrack = state.tracks[state.clipboard.trackId];
    const c = JSON.parse(JSON.stringify(state.clipboard.clip));
    c.id = state.nextClipId++;
    c.start = Number(state.playhead.toFixed(3));
    targetTrack.clips.push(c);
    state.selectedClipId = c.id;
    updateInspector();
    updateButtons();
    renderAll();
    setStatus(`Clip pegado en Pista ${targetTrack.id} (${fmtTime(c.start)}).`);
  }

  function deleteSelected() {
    const found = findClip(state.selectedClipId);
    if (!found) return;
    pushHistory();
    found.track.clips.splice(found.index, 1);
    state.selectedClipId = null;
    updateInspector();
    updateButtons();
    renderAll();
    setStatus(`Clip eliminado de Pista ${found.track.id}.`);
  }

  // Motor de reproducción y exportación
  function isTrackAudible(tid) {
    const anySolo = state.tracks[1].solo || state.tracks[2].solo;
    const t = state.tracks[tid];
    if (anySolo) return t.solo && !t.mute;
    return !t.mute;
  }

  function scheduleClips(targetCtx, dest, startAtTime, fromTimelineSec, onlyTrackId) {
    const nodes = [];
    const trackIds = onlyTrackId ? [onlyTrackId] : [1, 2];
    const p1Clips = state.tracks[1].clips;

    trackIds.forEach((tid) => {
      if (!onlyTrackId && !isTrackAudible(tid)) return;
      const track = state.tracks[tid];
      track.clips.forEach((clip) => {
        const srcData = state.sources[clip.sourceId];
        if (!srcData) return;
        const clipEnd = clip.start + clip.duration;
        if (clipEnd <= fromTimelineSec) return;

        const src = targetCtx.createBufferSource();
        src.buffer = srcData.buffer;
        const gainNode = targetCtx.createGain();
        const baseGain = dbToGain(clip.gainDb + track.gainDb);

        const playDelay = Math.max(0, clip.start - fromTimelineSec);
        const startOffsetInClip = Math.max(0, fromTimelineSec - clip.start);
        const playDur = clip.duration - startOffsetInClip;
        const when = startAtTime + playDelay;

        gainNode.gain.setValueAtTime(baseGain, when);
        if (clip.fadeIn > 0 && startOffsetInClip < clip.fadeIn) {
          gainNode.gain.setValueAtTime(0.0001, when);
          gainNode.gain.linearRampToValueAtTime(baseGain, when + (clip.fadeIn - startOffsetInClip));
        }
        if (clip.fadeOut > 0 && playDur > 0.01) {
          const foStart = when + Math.max(0, playDur - clip.fadeOut);
          gainNode.gain.setValueAtTime(baseGain, foStart);
          gainNode.gain.linearRampToValueAtTime(0.0001, when + playDur);
        }

        // Ducking sencillo en Pista 2 cuando habla la Pista 1
        if (tid === 2 && state.ducking && p1Clips.length > 0 && (!onlyTrackId || onlyTrackId === 2)) {
          const duckGain = baseGain * dbToGain(state.duckDb);
          p1Clips.forEach((v) => {
            const ovStart = Math.max(clip.start + startOffsetInClip, v.start);
            const ovEnd = Math.min(clipEnd, v.start + v.duration);
            if (ovEnd > ovStart) {
              const t0 = startAtTime + (ovStart - fromTimelineSec);
              const t1 = startAtTime + (ovEnd - fromTimelineSec);
              gainNode.gain.setValueAtTime(baseGain, Math.max(when, t0 - 0.18));
              gainNode.gain.linearRampToValueAtTime(duckGain, t0);
              gainNode.gain.setValueAtTime(duckGain, t1);
              gainNode.gain.linearRampToValueAtTime(baseGain, t1 + 0.55);
            }
          });
        }

        src.connect(gainNode);
        gainNode.connect(dest);
        src.start(when, clip.offset + startOffsetInClip, playDur);
        nodes.push(src);
      });
    });
    return nodes;
  }

  function stopPlayback() {
    state.activeNodes.forEach((n) => {
      try { n.stop(); } catch (_) {}
    });
    state.activeNodes = [];
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = null;
    state.isPlaying = false;
    elPlay.textContent = 'Reproducir';
    if (!elRefVideo.paused) elRefVideo.pause();
  }

  function startPlayback() {
    const ctx = ensureCtx();
    stopPlayback();
    state.isPlaying = true;
    state.playStartCtx = ctx.currentTime + 0.03;
    state.playStartPos = state.playhead;
    state.activeNodes = scheduleClips(ctx, ctx.destination, state.playStartCtx, state.playhead, null);
    elPlay.textContent = 'Pausar';

    if (elChkSync.checked && elRefVideo.readyState >= 1) {
      elRefVideo.currentTime = Math.min(state.playhead, elRefVideo.duration || 0);
      elRefVideo.play().catch(() => {});
    }

    function tick() {
      if (!state.isPlaying) return;
      state.playhead = Math.max(0, state.playStartPos + (ctx.currentTime - state.playStartCtx));
      renderAll();
      if (state.playhead >= getTotalDuration() - 3.5) {
        stopPlayback();
        return;
      }
      state.rafId = requestAnimationFrame(tick);
    }
    tick();
  }

  function encodeWav(buffer) {
    const numCh = buffer.numberOfChannels;
    const sr = buffer.sampleRate;
    const len = buffer.length;
    const out = new ArrayBuffer(44 + len * numCh * 2);
    const view = new DataView(out);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + len * numCh * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, len * numCh * 2, true);

    const chans = [];
    for (let c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, chans[c][i]));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Blob([out], { type: 'audio/wav' });
  }

  async function exportWav(onlyTrackId, filename) {
    const dur = Math.max(1, getTotalDuration() - 4);
    setStatus(`Renderizando ${filename} (${fmtTime(dur)})...`);
    const sr = 48000;
    const offline = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
    scheduleClips(offline, offline.destination, 0, 0, onlyTrackId);
    const rendered = await offline.startRendering();
    const blob = encodeWav(rendered);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus(`Exportado "${filename}" (${(blob.size / 1048576).toFixed(2)} MB).`);
  }

  // Interacción con ratón (mover cabezal y arrastrar clips)
  canvasRuler.addEventListener('pointerdown', (e) => {
    const rect = canvasRuler.getBoundingClientRect();
    state.playhead = Math.max(0, (e.clientX - rect.left) / state.zoom);
    if (elChkSync.checked && elRefVideo.readyState >= 1) {
      elRefVideo.currentTime = Math.min(state.playhead, elRefVideo.duration || 0);
    }
    if (state.isPlaying) startPlayback();
    renderAll();
  });

  function bindTrackCanvas(trackId, canvas) {
    let dragging = null;
    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const t = x / state.zoom;
      const track = state.tracks[trackId];
      const hit = [...track.clips].reverse().find((c) => t >= c.start && t <= c.start + c.duration);
      if (hit) {
        state.selectedClipId = hit.id;
        pushHistory();
        dragging = { clip: hit, startX: e.clientX, origStart: hit.start };
        canvas.setPointerCapture(e.pointerId);
      } else {
        state.playhead = Math.max(0, t);
        if (elChkSync.checked && elRefVideo.readyState >= 1) {
          elRefVideo.currentTime = Math.min(state.playhead, elRefVideo.duration || 0);
        }
      }
      updateInspector();
      updateButtons();
      renderAll();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = (e.clientX - dragging.startX) / state.zoom;
      dragging.clip.start = Math.max(0, Number((dragging.origStart + dx).toFixed(3)));
      updateInspector();
      renderAll();
    });

    canvas.addEventListener('pointerup', () => { dragging = null; });
    canvas.addEventListener('pointercancel', () => { dragging = null; });
  }
  bindTrackCanvas(1, canvasP1);
  bindTrackCanvas(2, canvasP2);

  // Enlazar botones y controles de carga (clic fiable + arrastrar y soltar)
  const elInputP1 = document.getElementById('input-p1');
  const elInputP2 = document.getElementById('input-p2');
  const elInputProj = document.getElementById('input-proj');

  document.getElementById('btn-upload-p1').addEventListener('click', () => elInputP1.click());
  document.getElementById('btn-hdr-p1').addEventListener('click', () => elInputP1.click());
  document.getElementById('btn-upload-p2').addEventListener('click', () => elInputP2.click());
  document.getElementById('btn-hdr-p2').addEventListener('click', () => elInputP2.click());
  document.getElementById('btn-upload-video').addEventListener('click', () => elInputVideo.click());
  document.getElementById('btn-load-proj').addEventListener('click', () => elInputProj.click());

  function bindDropZone(elId, trackId) {
    const dz = document.getElementById(elId);
    if (!dz) return;
    ['dragenter', 'dragover'].forEach((ev) => {
      dz.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dz.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      dz.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dz.classList.remove('is-dragover');
      });
    });
    dz.addEventListener('drop', (e) => {
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length === 0) return;
      files.forEach((f) => loadAudioFile(trackId, f));
    });
  }
  bindDropZone('drop-p1', 1);
  bindDropZone('drop-p2', 2);

  document.getElementById('btn-load-demo-audio').addEventListener('click', async () => {
    try {
      setStatus('Extrayendo audio de videos/01_prueba_inicial.mp4 en la Pista 1...');
      const resp = await fetch('videos/01_prueba_inicial.mp4');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const ab = await resp.arrayBuffer();
      const ctx = ensureCtx();
      const buffer = await ctx.decodeAudioData(ab);
      const sourceId = state.nextSourceId++;
      const buckets = Math.min(8000, Math.max(600, Math.ceil(buffer.duration * 60)));
      state.sources[sourceId] = {
        name: '01_prueba_inicial (vídeo 01)',
        buffer,
        peaks: computePeaks(buffer, buckets)
      };
      pushHistory();
      const clip = {
        id: state.nextClipId++,
        sourceId,
        name: '01_prueba_inicial (narración)',
        start: 0,
        offset: 0,
        duration: Number(buffer.duration.toFixed(3)),
        gainDb: 0,
        fadeIn: 0.02,
        fadeOut: 0.02
      };
      state.tracks[1].clips.push(clip);
      state.selectedClipId = clip.id;
      updateInspector();
      updateButtons();
      renderAll();
      setStatus(`Audio del vídeo 01 cargado en la Pista 1 (${fmtTime(buffer.duration)}).`);
    } catch (err) {
      setStatus(`No se pudo cargar automáticamente el audio del vídeo 01: ${err.message}. Súbelo manualmente con "Subir Pista 1".`);
    }
  });

  elInputP1.addEventListener('change', (e) => {
    Array.from(e.target.files || []).forEach((f) => loadAudioFile(1, f));
    e.target.value = '';
  });
  elInputP2.addEventListener('change', (e) => {
    Array.from(e.target.files || []).forEach((f) => loadAudioFile(2, f));
    e.target.value = '';
  });
  elInputVideo.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    elRefVideo.src = URL.createObjectURL(f);
    setStatus(`Vídeo de referencia cargado: "${f.name}".`);
  });

  [1, 2].forEach((tid) => {
    document.getElementById(`vol-p${tid}`).addEventListener('input', (e) => {
      state.tracks[tid].gainDb = Number(e.target.value);
      document.getElementById(`vol-p${tid}-label`).textContent = `${state.tracks[tid].gainDb.toFixed(1)} dB`;
      renderAll();
    });
    document.getElementById(`mute-p${tid}`).addEventListener('click', () => {
      state.tracks[tid].mute = !state.tracks[tid].mute;
      syncTrackControls();
      renderAll();
    });
    document.getElementById(`solo-p${tid}`).addEventListener('click', () => {
      state.tracks[tid].solo = !state.tracks[tid].solo;
      syncTrackControls();
      renderAll();
    });
  });

  elPlay.addEventListener('click', () => (state.isPlaying ? stopPlayback() : startPlayback()));
  elStop.addEventListener('click', () => {
    stopPlayback();
    state.playhead = 0;
    if (elChkSync.checked && elRefVideo.readyState >= 1) elRefVideo.currentTime = 0;
    renderAll();
  });
  elSplit.addEventListener('click', splitSelected);
  elCopy.addEventListener('click', copySelected);
  elPaste.addEventListener('click', pasteClip);
  elDelete.addEventListener('click', deleteSelected);
  elUndo.addEventListener('click', () => {
    if (!state.history.length) return;
    state.redoStack.push(snapshot());
    applySnapshot(state.history.pop());
    setStatus('Deshecho.');
  });
  elRedo.addEventListener('click', () => {
    if (!state.redoStack.length) return;
    state.history.push(snapshot());
    applySnapshot(state.redoStack.pop());
    setStatus('Rehecho.');
  });
  elZoom.addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    renderAll();
  });

  // Inspector numérico
  elClipStart.addEventListener('change', () => {
    const f = findClip(state.selectedClipId);
    if (!f) return;
    pushHistory();
    f.clip.start = Math.max(0, Number(elClipStart.value) || 0);
    renderAll();
  });
  elClipGain.addEventListener('change', () => {
    const f = findClip(state.selectedClipId);
    if (!f) return;
    pushHistory();
    f.clip.gainDb = Math.max(-36, Math.min(18, Number(elClipGain.value) || 0));
    renderAll();
  });
  elClipFadeIn.addEventListener('change', () => {
    const f = findClip(state.selectedClipId);
    if (!f) return;
    pushHistory();
    f.clip.fadeIn = Math.max(0, Number(elClipFadeIn.value) || 0);
    renderAll();
  });
  elClipFadeOut.addEventListener('change', () => {
    const f = findClip(state.selectedClipId);
    if (!f) return;
    pushHistory();
    f.clip.fadeOut = Math.max(0, Number(elClipFadeOut.value) || 0);
    renderAll();
  });

  // Ducking
  elChkDuck.addEventListener('change', () => { state.ducking = elChkDuck.checked; });
  elDuckDb.addEventListener('input', () => {
    state.duckDb = Number(elDuckDb.value);
    elDuckLabel.textContent = `${state.duckDb} dB`;
  });

  // Exportar
  document.getElementById('exp-mix').addEventListener('click', () => exportWav(null, 'mezcla_final.wav'));
  document.getElementById('exp-p1').addEventListener('click', () => exportWav(1, 'pista_1_narracion_editada.wav'));
  document.getElementById('exp-p2').addEventListener('click', () => exportWav(2, 'pista_2_musica_editada.wav'));

  // Guardar / cargar proyecto JSON
  document.getElementById('btn-save-proj').addEventListener('click', () => {
    const data = {
      version: 1,
      tracks: state.tracks,
      ducking: state.ducking,
      duckDb: state.duckDb
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'proyecto_editor_audio.json';
    a.click();
    setStatus('Proyecto de edición guardado (proyecto_editor_audio.json).');
  });

  document.getElementById('input-proj').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.tracks) {
        state.tracks = data.tracks;
        state.ducking = Boolean(data.ducking);
        state.duckDb = Number(data.duckDb || -12);
        elChkDuck.checked = state.ducking;
        elDuckDb.value = state.duckDb;
        elDuckLabel.textContent = `${state.duckDb} dB`;
        syncTrackControls();
        renderAll();
        setStatus(`Proyecto "${f.name}" cargado. Vuelve a cargar los archivos de audio si no están en memoria.`);
      }
    } catch (err) {
      setStatus(`Error al leer proyecto JSON: ${err.message}`);
    }
    e.target.value = '';
  });

  // Atajos de teclado
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); state.isPlaying ? stopPlayback() : startPlayback(); }
    else if (e.key.toLowerCase() === 's' && !e.ctrlKey) { splitSelected(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'c') { copySelected(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'v') { pasteClip(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelected(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); elUndo.click(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); elRedo.click(); }
  });

  window.addEventListener('resize', renderAll);
  syncTrackControls();
  updateButtons();
  renderAll();
})();
