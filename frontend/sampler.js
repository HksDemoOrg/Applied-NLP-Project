// ─────────────────────────────────────────────
// sampler.js — 8-pad MPC-style sampler in its own bottom tab (v0.11)
//
// LOAD   drag a waveform selection onto a pad (editor.js), right-click a
//        waveform → "To sampler 1–8", drop an audio file on a pad, split a
//        drum loop into a kit (kit.js), or "snare like the snare from <song>".
// PLAY   click a pad or press Z X C V B N M , — a re-hit cuts the previous one.
// EDIT   the selected pad: pitch, volume, attack, release, low-pass filter;
//        drag on its waveform to CROP (double-click = full); "Slice" spreads
//        the cropped part over the next pads; send it to a drum pad
//        (KICK/SNARE/HIHAT/CLAP) to program it like the other pads.
// RECORD arm ● REC, press ▶, play pads: hits snap to the grid and loop in the
//        SAMPLER lane under the drums (click a hit there to delete it).
// UNDO   every load / edit / hit is one Ctrl+Z step (editor.js history hooks).
// ─────────────────────────────────────────────

const SAMPLER_KEYS = ['z', 'x', 'c', 'v', 'b', 'n', 'm', ','];
const SAMPLER_COLORS = ['#FF4FD8', '#FF6B6B', '#FFB347', '#E8FF59', '#59FFA0', '#4FD8FF', '#6B8BFF', '#B36BFF'];
const PAD_DEFAULTS = { pitch: 0, vol: 0, attack: 0.002, release: 0.03, cutoff: 20000, start: 0, end: 1 };
const samplerPads = SAMPLER_KEYS.map(() => ({ buffer: null, name: null, player: null, filter: null, ...PAD_DEFAULTS }));
let samplerHits = [];        // [{ t: ref-seconds, pad, v }]
let samplerRec = false;
let samplerMuted = false;
let samplerGain = null;
let samplerSel = 0;          // selected pad in the tab

(function injectSamplerCss() {
  if (typeof document === 'undefined') return;
  const st = document.createElement('style');
  st.id = 'sampler-css';
  st.textContent = `
  .bottom-panel:has(#tab-sampler.active) { height: 250px; }
  #tab-sampler { gap:12px; padding:8px 12px; box-sizing:border-box; }
  .smp-col { display:flex; flex-direction:column; gap:6px; min-width:0; }
  .sampler-grid { display:grid; grid-template-columns:repeat(4,64px); gap:5px; }
  .sampler-pad { position:relative; height:50px; border:1px solid #222; border-radius:5px; background:#0c0c11; cursor:pointer;
                 display:flex; flex-direction:column; justify-content:space-between; padding:4px 5px; box-sizing:border-box;
                 user-select:none; transition:background .06s; overflow:hidden; }
  .sampler-pad .sp-key { font:700 10px 'DM Mono',monospace; color:#555; }
  .sampler-pad .sp-name { font:9px 'DM Mono',monospace; color:#444; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .sampler-pad.loaded .sp-name { color:#bbb; }
  .sampler-pad.loaded { border-color:color-mix(in srgb, var(--pc) 55%, #222); }
  .sampler-pad.loaded .sp-key { color:var(--pc); }
  .sampler-pad.sel { border-color:var(--pc); box-shadow:0 0 0 1px var(--pc) inset; }
  .sampler-pad.hit { background:color-mix(in srgb, var(--pc) 35%, #0c0c11); }
  .sampler-pad.drop-hover { outline:2px solid var(--lime,#cf0); outline-offset:1px; }
  .sampler-ctl { display:flex; gap:5px; }
  .smp-btn { background:var(--card,#111); border:1px solid var(--border,#222); color:#999; font:9px 'DM Mono',monospace;
             letter-spacing:1px; padding:4px 7px; border-radius:4px; cursor:pointer; white-space:nowrap; }
  .smp-btn:hover { border-color:var(--lime,#cf0); color:var(--lime,#cf0); }
  .smp-btn.on { border-color:#ff4444; color:#ff4444; background:rgba(255,68,68,.1); }
  .smp-btn.muted { border-color:#ff4444; color:#ff4444; }
  .smp-hdr { font:10px 'DM Mono',monospace; color:#888; letter-spacing:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .smp-hdr b { color:var(--pc,#ccc); }
  #smpWave { width:100%; height:96px; background:#08080c; border:1px solid #1c1c22; border-radius:4px; cursor:crosshair; display:block; }
  .smp-row { display:flex; gap:4px; flex-wrap:wrap; align-items:center; font:9px 'DM Mono',monospace; color:#555; letter-spacing:1px; }
  .smp-knob { display:grid; grid-template-columns:52px 1fr 54px; align-items:center; gap:6px; font:9px 'DM Mono',monospace; color:#777; letter-spacing:1px; }
  .smp-knob input { width:100%; accent-color:var(--lime,#cf0); }
  .smp-knob span:last-child { color:#ccc; text-align:right; }
  .sp-hint { font:8px 'DM Mono',monospace; color:#444; letter-spacing:1px; }
  .smp-hit { position:absolute; top:6px; bottom:6px; min-width:6px; border-radius:2px; font:700 8px 'DM Mono',monospace;
             color:#000; padding-left:2px; box-sizing:border-box; cursor:pointer; z-index:2; overflow:hidden; }
  .smp-hit:hover { outline:1px solid #fff; }
  .tab-btn.smp-flag { color:#FF4FD8 !important; animation: smpPulse .5s ease-in-out 6 alternate; }
  @keyframes smpPulse { from { text-shadow:none; } to { text-shadow:0 0 8px #FF4FD8; } }
  `;
  document.head.appendChild(st);
})();

