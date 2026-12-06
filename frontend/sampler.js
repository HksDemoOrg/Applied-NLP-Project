// ─────────────────────────────────────────────
// sampler.js — 8-pad MPC-style sampler (v0.10)
//
// LOAD   drag a selection from any waveform onto a pad (editor.js), right-click
//        a waveform → "To sampler 1–8", or drop an audio file from your desktop.
// PLAY   click a pad or press Z X C V B N M , (one key per pad). A pad re-hit
//        cuts its previous hit (mono per pad, like an MPC).
// RECORD arm ● REC, press ▶, play pads: hits are quantised to the toolbar grid
//        and loop in the SAMPLER lane under the drums. Click a hit in the lane
//        to delete it. Every load / hit / clear is one Ctrl+Z step.
// ─────────────────────────────────────────────

const SAMPLER_KEYS = ['z', 'x', 'c', 'v', 'b', 'n', 'm', ','];
const SAMPLER_COLORS = ['#FF4FD8', '#FF6B6B', '#FFB347', '#E8FF59', '#59FFA0', '#4FD8FF', '#6B8BFF', '#B36BFF'];
const samplerPads = SAMPLER_KEYS.map(() => ({ buffer: null, name: null, player: null }));
let samplerHits = [];        // [{ t: ref-seconds, pad, v }]
let samplerRec = false;
let samplerMuted = false;
let samplerGain = null;

(function injectSamplerCss() {
  if (typeof document === 'undefined') return;
  const st = document.createElement('style');
  st.id = 'sampler-css';
  st.textContent = `
  .sampler-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
  .sampler-pad { position:relative; height:46px; border:1px solid #222; border-radius:5px; background:#0c0c11; cursor:pointer;
                 display:flex; flex-direction:column; justify-content:space-between; padding:4px 5px; box-sizing:border-box;
                 user-select:none; transition:background .06s; overflow:hidden; }
  .sampler-pad .sp-key { font:700 10px 'DM Mono',monospace; color:#555; }
  .sampler-pad .sp-name { font:9px 'DM Mono',monospace; color:#444; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .sampler-pad.loaded .sp-name { color:#bbb; }
  .sampler-pad.loaded { border-color:var(--pc); }
  .sampler-pad.loaded .sp-key { color:var(--pc); }
  .sampler-pad.hit { background:color-mix(in srgb, var(--pc) 35%, #0c0c11); }
  .sampler-pad.drop-hover { outline:2px solid var(--lime,#cf0); outline-offset:1px; }
  .sampler-ctl { display:flex; gap:5px; margin-top:6px; }
  .sampler-ctl button { flex:1; background:var(--card,#111); border:1px solid var(--border,#222); color:#999; font:9px 'DM Mono',monospace;
                        letter-spacing:1px; padding:4px 0; border-radius:4px; cursor:pointer; }
  .sampler-ctl button.on { border-color:#ff4444; color:#ff4444; background:rgba(255,68,68,.1); }
  .sampler-ctl button.muted { border-color:#ff4444; color:#ff4444; }
  .sp-hint { font:8px 'DM Mono',monospace; color:#333; letter-spacing:1px; margin-top:5px; }
  .smp-hit { position:absolute; top:6px; bottom:6px; min-width:6px; border-radius:2px; font:700 8px 'DM Mono',monospace;
             color:#000; padding-left:2px; box-sizing:border-box; cursor:pointer; z-index:2; overflow:hidden; }
  .smp-hit:hover { outline:1px solid #fff; }
  `;
  document.head.appendChild(st);
})();

function _samplerOut() {
  if (!samplerGain) {
    samplerGain = new Tone.Gain(0.9);
    const dest = (typeof masterBusIn !== 'undefined' && masterBusIn) ? masterBusIn : Tone.getDestination();
    samplerGain.connect(dest);
  }
  return samplerGain;
}
function _rebuildPadPlayer(i) {
  const p = samplerPads[i];
  if (p.player) { try { p.player.stop(); p.player.dispose(); } catch (e) {} p.player = null; }
  if (p.buffer) p.player = new Tone.Player({ url: p.buffer, fadeOut: 0.005 }).connect(_samplerOut());
}

