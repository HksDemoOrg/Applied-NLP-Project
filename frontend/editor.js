// ─────────────────────────────────────────────
// editor.js — mouse-first waveform editor for loop clips (v0.10)
//
// SELECT   drag across a clip lane, or across the bar ruler above the lanes
//          (ruler selections apply to whichever lane you right-click).
//          Snaps to the grid picked in the toolbar (1/4…1/32); hold Shift
//          for a free selection. Double-click a clip = select the whole clip.
//          Click once (no drag) = clear, or pick the slice under the mouse
//          when the clip is chopped.
// MOVE     drag a selection to a new spot in the lane: the audio is cut out
//          and re-inserted there (everything in between slides over; nothing
//          is lost). Drop it on another clip lane to paste it there, or on a
//          SAMPLER pad to load it into the pad (sampler.js).
// MENU     right-click a waveform: reverse, silence, cut, copy, paste,
//          duplicate, send to sampler pad, chop into 2/4/8/16, restore, undo.
// KEYS     Delete = silence selection, Ctrl+C / Ctrl+X / Ctrl+V, Esc = clear,
//          + / - = zoom, Ctrl+scroll over the lanes = zoom.
// ZOOM     toolbar − / + (horizontal, 1×–16×) and ↕ (lane height).
// UNDO     every edit is one Ctrl+Z step: history snapshots now carry the
//          clip buffers by reference (edits never mutate a buffer in place).
// TEXT     the old typed chop commands still work: "chop the drums into 8",
//          "swap slice 1 and 8", "reverse slice 3", "unchop the drums"…
// ─────────────────────────────────────────────

const ED_LABEL_W = 140;           // px width of the lane label column
let edSel = null;                 // { t0, t1, ch|null } in reference seconds
let edClipboard = null;           // { ab: AudioBuffer, name }
let tlZoom = 1;
const LANE_HEIGHTS = [50, 80, 120, 170];
let laneHeightIdx = 0;
const _lineage = new WeakMap();   // edited ToneAudioBuffer → the clip it came from
const _slices = {};               // ch → { n, lineage }
let _mkBuf = (nc, len, sr) => Tone.context.createBuffer(nc, len, sr);

// ── styles ────────────────────────────────────────────────────────────────
(function injectEditorCss() {
  if (typeof document === 'undefined') return;
  const css = `
  #tracksContainer { overflow-x: auto !important; }
  #tracksContainer > .track-row { width: calc(${ED_LABEL_W}px + (100% - ${ED_LABEL_W}px) * var(--tlz, 1)); height: var(--tlh, 50px); }
  #tracksContainer .track-info { position: sticky; left: 0; z-index: 6; }
  #barRuler { position: relative; }
  .ed-sel { position:absolute; top:0; bottom:0; background:rgba(204,255,0,0.17); border-left:1px solid var(--lime,#cf0);
            border-right:1px solid var(--lime,#cf0); pointer-events:none; z-index:4; }
  .ed-slice-line { position:absolute; top:0; bottom:0; width:0; border-left:1px dashed rgba(255,255,255,.5); pointer-events:none; z-index:4; }
  .ed-slice-num { position:absolute; bottom:2px; font:600 9px 'DM Mono',monospace; color:#fff9; pointer-events:none; z-index:4; padding-left:3px; }
  .ed-menu { position:fixed; z-index:1000; background:#111116; border:1px solid #333; border-radius:6px; padding:4px 0;
             min-width:210px; font:11px 'DM Mono',monospace; color:#ddd; box-shadow:0 8px 24px #000a; user-select:none; }
  .ed-menu .it { padding:6px 12px; cursor:pointer; display:flex; justify-content:space-between; gap:14px; }
  .ed-menu .it:hover { background:#1d1d24; color:var(--lime,#cf0); }
  .ed-menu .it.dis { color:#444; pointer-events:none; }
  .ed-menu .it .k { color:#555; }
  .ed-menu .sep { height:1px; background:#222; margin:4px 0; }
  .ed-menu .hdr { padding:4px 12px 6px; color:#777; font-size:9px; letter-spacing:1px; }
  .ed-menu .row { display:flex; gap:4px; padding:4px 12px; align-items:center; flex-wrap:wrap; }
  .ed-menu .row .lbl { color:#888; margin-right:4px; }
  .ed-menu .row button { background:#1a1a20; border:1px solid #333; color:#ccc; font:inherit; padding:2px 7px; border-radius:3px; cursor:pointer; }
  .ed-menu .row button:hover { border-color:var(--lime,#cf0); color:var(--lime,#cf0); }
  .ed-ghost { position:fixed; pointer-events:none; z-index:999; background:rgba(204,255,0,.25); border:1px solid var(--lime,#cf0);
              border-radius:3px; height:28px; }
  .ed-tools { display:flex; align-items:center; gap:4px; margin-left:auto; font:9px 'DM Mono',monospace; color:#666; letter-spacing:1px; }
  .ed-tools button { background:var(--card,#111); border:1px solid var(--border,#222); color:#ccc; font:10px 'DM Mono',monospace;
                     padding:3px 8px; border-radius:4px; cursor:pointer; }
  .ed-tools button:hover { border-color:var(--lime,#cf0); color:var(--lime,#cf0); }
  .ed-tools .zv { min-width:28px; text-align:center; color:#ccc; }
  `;
  const st = document.createElement('style');
  st.id = 'editor-css';
  st.textContent = css;
  document.head.appendChild(st);
})();