// ── audio ─────────────────────────────────────────────────────────────────
function _samplerOut() {
  if (!samplerGain) {
    samplerGain = new Tone.Gain(0.9);
    const dest = (typeof masterBusIn !== 'undefined' && masterBusIn) ? masterBusIn : Tone.getDestination();
    samplerGain.connect(dest);
  }
  return samplerGain;
}
function _applyPadParams(i) {
  const p = samplerPads[i];
  if (!p.player) return;
  p.player.playbackRate = Math.pow(2, p.pitch / 12);
  p.player.volume.value = p.vol;
  p.player.fadeIn = p.attack;
  p.player.fadeOut = p.release;
  if (p.filter) p.filter.frequency.value = p.cutoff;
}
function _rebuildPadPlayer(i) {
  const p = samplerPads[i];
  if (p.player) { try { p.player.stop(); p.player.dispose(); } catch (e) {} p.player = null; }
  if (p.filter) { try { p.filter.dispose(); } catch (e) {} p.filter = null; }
  if (!p.buffer) return;
  p.filter = new Tone.Filter({ type: 'lowpass', frequency: p.cutoff, rolloff: -24 }).connect(_samplerOut());
  p.player = new Tone.Player({ url: p.buffer }).connect(p.filter);
  _applyPadParams(i);
}
function _assignSync(i, ab, name, keepParams) {
  const tone = (ab instanceof Tone.ToneAudioBuffer) ? ab : new Tone.ToneAudioBuffer(ab);
  const p = samplerPads[i];
  p.buffer = tone;
  p.name = name || 'sample';
  if (!keepParams) Object.assign(p, PAD_DEFAULTS);
  _rebuildPadPlayer(i);
}
// ab: AudioBuffer or ToneAudioBuffer. One undo step.
async function samplerAssign(i, ab, name) {
  if (i < 0 || i >= samplerPads.length || !ab) return false;
  if (typeof synthsReady !== 'undefined' && !synthsReady && typeof initSynths === 'function') await initSynths();
  if (typeof pushUndo === 'function') pushUndo();
  _assignSync(i, ab, name);
  samplerSelect(i, false);
  addLog('JARVIS', `Sampler pad ${i + 1} (${SAMPLER_KEYS[i].toUpperCase()}) ← ${samplerPads[i].name} (${samplerPads[i].buffer.duration.toFixed(2)}s)`, null);
  if (typeof emitCode === 'function') emitCode(`// sampler pad ${i + 1} = "${samplerPads[i].name}"`);
  if (typeof showToast === 'function') showToast(`PAD ${i + 1} ← ${samplerPads[i].name}`);
  return true;
}
function samplerFreePad() {
  const i = samplerPads.findIndex(p => !p.buffer);
  return i >= 0 ? i : samplerSel;
}
function samplerClearPad(i) {
  if (!samplerPads[i].buffer) return;
  if (typeof pushUndo === 'function') pushUndo();
  Object.assign(samplerPads[i], { buffer: null, name: null }, PAD_DEFAULTS);
  _rebuildPadPlayer(i);
  renderSamplerPads(); renderPadEditor();
}
// The pad's cropped audio as a new AudioBuffer (optionally reversed).
function samplerCroppedBuffer(i, reverse) {
  const p = samplerPads[i];
  if (!p.buffer) return null;
  const ab = p.buffer.get();
  const s0 = Math.floor(p.start * ab.length), s1 = Math.max(s0 + 1, Math.floor(p.end * ab.length));
  const out = Tone.context.createBuffer(ab.numberOfChannels, s1 - s0, ab.sampleRate);
  for (let c = 0; c < ab.numberOfChannels; c++) {
    const seg = ab.getChannelData(c).slice(s0, s1);
    if (reverse) seg.reverse();
    out.getChannelData(c).set(seg);
  }
  return out;
}
function samplerReversePad(i) {
  const p = samplerPads[i];
  if (!p.buffer) return;
  if (typeof pushUndo === 'function') pushUndo();
  const keep = { pitch: p.pitch, vol: p.vol, attack: p.attack, release: p.release, cutoff: p.cutoff };
  const name = /\(rev\)$/.test(p.name) ? p.name.replace(/ \(rev\)$/, '') : p.name + ' (rev)';
  _assignSync(i, samplerCroppedBuffer(i, true), name);
  Object.assign(p, keep); _applyPadParams(i);
  renderSamplerPads(); renderPadEditor();
}
// Spread the selected pad's cropped audio over n pads starting at that pad.
function samplerSliceToPads(i, n) {
  const p = samplerPads[i];
  if (!p.buffer) return false;
  n = Math.min(n, samplerPads.length - i);
  if (n < 2) { addLog('JARVIS', `Not enough pads after pad ${i + 1} to slice into ${n}.`, null); return false; }
  const src = samplerCroppedBuffer(i, false);
  const L = Math.floor(src.length / n);
  if (typeof pushUndo === 'function') pushUndo();
  const base = p.name.replace(/ \/\d+$/, '');
  for (let k = 0; k < n; k++) {
    const out = Tone.context.createBuffer(src.numberOfChannels, L, src.sampleRate);
    for (let c = 0; c < src.numberOfChannels; c++) out.getChannelData(c).set(src.getChannelData(c).subarray(k * L, (k + 1) * L));
    _assignSync(i + k, out, `${base} /${k + 1}`);
  }
  renderSamplerPads(); renderPadEditor();
  addLog('JARVIS', `Sliced pad ${i + 1} into ${n} pads (${i + 1}–${i + n}).`, null);
  return true;
}
// Put the pad's cropped sound on a drum pad as a one-shot (hit markers, sequencer).
function samplerSendToDrumPad(i, ch) {
  const p = samplerPads[i];
  if (!p.buffer || !TRACKS.includes(ch) || typeof loadSampleFromBuffer !== 'function') return false;
  if (typeof pushUndo === 'function') pushUndo();
  const buf = samplerCroppedBuffer(i, false);
  loadSampleFromBuffer(ch, buf, p.name);
  channelSource[ch].isClip = false; // one-shot drum voice, not a loop clip
  // A leftover single loop trigger at t=0 would make the pad look "programmed".
  if (hitLog[ch] && hitLog[ch].length === 1 && hitT(hitLog[ch][0]) === 0) hitLog[ch].length = 0;
  if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
  addLog('JARVIS', `${ch.toUpperCase()} pad ← "${p.name}" one-shot. Program it like any pad: click the ${ch} lane to add hits, use the SEQUENCER tab, or beatbox.`, null);
  return true;
}