// ab: AudioBuffer or ToneAudioBuffer. Returns a promise (synths may need init).
async function samplerAssign(i, ab, name) {
  if (i < 0 || i >= samplerPads.length || !ab) return false;
  if (typeof synthsReady !== 'undefined' && !synthsReady && typeof initSynths === 'function') await initSynths();
  if (typeof pushUndo === 'function') pushUndo();
  const tone = (ab instanceof Tone.ToneAudioBuffer) ? ab : new Tone.ToneAudioBuffer(ab);
  samplerPads[i].buffer = tone;
  samplerPads[i].name = name || 'sample';
  _rebuildPadPlayer(i);
  renderSamplerPads();
  addLog('JARVIS', `Sampler pad ${i + 1} (${SAMPLER_KEYS[i].toUpperCase()}) ← ${samplerPads[i].name} (${tone.duration.toFixed(2)}s)`, null);
  if (typeof emitCode === 'function') emitCode(`// sampler pad ${i + 1} = "${samplerPads[i].name}"`);
  if (typeof showToast === 'function') showToast(`PAD ${i + 1} ← ${samplerPads[i].name}`);
  return true;
}
function samplerClearPad(i) {
  if (!samplerPads[i].buffer) return;
  if (typeof pushUndo === 'function') pushUndo();
  samplerPads[i].buffer = null; samplerPads[i].name = null;
  _rebuildPadPlayer(i);
  renderSamplerPads();
}
function samplerReversePad(i) {
  const p = samplerPads[i];
  if (!p.buffer) return;
  const ab = p.buffer.get();
  const out = Tone.context.createBuffer(ab.numberOfChannels, ab.length, ab.sampleRate);
  for (let c = 0; c < ab.numberOfChannels; c++) out.getChannelData(c).set(ab.getChannelData(c).slice().reverse());
  samplerAssign(i, out, (p.name || '').replace(/ \(rev\)$/, '') + (/ \(rev\)$/.test(p.name || '') ? '' : ' (rev)'));
}

function _flashPad(i) {
  const el = document.querySelector(`.sampler-pad[data-idx="${i}"]`);
  if (!el) return;
  el.classList.add('hit');
  setTimeout(() => el.classList.remove('hit'), 90);
}
function samplerTrigger(i, time) {
  const p = samplerPads[i];
  if (!p || !p.player || !p.player.loaded) return false;
  try {
    if (time !== undefined) { p.player.stop(time); p.player.start(time); }
    else { p.player.stop(); p.player.start(); }
  } catch (e) { try { p.player.start(time); } catch (e2) {} }
  return true;
}