// ── time / grid helpers ───────────────────────────────────────────────────
function _gridStep() {
  const el = typeof document !== 'undefined' && document.getElementById('quantizeGrid');
  const g = el ? parseInt(el.value, 10) || 16 : 16;
  return 2 / g; // one bar at the reference 120 BPM = 2 ref-seconds
}
function _snap(t, e) {
  if (e && e.shiftKey) return t;
  const s = _gridStep();
  return Math.round(t / s) * s;
}
function _laneTime(e, lane) {
  const r = lane.getBoundingClientRect();
  return Math.max(0, Math.min(TIMELINE_S, ((e.clientX - r.left) / r.width) * TIMELINE_S));
}
function _rulerTime(e) {
  const r = document.getElementById('barRuler').getBoundingClientRect();
  const w = r.width - ED_LABEL_W;
  return Math.max(0, Math.min(TIMELINE_S, ((e.clientX - r.left - ED_LABEL_W) / w) * TIMELINE_S));
}
function _laneCh(el) {
  const lane = el && el.closest && el.closest('.track-clips');
  if (!lane || !lane.id || !lane.id.startsWith('clips-')) return null;
  const ch = lane.id.slice(6);
  return TRACKS.includes(ch) ? { ch, lane } : null;
}

// Clip geometry on its lane, or null when the lane holds no loop clip.
function clipInfo(ch) {
  const src = (typeof channelSource !== 'undefined') ? channelSource[ch] : null;
  if (!src || src.mode !== 'sample' || !src.isClip || !src.buffer) return null;
  const ab = (typeof src.buffer.get === 'function') ? src.buffer.get() : src.buffer;
  if (!ab || typeof ab.getChannelData !== 'function') return null;
  const startT = (hitLog[ch] && hitLog[ch].length) ? hitT(hitLog[ch][0]) : 0;
  const refDur = ab.duration * bpm / 120;
  return { src, ab, startT, refDur, endT: Math.min(TIMELINE_S, startT + refDur) };
}
function _toSample(info, t) {
  const s = Math.round((t - info.startT) * 120 / bpm * info.ab.sampleRate);
  return Math.max(0, Math.min(info.ab.length, s));
}
function _lineageOf(tone) { return (tone && _lineage.get(tone)) || tone; }
function slicesOf(ch) {
  const s = _slices[ch];
  const src = channelSource[ch];
  if (!s || !src || !src.buffer || s.lineage !== _lineageOf(src.buffer)) return null;
  return s.n;
}
function _sliceRange(ch, i) {
  const info = clipInfo(ch), n = slicesOf(ch);
  if (!info || !n || i < 0 || i >= n) return null;
  const L = info.refDur / n;
  return [info.startT + i * L, info.startT + (i + 1) * L];
}
function _sliceAt(ch, t) {
  const info = clipInfo(ch), n = slicesOf(ch);
  if (!info || !n || t < info.startT || t >= info.startT + info.refDur) return -1;
  return Math.floor((t - info.startT) / (info.refDur / n));
}

// ── pure buffer ops (each returns a NEW AudioBuffer) ──────────────────────
function _copyAB(ab) {
  const out = _mkBuf(ab.numberOfChannels, ab.length, ab.sampleRate);
  for (let c = 0; c < ab.numberOfChannels; c++) out.getChannelData(c).set(ab.getChannelData(c));
  return out;
}
function _segment(ab, s0, s1) {
  const L = Math.max(1, s1 - s0);
  const out = _mkBuf(ab.numberOfChannels, L, ab.sampleRate);
  for (let c = 0; c < ab.numberOfChannels; c++) out.getChannelData(c).set(ab.getChannelData(c).subarray(s0, s0 + L));
  return out;
}
// Short dip at an edit seam so splices don't click.
function _declick(ab, i) {
  const n = Math.min(64, Math.floor(ab.length / 8));
  for (let c = 0; c < ab.numberOfChannels; c++) {
    const d = ab.getChannelData(c);
    for (let k = 0; k < n; k++) {
      const g = k / n;
      if (i - 1 - k >= 0 && i - 1 - k < d.length) d[i - 1 - k] *= g;
      if (i + k >= 0 && i + k < d.length) d[i + k] *= g;
    }
  }
}
function opReverse(ab, s0, s1) {
  const out = _copyAB(ab);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    d.set(d.slice(s0, s1).reverse(), s0);
  }
  _declick(out, s0); _declick(out, s1);
  return out;
}
function opSilence(ab, s0, s1) {
  const out = _copyAB(ab);
  for (let c = 0; c < out.numberOfChannels; c++) out.getChannelData(c).fill(0, s0, s1);
  _declick(out, s0); _declick(out, s1);
  return out;
}
function opPaste(ab, clip, at) {
  const out = _copyAB(ab);
  at = Math.max(0, Math.min(out.length, at));
  const L = Math.min(clip.length, out.length - at);
  if (L <= 0) return out;
  for (let c = 0; c < out.numberOfChannels; c++) {
    const srcCh = clip.getChannelData(Math.min(c, clip.numberOfChannels - 1));
    out.getChannelData(c).set(srcCh.subarray(0, L), at);
  }
  _declick(out, at); _declick(out, at + L);
  return out;
}
// Cut [s0,s1) out and re-insert it starting at `to`; the material in between
// slides over to close the gap. Lossless: same samples, new order.
function opMove(ab, s0, s1, to) {
  const out = _copyAB(ab);
  const L = s1 - s0, len = out.length;
  to = Math.max(0, Math.min(len - L, to));
  if (to === s0 || L <= 0) return out;
  for (let c = 0; c < out.numberOfChannels; c++) {
    const a = ab.getChannelData(c);
    const seg = a.slice(s0, s1);
    const rest = new Float32Array(len - L);
    rest.set(a.subarray(0, s0), 0);
    rest.set(a.subarray(s1), s0);
    const d = out.getChannelData(c);
    d.set(rest.subarray(0, to), 0);
    d.set(seg, to);
    d.set(rest.subarray(to), to + L);
  }
  _declick(out, to); _declick(out, to + L);
  _declick(out, s0 <= to ? s0 : s0 + L);
  return out;
}
function opSwap(ab, a0, b0, L) {
  if (Math.abs(a0 - b0) < L) return opMove(ab, a0, a0 + L, b0);
  const out = _copyAB(ab);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const src = ab.getChannelData(c), d = out.getChannelData(c);
    d.set(src.subarray(b0, b0 + L), a0);
    d.set(src.subarray(a0, a0 + L), b0);
  }
  [a0, a0 + L, b0, b0 + L].forEach(i => _declick(out, i));
  return out;
}
function opReorder(ab, start, sliceLen, perm) {
  const out = _copyAB(ab);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const src = ab.getChannelData(c), d = out.getChannelData(c);
    perm.forEach((p, i) => d.set(src.subarray(start + p * sliceLen, start + (p + 1) * sliceLen), start + i * sliceLen));
  }
  perm.forEach((_, i) => _declick(out, start + i * sliceLen));
  return out;
}