// Pad (cropped) → loop lane L1–L4 (looper.js), looping.
function samplerSendToLoop(i, lane) {
  const p = samplerPads[i];
  if (!p || !p.buffer) { if (typeof showToast === 'function') showToast(`Pad ${i + 1} is empty`); return false; }
  if (typeof looperLoadBuffer !== 'function') { addLog('JARVIS', 'Loop lanes are not available in this version.', null); return false; }
  return looperLoadBuffer(lane, samplerCroppedBuffer(i, false), p.name);
}

function _flashPad(i) {
  const el = document.querySelector(`.sampler-pad[data-idx="${i}"]`);
  if (!el) return;
  el.classList.add('hit');
  setTimeout(() => el.classList.remove('hit'), 90);
}
function samplerTrigger(i, time, v) {
  const p = samplerPads[i];
  if (!p || !p.player || !p.player.loaded) return false;
  const dur = p.buffer.duration;
  const off = p.start * dur, len = Math.max(0.005, (p.end - p.start) * dur);
  try {
    p.player.volume.value = p.vol + (typeof v === 'number' ? 20 * Math.log10(Math.max(0.05, v)) : 0);
    if (time !== undefined) { p.player.stop(time); p.player.start(time, off, len); }
    else { p.player.stop(); p.player.start(undefined, off, len); }
  } catch (e) { try { p.player.start(time); } catch (e2) {} }
  return true;
}