// Live press (mouse / key). Records into the lane when armed and playing.
function samplerPress(i) {
  if (typeof Tone !== 'undefined') Tone.start().catch(() => {});
  if (!samplerPads[i] || !samplerPads[i].player) { if (typeof showToast === 'function') showToast(`Pad ${i + 1} is empty — drag audio onto it`); return; }
  let playNow = true;
  if (samplerRec && typeof isPlaying !== 'undefined' && isPlaying) {
    const pos = (Tone.Transport.ticks / (Tone.Transport.PPQ * 2)) % TIMELINE_S;
    const step = (typeof _gridStep === 'function') ? _gridStep() : 0.125;
    let t = Math.round(pos / step) * step;
    if (t >= TIMELINE_S - 1e-6) t = 0;
    const ahead = ((t - pos) % TIMELINE_S + TIMELINE_S) % TIMELINE_S;
    if (ahead > 0.001 && ahead < step) playNow = false; // the scheduled copy plays it in a moment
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
function samplerClearHits() {
  if (!samplerHits.length) return;
  if (typeof pushUndo === 'function') pushUndo();
  samplerHits = [];
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
  renderSamplerLane();
}
function samplerToggleRec() {
  samplerRec = !samplerRec;
  const b = document.getElementById('smpRecBtn');
  if (b) b.classList.toggle('on', samplerRec);
  if (typeof showToast === 'function') showToast(samplerRec ? 'Sampler REC armed — press ▶ and play pads' : 'Sampler REC off');
}
function samplerToggleMute() {
  samplerMuted = !samplerMuted;
  document.querySelectorAll('.smp-mute').forEach(b => b.classList.toggle('muted', samplerMuted));
}

// Undo/redo support (called from editor.js's history hooks).
function samplerCapture() {
  return { pads: samplerPads.map(p => ({ buffer: p.buffer, name: p.name })), hits: samplerHits.map(h => ({ ...h })) };
}
function samplerRestore(s) {
  s.pads.forEach((sp, i) => {
    if (samplerPads[i].buffer !== sp.buffer) {
      samplerPads[i].buffer = sp.buffer; samplerPads[i].name = sp.name;
      _rebuildPadPlayer(i);
    }
  });
  samplerHits = s.hits.map(h => ({ ...h }));
  renderSamplerPads();
  renderSamplerLane();
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
}

// ── UI: pad panel ─────────────────────────────────────────────────────────
function buildSamplerPanel() {
  if (document.getElementById('samplerPanel')) return;
  const anchor = document.getElementById('padKick');
  const after = anchor && anchor.closest('.panel-section');
  if (!after) return;
  const sec = document.createElement('div');
  sec.className = 'panel-section';
  sec.id = 'samplerPanel';
  sec.innerHTML = `
    <div class="panel-label">Sampler <span style="color:#333;font-size:8px;letter-spacing:1px;">(Z X C V B N M ,)</span></div>
    <div class="sampler-grid">${SAMPLER_KEYS.map((k, i) => `
      <div class="sampler-pad" data-idx="${i}" style="--pc:${SAMPLER_COLORS[i]}" title="Pad ${i + 1} — key ${k.toUpperCase()}. Drop a waveform selection or an audio file here. Right-click for options.">
        <div class="sp-key">${k === ',' ? ',' : k.toUpperCase()} <span style="color:#333">${i + 1}</span></div>
        <div class="sp-name">empty</div>
      </div>`).join('')}
    </div>
    <div class="sampler-ctl">
      <button id="smpRecBtn" title="Arm, press ▶, play pads: hits loop in the SAMPLER lane" onclick="samplerToggleRec();this.blur()">● REC</button>
      <button class="smp-mute" title="Mute the sampler lane" onclick="samplerToggleMute();this.blur()">MUTE</button>
      <button title="Delete all recorded sampler hits (undoable)" onclick="samplerClearHits();this.blur()">CLEAR</button>
    </div>
    <div class="sp-hint">drag a waveform selection or audio file onto a pad</div>`;
  after.parentNode.insertBefore(sec, after.nextSibling);

  sec.querySelectorAll('.sampler-pad').forEach(el => {
    const i = parseInt(el.dataset.idx, 10);
    el.addEventListener('pointerdown', e => { if (e.button === 0) samplerPress(i); });
    el.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (typeof _showMenu !== 'function') return;
      const p = samplerPads[i];
      _showMenu(e.clientX, e.clientY, [
        { header: `PAD ${i + 1} (${SAMPLER_KEYS[i].toUpperCase()}) · ${p.name || 'empty'}` },
        { label: 'Play', act: 'play', disabled: !p.buffer, fn: () => samplerTrigger(i) },
        { label: 'Reverse', act: 'reverse', disabled: !p.buffer, fn: () => samplerReversePad(i) },
        { label: 'Paste copied audio here', act: 'paste', disabled: !(typeof edClipboard !== 'undefined' && edClipboard),
          fn: () => samplerAssign(i, edClipboard.ab, edClipboard.name) },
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
  renderSamplerPads();
}
function renderSamplerPads() {
  document.querySelectorAll('.sampler-pad').forEach(el => {
    const p = samplerPads[parseInt(el.dataset.idx, 10)];
    el.classList.toggle('loaded', !!p.buffer);
    const n = el.querySelector('.sp-name');
    if (n) { n.textContent = p.buffer ? p.name : 'empty'; n.title = p.name || ''; }
  });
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
    <div class="track-clips" id="smp-clips"></div>`;
  const clap = document.getElementById('track-clap');
  if (clap && clap.nextSibling) container.insertBefore(row, clap.nextSibling); else container.appendChild(row);
  row.querySelector('#smp-clips').addEventListener('click', e => e.stopPropagation());
  renderSamplerLane();
}
function renderSamplerLane() {
  const lane = document.getElementById('smp-clips');
  if (!lane) return;
  lane.innerHTML = '';
  samplerHits.forEach((h, idx) => {
    const p = samplerPads[h.pad];
    const durRef = p && p.buffer ? p.buffer.duration * bpm / 120 : 0.125;
    const d = document.createElement('div');
    d.className = 'smp-hit';
    d.style.left = `${(h.t / TIMELINE_S) * 100}%`;
    d.style.width = `${Math.min(100 - (h.t / TIMELINE_S) * 100, Math.max(0.4, (durRef / TIMELINE_S) * 100))}%`;
    d.style.background = SAMPLER_COLORS[h.pad] + 'cc';
    d.textContent = h.pad + 1;
    d.title = `pad ${h.pad + 1} at bar ${(h.t / 2 + 1).toFixed(2)} — click to delete`;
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
        samplerTrigger(h.pad, time);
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
  if (document.getElementById('padKick')) buildSamplerPanel();
}