// ── apply an edit (one undo step) ─────────────────────────────────────────
function _install(ch, ab, label) {
  const src = channelSource[ch];
  if (!src) return false;
  const prev = src.buffer;
  if (typeof pushUndo === 'function') pushUndo();
  const tone = (ab instanceof Tone.ToneAudioBuffer) ? ab : new Tone.ToneAudioBuffer(ab);
  if (tone !== _lineageOf(prev)) _lineage.set(tone, _lineageOf(prev));
  src.buffer = tone;
  if (src.player) src.player.buffer = tone;
  if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
  if (typeof syncClipNow === 'function') syncClipNow(ch);
  if (label) addLog('JARVIS', `${ch.toUpperCase()}: ${label}.`, null);
  if (typeof emitCode === 'function') emitCode(`// clip edit on ${ch}: ${label}`);
  return true;
}
function _selAppliesTo(ch) { return !!edSel && (edSel.ch === ch || edSel.ch === null) && !!clipInfo(ch); }
function _selSamples(ch) {
  const info = clipInfo(ch);
  if (!info || !edSel) return null;
  const s0 = _toSample(info, edSel.t0), s1 = _toSample(info, edSel.t1);
  return s1 - s0 > 16 ? { info, s0, s1 } : null;
}
// Positions are shown in the ruler's own numbering (1–16 across the loop).
function _bars(t) { return (t + 1).toFixed(2).replace(/\.?0+$/, ''); }
function _selLabel() { return edSel ? `bar ${_bars(edSel.t0)}–${_bars(edSel.t1)}` : ''; }

function editReverse(ch) { const s = _selSamples(ch); return s && _install(ch, opReverse(s.info.ab, s.s0, s.s1), `reversed ${_selLabel()}`); }
function editSilence(ch) { const s = _selSamples(ch); return s && _install(ch, opSilence(s.info.ab, s.s0, s.s1), `silenced ${_selLabel()}`); }
function editCopy(ch) {
  const s = _selSamples(ch); if (!s) return false;
  edClipboard = { ab: _segment(s.info.ab, s.s0, s.s1), name: `${ch} ${_selLabel()}` };
  if (typeof showToast === 'function') showToast('Copied');
  return true;
}
function editCut(ch) { return editCopy(ch) && _install(ch, opSilence(clipInfo(ch).ab, _selSamples(ch).s0, _selSamples(ch).s1), `cut ${_selLabel()}`); }
function editPaste(ch, t) {
  const info = clipInfo(ch); if (!info || !edClipboard) return false;
  const at = _toSample(info, (edSel && _selAppliesTo(ch)) ? edSel.t0 : t);
  return _install(ch, opPaste(info.ab, edClipboard.ab, at), `pasted at bar ${_bars(info.startT + at / info.ab.sampleRate * bpm / 120)}`);
}
function editDuplicate(ch) {
  const s = _selSamples(ch); if (!s) return false;
  const seg = _segment(s.info.ab, s.s0, s.s1);
  const len = edSel.t1 - edSel.t0;
  const ok = _install(ch, opPaste(s.info.ab, seg, s.s1), `duplicated ${_selLabel()}`);
  if (ok) setSelection(edSel.t1, Math.min(TIMELINE_S, edSel.t1 + len), edSel.ch);
  return ok;
}
function editMoveSelection(ch, newT0) {
  const s = _selSamples(ch); if (!s) return false;
  const len = edSel.t1 - edSel.t0;
  newT0 = Math.max(s.info.startT, Math.min(s.info.endT - len, newT0));
  const to = _toSample(s.info, newT0);
  const ok = _install(ch, opMove(s.info.ab, s.s0, s.s1, to), `moved ${_selLabel()} to bar ${_bars(newT0)}`);
  if (ok) setSelection(newT0, newT0 + len, edSel.ch);
  return ok;
}
function editPasteSegment(ch, seg, t, label) {
  const info = clipInfo(ch); if (!info) return false;
  return _install(ch, opPaste(info.ab, seg, _toSample(info, t)), label || `pasted at bar ${_bars(t)}`);
}
function editRestore(ch) {
  const src = channelSource[ch];
  if (!src || !src.buffer) return false;
  const orig = _lineageOf(src.buffer);
  if (orig === src.buffer) { addLog('JARVIS', `${ch.toUpperCase()} is already the original clip.`, null); return false; }
  const ok = _install(ch, orig, 'back to the original clip');
  delete _slices[ch];
  drawEditorOverlay(ch);
  return ok;
}
function setSlices(ch, n) {
  const src = channelSource[ch];
  if (!clipInfo(ch)) {
    addLog('JARVIS', `Nothing to chop on ${ch.toUpperCase()} — generate a beat (or split stems) first.`, null);
    return false;
  }
  if (typeof pushUndo === 'function') pushUndo();
  if (n) _slices[ch] = { n, lineage: _lineageOf(src.buffer) }; else delete _slices[ch];
  drawEditorOverlay(ch);
  if (n) addLog('JARVIS', `Chopped ${ch.toUpperCase()} into ${n} slices. Click a slice to select it, drag it to move it, right-click for options.`, null);
  if (typeof emitCode === 'function') emitCode(`setSlices('${ch}', ${n || 0})`);
  return true;
}
function selectSlice(ch, i) {
  const r = _sliceRange(ch, i);
  if (r) setSelection(r[0], r[1], ch);
  return !!r;
}
function selectWholeClip(ch) {
  const info = clipInfo(ch);
  if (info) setSelection(info.startT, info.endT, ch);
}