// Live press (mouse / key). Records into the lane when armed and playing.
function samplerPress(i) {
  if (typeof Tone !== 'undefined') Tone.start().catch(() => {});
  samplerSelect(i, true);
  if (!samplerPads[i] || !samplerPads[i].player) { if (typeof showToast === 'function') showToast(`Pad ${i + 1} is empty — drag audio onto it`); return; }
  let playNow = true;
  const playing = typeof isPlaying !== 'undefined' && isPlaying;
  // the main REC (or BEATBOX) take records sampler keys too, playing or not
  const mainTake = typeof isRecording !== 'undefined' && isRecording && !recordingPaused && recordStart;
  if ((samplerRec && playing) || mainTake) {
    const pos = playing ? (Tone.Transport.ticks / (Tone.Transport.PPQ * 2)) % TIMELINE_S
                        : ((Date.now() - recordStart) / 1000) % TIMELINE_S;
    const step = (typeof _gridStep === 'function') ? _gridStep() : 0.125;
    let t = Math.round(pos / step) * step;
    if (t >= TIMELINE_S - 1e-6) t = 0;
    const ahead = ((t - pos) % TIMELINE_S + TIMELINE_S) % TIMELINE_S;
    if (playing && ahead > 0.001 && ahead < step) playNow = false; // the scheduled copy plays it in a moment
    if (typeof pushUndo === 'function') pushUndo();
    samplerHits.push({ t: +t.toFixed(4), pad: i, v: 1 });
    if (typeof scheduleAllHits === 'function') scheduleAllHits();
    renderSamplerLane();
  }
  if (playNow) samplerTrigger(i);
  _flashPad(i);
}
function samplerRemoveHit(idx) {
  if (idx < 0 || idx >= samplerHits.length) return;
  if (typeof pushUndo === 'function') pushUndo();
  samplerHits.splice(idx, 1);
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
  renderSamplerLane();
}
function samplerSetHits(hits) {
  samplerHits = hits.map(h => ({ ...h }));
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
  renderSamplerLane();
}
function samplerClearHits() {
  if (!samplerHits.length) return;
  if (typeof pushUndo === 'function') pushUndo();
  samplerSetHits([]);
}
function samplerToggleRec() {
  samplerRec = !samplerRec;
  document.querySelectorAll('.smp-rec').forEach(b => b.classList.toggle('on', samplerRec));
  if (typeof showToast === 'function') showToast(samplerRec ? 'Sampler REC armed — press ▶ and play pads' : 'Sampler REC off');
}
function samplerToggleMute() {
  samplerMuted = !samplerMuted;
  document.querySelectorAll('.smp-mute').forEach(b => b.classList.toggle('muted', samplerMuted));
}

// Undo/redo support (called from editor.js's history hooks).
const _PAD_KEYS = ['buffer', 'name', 'pitch', 'vol', 'attack', 'release', 'cutoff', 'start', 'end'];
function samplerCapture() {
  return { pads: samplerPads.map(p => Object.fromEntries(_PAD_KEYS.map(k => [k, p[k]]))), hits: samplerHits.map(h => ({ ...h })) };
}
function samplerRestore(s) {
  s.pads.forEach((sp, i) => {
    const p = samplerPads[i];
    const bufChanged = p.buffer !== sp.buffer;
    _PAD_KEYS.forEach(k => { p[k] = sp[k]; });
    if (bufChanged) _rebuildPadPlayer(i); else _applyPadParams(i);
  });
  samplerHits = s.hits.map(h => ({ ...h }));
  renderSamplerPads(); renderPadEditor(); renderSamplerLane();
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
}

// ── UI: SAMPLER tab ───────────────────────────────────────────────────────
const _KNOBS = [
  { k: 'pitch',   label: 'PITCH',   min: -24, max: 24, step: 1,  toUi: v => v,                    fromUi: v => v,                    fmt: v => `${v > 0 ? '+' : ''}${v} st` },
  { k: 'vol',     label: 'VOLUME',  min: -30, max: 6,  step: 0.5, toUi: v => v,                   fromUi: v => v,                    fmt: v => `${v} dB` },
  { k: 'attack',  label: 'ATTACK',  min: 0,   max: 100, step: 1, toUi: v => Math.round(Math.sqrt(v / 0.5) * 100), fromUi: u => +(0.5 * (u / 100) ** 2).toFixed(4), fmt: v => `${Math.round(v * 1000)} ms` },
  { k: 'release', label: 'RELEASE', min: 0,   max: 100, step: 1, toUi: v => Math.round(Math.sqrt(v / 2) * 100),   fromUi: u => +Math.max(0.005, 2 * (u / 100) ** 2).toFixed(4), fmt: v => `${Math.round(v * 1000)} ms` },
  { k: 'cutoff',  label: 'FILTER',  min: 0,   max: 100, step: 1, toUi: v => Math.round(Math.log(v / 80) / Math.log(20000 / 80) * 100), fromUi: u => Math.round(80 * Math.pow(20000 / 80, u / 100)), fmt: v => v >= 19900 ? 'open' : `${v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v} Hz` },
];
function buildSamplerTab() {
  if (document.getElementById('tab-sampler')) return;
  const bar = document.querySelector('.bottom-panel .tab-bar');
  const panel = document.querySelector('.bottom-panel');
  if (!bar || !panel) return;
  const btn = document.createElement('button');
  btn.className = 'tab-btn';
  btn.id = 'samplerTabBtn';
  btn.textContent = '▣ Sampler';
  btn.onclick = () => { switchTab('sampler', btn); renderPadEditor(); };
  bar.appendChild(btn);

  const tab = document.createElement('div');
  tab.className = 'panel-content';
  tab.id = 'tab-sampler';
  tab.innerHTML = `
    <div class="smp-col" style="flex:0 0 auto">
      <div class="sampler-grid">${SAMPLER_KEYS.map((k, i) => `
        <div class="sampler-pad" data-idx="${i}" style="--pc:${SAMPLER_COLORS[i]}" title="Pad ${i + 1} — key ${k.toUpperCase()}. Click = play + select. Drop a waveform selection or audio file here. Right-click for options.">
          <div class="sp-key">${k === ',' ? ',' : k.toUpperCase()} <span style="color:#333">${i + 1}</span></div>
          <div class="sp-name">empty</div>
        </div>`).join('')}
      </div>
      <div class="sampler-ctl">
        <button class="smp-btn smp-rec" title="Arm, press ▶, play pads: hits loop in the SAMPLER lane" onclick="samplerToggleRec();this.blur()">● REC</button>
        <button class="smp-btn smp-mute" title="Mute the sampler lane" onclick="samplerToggleMute();this.blur()">MUTE</button>
        <button class="smp-btn" title="Delete all recorded sampler hits (undoable)" onclick="samplerClearHits();this.blur()">CLEAR HITS</button>
      </div>
      <div class="sp-hint">keys Z X C V B N M , · drop audio on a pad</div>
    </div>
    <div class="smp-col" style="flex:1 1 auto">
      <div class="smp-hdr" id="smpHdr">PAD 1</div>
      <canvas id="smpWave" width="900" height="192" title="Drag to crop · double-click = full sample"></canvas>
      <div class="smp-row">
        <button class="smp-btn" onclick="samplerTrigger(samplerSel)">▶ PLAY</button>
        <button class="smp-btn" onclick="samplerReversePad(samplerSel)">⇆ REVERSE</button>
        <button class="smp-btn" onclick="samplerResetCrop(samplerSel)">FULL</button>
        <span style="margin-left:6px">SLICE →</span>${[2, 4, 8].map(n => `<button class="smp-btn" data-slice="${n}" onclick="samplerSliceToPads(samplerSel, ${n})">${n}</button>`).join('')}
        <span style="margin-left:6px">SEND →</span>${TRACKS.map(t => `<button class="smp-btn" data-send="${t}" onclick="samplerSendToDrumPad(samplerSel, '${t}')">${t.toUpperCase()}</button>`).join('')}<span style="margin-left:6px">LOOP →</span>${[0, 1, 2, 3].map(n => `<button class="smp-btn" data-send-loop="${n}" title="Loop this pad on loop lane ${n + 1}" onclick="samplerSendToLoop(samplerSel, ${n})">L${n + 1}</button>`).join('')}
        <button class="smp-btn" style="margin-left:auto" onclick="samplerClearPad(samplerSel)">CLEAR PAD</button>
      </div>
    </div>
    <div class="smp-col" style="flex:0 0 260px; justify-content:center">
      ${_KNOBS.map(o => `<label class="smp-knob"><span>${o.label}</span>
        <input type="range" id="smpK-${o.k}" min="${o.min}" max="${o.max}" step="${o.step}">
        <span id="smpV-${o.k}"></span></label>`).join('')}
    </div>`;
  panel.appendChild(tab);

  tab.querySelectorAll('.sampler-pad').forEach(el => {
    const i = parseInt(el.dataset.idx, 10);
    el.addEventListener('pointerdown', e => { if (e.button === 0) samplerPress(i); });
    el.addEventListener('contextmenu', e => {
      e.preventDefault();
      samplerSelect(i, false);
      if (typeof _showMenu !== 'function') return;
      const p = samplerPads[i];
      _showMenu(e.clientX, e.clientY, [
        { header: `PAD ${i + 1} (${SAMPLER_KEYS[i].toUpperCase()}) · ${p.name || 'empty'}` },
        { label: 'Play', act: 'play', disabled: !p.buffer, fn: () => samplerTrigger(i) },
        { label: 'Reverse', act: 'reverse', disabled: !p.buffer, fn: () => samplerReversePad(i) },
        { label: 'Paste copied audio here', act: 'paste', disabled: !(typeof edClipboard !== 'undefined' && edClipboard),
          fn: () => samplerAssign(i, edClipboard.ab, edClipboard.name) },
        { row: 'Send to', buttons: TRACKS.map(t => ({ label: t.toUpperCase(), act: `send-${t}`, fn: () => samplerSendToDrumPad(i, t) })) },
        { label: 'Clear pad', act: 'clear', disabled: !p.buffer, fn: () => samplerClearPad(i) },
      ]);
    });
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drop-hover'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop-hover'));
    el.addEventListener('drop', async e => {
      e.preventDefault(); e.stopPropagation();
      el.classList.remove('drop-hover');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      try {
        const ab = await Tone.context.decodeAudioData(await f.arrayBuffer());
        samplerAssign(i, ab, f.name.replace(/\.[^.]+$/, ''));
      } catch (err) { addLog('JARVIS', `Could not load ${f.name}: ${err.message}`, null); }
    });
  });

  _KNOBS.forEach(o => {
    const inp = document.getElementById(`smpK-${o.k}`);
    inp.addEventListener('pointerdown', () => { if (typeof pushUndo === 'function') pushUndo(); });
    inp.addEventListener('keydown', () => { if (typeof pushUndo === 'function') pushUndo(); });
    inp.addEventListener('change', () => inp.blur()); // give keys back to the pads
    inp.addEventListener('input', () => {
      const p = samplerPads[samplerSel];
      p[o.k] = o.fromUi(parseFloat(inp.value));
      document.getElementById(`smpV-${o.k}`).textContent = o.fmt(p[o.k]);
      _applyPadParams(samplerSel);
    });
  });
  _initCropCanvas();
  renderSamplerPads();
  renderPadEditor();
}
// Pulse the tab button instead of switching (switching would hide the command box).
function flagSamplerTab() {
  const b = document.getElementById('samplerTabBtn');
  if (!b || b.classList.contains('active')) return;
  b.classList.add('smp-flag');
  setTimeout(() => b.classList.remove('smp-flag'), 4000);
}
function showSamplerTab() {
  const b = document.getElementById('samplerTabBtn');
  if (b && !b.classList.contains('active')) b.click();
}
function samplerSelect(i, fromPress) {
  if (i < 0 || i >= samplerPads.length) return;
  const changed = samplerSel !== i;
  samplerSel = i;
  if (changed || !fromPress) { renderSamplerPads(); renderPadEditor(); }
}
function renderSamplerPads() {
  document.querySelectorAll('.sampler-pad').forEach(el => {
    const i = parseInt(el.dataset.idx, 10), p = samplerPads[i];
    el.classList.toggle('loaded', !!p.buffer);
    el.classList.toggle('sel', i === samplerSel);
    const n = el.querySelector('.sp-name');
    if (n) { n.textContent = p.buffer ? p.name : 'empty'; n.title = p.name || ''; }
  });
}
function renderPadEditor() {
  const i = samplerSel, p = samplerPads[i];
  const hdr = document.getElementById('smpHdr');
  if (!hdr) return;
  hdr.style.setProperty('--pc', SAMPLER_COLORS[i]);
  hdr.innerHTML = `<b>PAD ${i + 1}</b> · KEY ${SAMPLER_KEYS[i].toUpperCase()} · ${p.buffer
    ? `${p.name} · ${(p.buffer.duration * (p.end - p.start)).toFixed(2)}s of ${p.buffer.duration.toFixed(2)}s`
    : 'empty — drag a waveform selection here, drop a file, or right-click drums → Split into kit'}`;
  _KNOBS.forEach(o => {
    const inp = document.getElementById(`smpK-${o.k}`);
    if (!inp) return;
    inp.value = o.toUi(p[o.k]);
    inp.disabled = !p.buffer;
    document.getElementById(`smpV-${o.k}`).textContent = o.fmt(p[o.k]);
  });
  _drawCropCanvas();
}