// Run an op on the selected lane, or on every clip lane for a ruler selection.
function _forSelLanes(fn) {
  const lanes = edSel && edSel.ch ? [edSel.ch] : TRACKS.filter(t => clipInfo(t));
  if (lanes.length > 1 && typeof startBatch === 'function') startBatch();
  try { lanes.forEach(fn); } finally { if (lanes.length > 1 && typeof endBatch === 'function') endBatch(); }
}

// ── selection + overlay drawing ───────────────────────────────────────────
function setSelection(t0, t1, ch) {
  if (t1 < t0) [t0, t1] = [t1, t0];
  edSel = (t1 - t0 > 1e-6) ? { t0, t1, ch: ch === undefined ? null : ch } : null;
  TRACKS.forEach(drawEditorOverlay);
  _drawRulerSel();
}
function clearSelection() { if (edSel) setSelection(0, 0, null); }

function drawEditorOverlay(ch) {
  const lane = document.getElementById(`clips-${ch}`);
  if (!lane) return;
  lane.querySelectorAll('.ed-sel, .ed-slice-line, .ed-slice-num').forEach(n => n.remove());
  const info = clipInfo(ch);
  if (!info) return;
  const pct = t => `${(t / TIMELINE_S) * 100}%`;
  const n = slicesOf(ch);
  if (n) {
    const L = info.refDur / n;
    for (let i = 0; i < n; i++) {
      const t = info.startT + i * L;
      if (i > 0) { const ln = document.createElement('div'); ln.className = 'ed-slice-line'; ln.style.left = pct(t); lane.appendChild(ln); }
      const num = document.createElement('div'); num.className = 'ed-slice-num'; num.style.left = pct(t); num.textContent = i + 1; lane.appendChild(num);
    }
  }
  if (_selAppliesTo(ch)) {
    const s = document.createElement('div');
    s.className = 'ed-sel';
    s.style.left = pct(edSel.t0);
    s.style.width = pct(edSel.t1 - edSel.t0);
    lane.appendChild(s);
  }
}
function _drawRulerSel() {
  const ruler = document.getElementById('barRuler');
  if (!ruler) return;
  ruler.querySelectorAll('.ed-sel').forEach(n => n.remove());
  if (!edSel || edSel.ch !== null) return;
  const s = document.createElement('div');
  s.className = 'ed-sel';
  s.style.left = `calc(${ED_LABEL_W}px + (100% - ${ED_LABEL_W}px) * ${edSel.t0 / TIMELINE_S})`;
  s.style.width = `calc((100% - ${ED_LABEL_W}px) * ${(edSel.t1 - edSel.t0) / TIMELINE_S})`;
  ruler.appendChild(s);
}

// ── context menu ──────────────────────────────────────────────────────────
let _menuEl = null;
function _closeMenu() { if (_menuEl) { _menuEl.remove(); _menuEl = null; } }
function _showMenu(x, y, items) {
  _closeMenu();
  const m = document.createElement('div');
  m.className = 'ed-menu';
  items.forEach(it => {
    if (it === '-') { const s = document.createElement('div'); s.className = 'sep'; m.appendChild(s); return; }
    if (it.header) { const h = document.createElement('div'); h.className = 'hdr'; h.textContent = it.header; m.appendChild(h); return; }
    if (it.row) {
      const r = document.createElement('div'); r.className = 'row';
      const l = document.createElement('span'); l.className = 'lbl'; l.textContent = it.row; r.appendChild(l);
      it.buttons.forEach(b => {
        const btn = document.createElement('button'); btn.textContent = b.label; if (b.title) btn.title = b.title;
        btn.dataset.act = b.act || b.label;
        btn.addEventListener('click', ev => { ev.stopPropagation(); _closeMenu(); b.fn(); });
        r.appendChild(btn);
      });
      m.appendChild(r); return;
    }
    const d = document.createElement('div');
    d.className = 'it' + (it.disabled ? ' dis' : '');
    d.dataset.act = it.act || it.label;
    d.innerHTML = `<span></span><span class="k"></span>`;
    d.firstChild.textContent = it.label;
    d.lastChild.textContent = it.key || '';
    d.addEventListener('click', ev => { ev.stopPropagation(); _closeMenu(); it.fn(); });
    m.appendChild(d);
  });
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, window.innerWidth - r.width - 6) + 'px';
  m.style.top = Math.min(y, window.innerHeight - r.height - 6) + 'px';
  _menuEl = m;
}