// ── crop canvas ───────────────────────────────────────────────────────────
function _drawCropCanvas() {
  const cv = document.getElementById('smpWave');
  if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const p = samplerPads[samplerSel];
  if (!p.buffer) {
    g.fillStyle = '#333'; g.font = '20px DM Mono, monospace'; g.fillText('empty pad', 16, H / 2 + 6);
    return;
  }
  const d = p.buffer.get().getChannelData(0), step = Math.max(1, Math.floor(d.length / W));
  g.strokeStyle = SAMPLER_COLORS[samplerSel]; g.beginPath();
  for (let x = 0; x < W; x++) {
    let mn = 1, mx = -1;
    for (let k = 0; k < step; k++) { const v = d[x * step + k]; if (v === undefined) break; if (v < mn) mn = v; if (v > mx) mx = v; }
    g.moveTo(x + 0.5, (1 - (mx + 1) / 2) * H); g.lineTo(x + 0.5, (1 - (mn + 1) / 2) * H);
  }
  g.stroke();
  // dim everything outside the crop
  g.fillStyle = 'rgba(0,0,0,0.65)';
  g.fillRect(0, 0, p.start * W, H);
  g.fillRect(p.end * W, 0, W - p.end * W, H);
  g.fillStyle = '#CCFF00';
  g.fillRect(p.start * W - 1, 0, 3, H);
  g.fillRect(p.end * W - 2, 0, 3, H);
}
function samplerResetCrop(i) {
  const p = samplerPads[i];
  if (!p.buffer || (p.start === 0 && p.end === 1)) return;
  if (typeof pushUndo === 'function') pushUndo();
  p.start = 0; p.end = 1;
  renderPadEditor();
}
function _initCropCanvas() {
  const cv = document.getElementById('smpWave');
  let drag = null;
  const frac = e => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  cv.addEventListener('mousedown', e => {
    const p = samplerPads[samplerSel];
    if (!p.buffer || e.button !== 0) return;
    e.preventDefault();
    const f = frac(e), tol = 8 / cv.getBoundingClientRect().width;
    if (typeof pushUndo === 'function') pushUndo();
    if (Math.abs(f - p.start) < tol) drag = { mode: 'start' };
    else if (Math.abs(f - p.end) < tol) drag = { mode: 'end' };
    else drag = { mode: 'new', a: f };
  });
  window.addEventListener('mousemove', e => {
    if (!drag) return;
    const p = samplerPads[samplerSel], f = frac(e), minW = 0.005;
    if (drag.mode === 'start') p.start = Math.min(f, p.end - minW);
    else if (drag.mode === 'end') p.end = Math.max(f, p.start + minW);
    else { p.start = Math.min(drag.a, f); p.end = Math.max(drag.a, f, p.start + minW); }
    renderPadEditor();
  });
  window.addEventListener('mouseup', () => {
    if (!drag) return;
    const p = samplerPads[samplerSel];
    if (drag.mode === 'new' && p.end - p.start < 0.01) { p.start = 0; p.end = 1; renderPadEditor(); }
    drag = null;
    samplerTrigger(samplerSel); // audition the new crop
  });
  cv.addEventListener('dblclick', () => samplerResetCrop(samplerSel));
}