function _clipMenu(ch, t, x, y) {
  const hasSel = !!_selSamples(ch);
  const src = channelSource[ch];
  const edited = src && src.buffer && _lineageOf(src.buffer) !== src.buffer;
  const padButtons = (typeof SAMPLER_KEYS !== 'undefined' ? SAMPLER_KEYS : []).map((k, i) => ({
    label: String(i + 1), act: `pad${i + 1}`, title: `Sampler pad ${i + 1} (key ${k.toUpperCase()})`,
    fn: () => sendToSampler(ch, i),
  }));
  const items = [
    { header: `${ch.toUpperCase()} · ${hasSel ? _selLabel() : 'no selection (drag to select)'}` },
    { label: 'Reverse', act: 'reverse', disabled: !hasSel, fn: () => editReverse(ch) },
    { label: 'Silence', act: 'silence', key: 'Del', disabled: !hasSel, fn: () => editSilence(ch) },
    { label: 'Cut', act: 'cut', key: 'Ctrl+X', disabled: !hasSel, fn: () => editCut(ch) },
    { label: 'Copy', act: 'copy', key: 'Ctrl+C', disabled: !hasSel, fn: () => editCopy(ch) },
    { label: 'Paste', act: 'paste', key: 'Ctrl+V', disabled: !edClipboard, fn: () => editPaste(ch, _snap(t)) },
    { label: 'Duplicate after', act: 'duplicate', disabled: !hasSel, fn: () => editDuplicate(ch) },
  ];
  if (padButtons.length) items.push({ row: hasSel ? 'To sampler' : 'Clip → pad', buttons: padButtons });
  items.push('-',
    { label: 'Select whole clip', act: 'selectall', key: 'dbl-click', fn: () => selectWholeClip(ch) },
    { row: 'Chop', buttons: [2, 4, 8, 16].map(n => ({ label: String(n), act: `chop${n}`, fn: () => setSlices(ch, n) }))
      .concat(slicesOf(ch) ? [{ label: '✕', act: 'unslice', title: 'Remove slice markers', fn: () => setSlices(ch, 0) }] : []) },
    { label: 'Split drums into kit → sampler', act: 'kit', disabled: typeof splitDrumKit !== 'function',
      fn: () => splitDrumKit(ch) },
    { label: 'Split drums with AI separation → sampler', act: 'kitai', disabled: typeof splitDrumKitML !== 'function',
      fn: () => splitDrumKitML(ch) },
    { label: 'Shuffle slices', act: 'shuffle', disabled: !slicesOf(ch), fn: () => handleChopEdit(ch, 'shuffle') },
    { label: 'Restore original clip', act: 'restore', disabled: !edited, fn: () => editRestore(ch) },
    '-',
    { label: 'Undo', act: 'undo', key: 'Ctrl+Z', fn: () => undo() },
    { label: 'Redo', act: 'redo', key: 'Ctrl+Y', fn: () => redo() },
  );
  _showMenu(x, y, items);
}

// Selection (or the whole clip) → sampler pad.
function sendToSampler(ch, pad) {
  const info = clipInfo(ch);
  if (!info || typeof samplerAssign !== 'function') return false;
  const s = _selSamples(ch);
  const seg = s ? _segment(info.ab, s.s0, s.s1) : _copyAB(info.ab);
  return samplerAssign(pad, seg, `${ch}${s ? ' ' + _selLabel() : ' clip'}`);
}