// ── UI: SAMPLER lane in the timeline ──────────────────────────────────────
function buildSamplerLane() {
  const container = document.getElementById('tracksContainer');
  if (!container || document.getElementById('track-sampler')) return;
  const row = document.createElement('div');
  row.className = 'track-row sampler-row';
  row.id = 'track-sampler';
  row.innerHTML = `
    <div class="track-info">
      <div class="track-color-bar" style="background:${SAMPLER_COLORS[0]}"></div>
      <div>
        <div class="track-name">SAMPLER</div>
        <div class="track-type">PADS · Z–,</div>
      </div>
      <button class="track-mute smp-mute${samplerMuted ? ' muted' : ''}" onclick="samplerToggleMute();this.blur()" title="Mute sampler lane">M</button>
    </div>
    <div class="track-clips" id="smp-clips" title="Sampler hits — open the SAMPLER tab below to edit pads"></div>`;
  const clap = document.getElementById('track-clap');
  if (clap && clap.nextSibling) container.insertBefore(row, clap.nextSibling); else container.appendChild(row);
  row.querySelector('#smp-clips').addEventListener('click', e => { e.stopPropagation(); showSamplerTab(); });
  renderSamplerLane();
}
function renderSamplerLane() {
  const lane = document.getElementById('smp-clips');
  if (!lane) return;
  lane.innerHTML = '';
  samplerHits.forEach((h, idx) => {
    const p = samplerPads[h.pad];
    const durRef = p && p.buffer ? p.buffer.duration * (p.end - p.start) * bpm / 120 : 0.125;
    const d = document.createElement('div');
    d.className = 'smp-hit';
    d.style.left = `${(h.t / TIMELINE_S) * 100}%`;
    d.style.width = `${Math.min(100 - (h.t / TIMELINE_S) * 100, Math.max(0.4, (durRef / TIMELINE_S) * 100))}%`;
    d.style.background = SAMPLER_COLORS[h.pad] + 'cc';
    d.style.opacity = 0.45 + 0.55 * (h.v == null ? 1 : h.v);
    d.textContent = h.pad + 1;
    d.title = `pad ${h.pad + 1} at ${(h.t + 1).toFixed(2)} — click to delete`;
    d.addEventListener('click', e => { e.stopPropagation(); samplerRemoveHit(idx); });
    lane.appendChild(d);
  });
}