// ── mouse ─────────────────────────────────────────────────────────────────
let _drag = null;
function _initEditorMouse() {
  const container = document.getElementById('tracksContainer');
  const ruler = document.getElementById('barRuler');
  if (!container || !ruler) return;

  container.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const hit = _laneCh(e.target);
    if (!hit || !clipInfo(hit.ch)) return;
    e.stopPropagation(); e.preventDefault();
    _closeMenu();
    const t = _laneTime(e, hit.lane);
    if (edSel && _selAppliesTo(hit.ch) && t >= edSel.t0 && t <= edSel.t1) {
      _drag = { mode: 'move', ch: hit.ch, lane: hit.lane, x0: e.clientX, y0: e.clientY, grab: t - edSel.t0, started: false };
    } else {
      _drag = { mode: 'select', ch: hit.ch, lane: hit.lane, x0: e.clientX, anchor: t, moved: false };
    }
  }, true);
  // Clip lanes don't take click-to-add-hit (it would retrigger the loop).
  container.addEventListener('click', e => { const h = _laneCh(e.target); if (h && clipInfo(h.ch)) e.stopPropagation(); }, true);
  container.addEventListener('dblclick', e => {
    const h = _laneCh(e.target); if (!h || !clipInfo(h.ch)) return;
    e.stopPropagation(); selectWholeClip(h.ch);
  }, true);
  container.addEventListener('contextmenu', e => {
    const h = _laneCh(e.target); if (!h || !clipInfo(h.ch)) return;
    e.preventDefault(); e.stopPropagation();
    const t = _laneTime(e, h.lane);
    const inside = edSel && _selAppliesTo(h.ch) && t >= edSel.t0 && t <= edSel.t1;
    if (!inside) { const i = _sliceAt(h.ch, t); if (i >= 0) selectSlice(h.ch, i); }
    _clipMenu(h.ch, t, e.clientX, e.clientY);
  }, true);
  container.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setTimelineZoom(tlZoom * (e.deltaY < 0 ? 1.25 : 0.8));
  }, { passive: false });
  container.addEventListener('scroll', _syncRuler);

  ruler.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); _closeMenu();
    _drag = { mode: 'ruler', x0: e.clientX, anchor: _rulerTime(e), moved: false };
  });
  ruler.addEventListener('contextmenu', e => {
    e.preventDefault();
    _showMenu(e.clientX, e.clientY, [
      { header: edSel ? `Selection ${_selLabel()} — right-click a waveform to edit it` : 'Drag along this bar to select a range' },
      { label: 'Silence on all clips', act: 'silence-all', key: 'Del', disabled: !edSel, fn: () => _forSelLanes(editSilence) },
      { label: 'Reverse on all clips', act: 'reverse-all', disabled: !edSel, fn: () => _forSelLanes(editReverse) },
      { label: 'Clear selection', act: 'clear', key: 'Esc', disabled: !edSel, fn: clearSelection },
    ]);
  });

  window.addEventListener('mousemove', e => {
    if (!_drag) return;
    if (_drag.mode === 'select' || _drag.mode === 'ruler') {
      if (Math.abs(e.clientX - _drag.x0) > 3) _drag.moved = true;
      if (!_drag.moved) return;
      const t = _drag.mode === 'ruler' ? _rulerTime(e) : _laneTime(e, _drag.lane);
      setSelection(_snap(_drag.anchor, e), _snap(t, e), _drag.mode === 'ruler' ? null : _drag.ch);
    } else if (_drag.mode === 'move') {
      if (!_drag.started && Math.hypot(e.clientX - _drag.x0, e.clientY - _drag.y0) > 5) {
        _drag.started = true;
        const w = (edSel.t1 - edSel.t0) / TIMELINE_S * _drag.lane.getBoundingClientRect().width;
        _drag.grabPx = _drag.grab / TIMELINE_S * _drag.lane.getBoundingClientRect().width;
        _drag.ghost = document.createElement('div');
        _drag.ghost.className = 'ed-ghost';
        _drag.ghost.style.width = Math.max(8, w) + 'px';
        document.body.appendChild(_drag.ghost);
        // show the sampler pads as drop targets while dragging
        if (typeof showSamplerTab === 'function') showSamplerTab();
      }
      if (_drag.started) {
        _drag.ghost.style.left = (e.clientX - _drag.grabPx) + 'px';
        _drag.ghost.style.top = (e.clientY - 14) + 'px';
        document.querySelectorAll('.sampler-pad.drop-hover').forEach(p => p.classList.remove('drop-hover'));
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const pad = el && el.closest && el.closest('.sampler-pad');
        if (pad) pad.classList.add('drop-hover');
      }
    }
  });
  window.addEventListener('mouseup', e => {
    const d = _drag; _drag = null;
    if (!d) return;
    if (d.mode === 'select' || d.mode === 'ruler') {
      if (d.moved) return;
      if (d.mode === 'select') {
        const i = _sliceAt(d.ch, d.anchor);
        if (i >= 0) { selectSlice(d.ch, i); return; }
      }
      clearSelection();
      return;
    }
    if (d.mode === 'move') {
      if (d.ghost) d.ghost.remove();
      document.querySelectorAll('.sampler-pad.drop-hover').forEach(p => p.classList.remove('drop-hover'));
      if (!d.started) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const pad = el && el.closest && el.closest('.sampler-pad');
      if (pad) { sendToSampler(d.ch, parseInt(pad.dataset.idx, 10)); return; }
      const h = _laneCh(el);
      if (!h || !clipInfo(h.ch)) return;
      const newT0 = _snap(_laneTime(e, h.lane) - d.grab, e);
      if (h.ch === d.ch) { editMoveSelection(d.ch, newT0); return; }
      const s = _selSamples(d.ch);
      if (s) editPasteSegment(h.ch, _segment(s.info.ab, s.s0, s.s1), newT0, `pasted ${d.ch} ${_selLabel()} at bar ${_bars(newT0)}`);
    }
  });
  document.addEventListener('mousedown', e => { if (_menuEl && !_menuEl.contains(e.target)) _closeMenu(); });

  document.addEventListener('keydown', e => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape') { _closeMenu(); if (edSel) { clearSelection(); } return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '=' || e.key === '+')) { setTimelineZoom(tlZoom * 1.5); return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '-' || e.key === '_')) { setTimelineZoom(tlZoom / 1.5); return; }
    if (!edSel) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && !(typeof selectedHits !== 'undefined' && selectedHits.size)) {
      e.preventDefault(); e.stopImmediatePropagation(); _forSelLanes(editSilence); return;
    }
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      const ch = edSel.ch || TRACKS.find(t => clipInfo(t));
      if (!ch) return;
      if (k === 'c') { e.preventDefault(); editCopy(ch); }
      else if (k === 'x') { e.preventDefault(); editCut(ch); }
      else if (k === 'v') { e.preventDefault(); editPaste(ch, edSel.t0); }
    }
  }, true);
}