// ── hooks: scheduling, stop, clear, keys ──────────────────────────────────
if (typeof scheduleAllHits === 'function') {
  const _scheduleBase = scheduleAllHits;
  scheduleAllHits = function () {
    _scheduleBase();
    const ticksPerRefSec = Tone.Transport.PPQ * 2; // reference 120 BPM
    samplerHits.forEach(h => {
      const id = Tone.Transport.schedule(time => {
        if (samplerMuted) return;
        samplerTrigger(h.pad, time, h.v);
        Tone.getDraw().schedule(() => _flashPad(h.pad), time);
      }, `${Math.round(h.t * ticksPerRefSec)}i`);
      if (typeof scheduledHitIds !== 'undefined') scheduledHitIds.push(id);
    });
  };
}
if (typeof stopPlayback === 'function') {
  const _stopBase = stopPlayback;
  stopPlayback = function () {
    _stopBase();
    samplerPads.forEach(p => { if (p.player) { try { p.player.stop(); } catch (e) {} } });
  };
}
if (typeof clearSession === 'function') {
  const _clearBase = clearSession;
  clearSession = function () {
    const r = _clearBase.apply(this, arguments);
    samplerHits = [];
    renderSamplerLane();
    return r;
  };
}
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', e => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const i = SAMPLER_KEYS.indexOf(e.key.toLowerCase());
    if (i < 0) return;
    e.preventDefault();
    samplerPress(i);
  });
  if (document.querySelector('.bottom-panel .tab-bar')) buildSamplerTab();
}