// ── zoom ──────────────────────────────────────────────────────────────────
function _syncRuler() {
  const container = document.getElementById('tracksContainer');
  const ruler = document.getElementById('barRuler');
  if (!container || !ruler) return;
  const row = container.querySelector('.track-row');
  if (!row) return;
  ruler.style.width = row.offsetWidth + 'px';
  ruler.style.flexShrink = '0';
  ruler.style.transform = `translateX(${-container.scrollLeft}px)`;
}
function setTimelineZoom(z) {
  const container = document.getElementById('tracksContainer');
  if (!container) return;
  z = Math.max(1, Math.min(16, z));
  if (Math.abs(z - 1) < 0.05) z = 1;
  const view = container.clientWidth - ED_LABEL_W;
  const centre = (container.scrollLeft + view / 2) / (view * tlZoom); // fraction of timeline
  tlZoom = z;
  container.style.setProperty('--tlz', z);
  container.scrollLeft = Math.max(0, centre * view * z - view / 2);
  _syncRuler();
  const zv = document.getElementById('edZoomVal');
  if (zv) zv.textContent = (Math.round(z * 10) / 10) + '×';
}
function cycleLaneHeight() {
  laneHeightIdx = (laneHeightIdx + 1) % LANE_HEIGHTS.length;
  const container = document.getElementById('tracksContainer');
  if (container) container.style.setProperty('--tlh', LANE_HEIGHTS[laneHeightIdx] + 'px');
  const b = document.getElementById('edLaneBtn');
  if (b) b.textContent = `↕ ${['S', 'M', 'L', 'XL'][laneHeightIdx]}`;
}
function _initEditorToolbar() {
  const tb = document.querySelector('.timeline-toolbar');
  if (!tb || document.getElementById('edTools')) return;
  const hint = tb.querySelector('.tl-tool-hint');
  if (hint) hint.textContent = 'drag on a waveform or the bar ruler to select · right-click for options';
  const box = document.createElement('div');
  box.className = 'ed-tools';
  box.id = 'edTools';
  box.innerHTML = `ZOOM <button title="Zoom out (-)" onclick="setTimelineZoom(tlZoom/1.5)">−</button>
    <span class="zv" id="edZoomVal">1×</span>
    <button title="Zoom in (+, or Ctrl+scroll)" onclick="setTimelineZoom(tlZoom*1.5)">+</button>
    <button id="edLaneBtn" title="Lane height (bigger waveforms)" onclick="cycleLaneHeight()">↕ S</button>`;
  tb.appendChild(box);
}

// ── typed chop commands (kept from chop.js) ───────────────────────────────
const _NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, first: 1, second: 2, third: 3,
  fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8 };
function _numify(s) {
  return String(s).toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|first|second|third|fourth|fifth|sixth|seventh|eighth)\b/g,
    w => String(_NUM_WORDS[w]));
}
function isChopRequest(cmd) {
  return /\b(chop|chops|chopped|unchop|slices?)\b/.test(String(cmd || '').toLowerCase());
}
function parseChopCmd(cmd, fallbackCh) {
  const l = _numify(cmd);
  const ch = (typeof extractMentionedChannel === 'function' && extractMentionedChannel(l)) ||
             TRACKS.find(t => new RegExp(`\\b${t}\\b`).test(l)) || fallbackCh;
  let m;
  if (/\b(unchop|reset\s+(the\s+)?(chops?|slices?)|undo\s+(the\s+)?chops?)\b/.test(l)) return { op: 'reset', ch };
  if (/\bshuffle\b/.test(l)) return { op: 'shuffle', ch };
  if ((m = l.match(/\bswap\s+(?:slices?\s*)?(\d+)\s*(?:and|with|&|,)\s*(?:slice\s*)?(\d+)/))) return { op: 'swap', ch, a: +m[1] - 1, b: +m[2] - 1 };
  if ((m = l.match(/\bmove\s+slice\s*(\d+)\s*(?:to|into)\s*(?:slot\s*|position\s*|spot\s*)?(\d+)/))) return { op: 'move', ch, a: +m[1] - 1, b: +m[2] - 1 };
  if ((m = l.match(/\breplace\s+slice\s*(\d+)\s*with\s*(?:slice\s*)?(\d+)/))) return { op: 'replace', ch, a: +m[1] - 1, b: +m[2] - 1 };
  if ((m = l.match(/\b(?:repeat|double)\s+slice\s*(\d+)/))) return { op: 'repeat', ch, a: +m[1] - 1 };
  if ((m = l.match(/\b(?:reverse|flip)\s+slice\s*(\d+)/))) return { op: 'reverse', ch, a: +m[1] - 1 };
  if ((m = l.match(/\bunmute\s+slice\s*(\d+)/))) return { op: 'unmute', ch, a: +m[1] - 1 };
  if ((m = l.match(/\b(?:mute|silence|kill|cut)\s+slice\s*(\d+)/))) return { op: 'mute', ch, a: +m[1] - 1 };
  if (/\bchop\b/.test(l)) {
    m = l.match(/\b(?:into|in|to)\s+(\d+)/) || l.match(/\b(\d+)\s*(?:slices|pieces|parts|chops)\b/);
    const n = m ? +m[1] : 8;
    return { op: 'chop', ch, n: [2, 4, 8, 16, 32].reduce((b, s) => Math.abs(s - n) < Math.abs(b - n) ? s : b, 8) };
  }
  return null;
}
let lastChopPad = null;
function handleChopEdit(ch, op, a, b) {
  const info = clipInfo(ch), n = slicesOf(ch);
  if (!info) { addLog('JARVIS', `Nothing to edit on ${ch.toUpperCase()}.`, null); return false; }
  if (op === 'reset') return editRestore(ch) || setSlices(ch, 0);
  if (!n) { addLog('JARVIS', `${ch.toUpperCase()} isn't chopped yet — say "chop the ${ch} into 8" or right-click → Chop.`, null); return false; }
  const ok = i => Number.isInteger(i) && i >= 0 && i < n;
  const s0 = i => _toSample(info, _sliceRange(ch, i)[0]);
  const L = Math.floor(info.ab.length / n);
  switch (op) {
    case 'swap':    if (ok(a) && ok(b)) return _install(ch, opSwap(info.ab, s0(a), s0(b), L), `swapped slices ${a + 1} and ${b + 1}`); break;
    case 'move':    if (ok(a) && ok(b)) return _install(ch, opMove(info.ab, s0(a), s0(a) + L, s0(b)), `moved slice ${a + 1} to ${b + 1}`); break;
    case 'replace': if (ok(a) && ok(b)) return _install(ch, opPaste(info.ab, _segment(info.ab, s0(b), s0(b) + L), s0(a)), `slot ${a + 1} now plays slice ${b + 1}`); break;
    case 'repeat':  if (ok(a) && ok(a + 1)) return _install(ch, opPaste(info.ab, _segment(info.ab, s0(a), s0(a) + L), s0(a + 1)), `repeated slice ${a + 1} into ${a + 2}`); break;
    case 'reverse': if (ok(a)) return _install(ch, opReverse(info.ab, s0(a), s0(a) + L), `reversed slice ${a + 1}`); break;
    case 'mute':    if (ok(a)) return _install(ch, opSilence(info.ab, s0(a), s0(a) + L), `muted slice ${a + 1}`); break;
    case 'unmute':  if (ok(a)) {
      const orig = _lineageOf(channelSource[ch].buffer).get();
      return _install(ch, opPaste(info.ab, _segment(orig, s0(a), s0(a) + L), s0(a)), `restored slice ${a + 1}`);
    } break;
    case 'shuffle': {
      const perm = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      return _install(ch, opReorder(info.ab, s0(0), L, perm), `shuffled slices (${perm.map(p => p + 1).join(' ')})`);
    }
  }
  addLog('JARVIS', `Slice numbers go from 1 to ${n} on ${ch.toUpperCase()}.`, null);
  return false;
}
function handleChopCmd(cmd) {
  const fallback = lastChopPad || (typeof lastChannel !== 'undefined' && lastChannel) ||
                   (typeof GEN_PAD !== 'undefined' ? GEN_PAD : 'kick');
  const p = parseChopCmd(cmd, fallback);
  if (!p) {
    addLog('JARVIS', 'Chop: right-click a waveform → Chop, or say "chop the drums into 8", "swap slice 2 and 5", "reverse slice 3", "unchop".', null);
    return false;
  }
  lastChopPad = p.ch;
  if (typeof lastChannel !== 'undefined') lastChannel = p.ch;
  if (p.op === 'chop') return setSlices(p.ch, p.n);
  return handleChopEdit(p.ch, p.op, p.a, p.b);
}

// ── hooks into existing code (no edits to those files) ────────────────────
if (typeof renderAllMarkers === 'function') {
  const _renderAllMarkersBase = renderAllMarkers;
  renderAllMarkers = function (type) {
    _renderAllMarkersBase(type);
    try { drawEditorOverlay(type); } catch (e) { /* overlay is cosmetic */ }
  };
}
if (typeof buildTimeline === 'function') {
  const _buildTimelineBase = buildTimeline;
  buildTimeline = function () {
    _buildTimelineBase();
    if (typeof buildSamplerLane === 'function') buildSamplerLane();
    _syncRuler();
    _drawRulerSel();
  };
}
// Undo/redo: carry clip buffers (by reference), slice markers and sampler state.
if (typeof _captureState === 'function' && typeof _applyState === 'function') {
  const _captureBase = _captureState, _applyBase = _applyState;
  _captureState = function () {
    const s = _captureBase();
    s._clips = {};
    TRACKS.forEach(ch => {
      const src = channelSource[ch];
      if (src && src.mode === 'sample' && src.buffer) s._clips[ch] = { buf: src.buffer, name: src.sampleName, isClip: !!src.isClip };
    });
    s._slices = Object.assign({}, _slices);
    if (typeof samplerCapture === 'function') s._sampler = samplerCapture();
    return s;
  };
  _applyState = function (snap) {
    if (snap && snap._clips) {
      TRACKS.forEach(ch => {
        const r = snap._clips[ch], src = channelSource[ch];
        if (!r || !src || !src.player || src.buffer === r.buf) return;
        src.buffer = r.buf;
        src.player.buffer = r.buf;
        src.sampleName = r.name;
        src.isClip = r.isClip;
        if (typeof updatePadVisuals === 'function') updatePadVisuals(ch);
      });
      Object.keys(_slices).forEach(k => delete _slices[k]);
      Object.assign(_slices, snap._slices || {});
    }
    _applyBase(snap); // re-renders lanes (and our overlay) + reschedules
    if (snap && snap._sampler && typeof samplerRestore === 'function') samplerRestore(snap._sampler);
    if (snap && snap._clips) TRACKS.forEach(ch => { if (typeof syncClipNow === 'function') syncClipNow(ch); });
  };
}

if (typeof document !== 'undefined' && document.getElementById('tracksContainer')) {
  _initEditorToolbar();
  _initEditorMouse();
  window.addEventListener('resize', _syncRuler);
}
