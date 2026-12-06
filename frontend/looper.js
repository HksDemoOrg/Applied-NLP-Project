// ─────────────────────────────────────────────
// looper.js — v0.9.2: 4 mic loop lanes (free-running input channels)
//
// WHAT THIS IS
//   Four looper lanes (LOOP 1–4) rendered in the timeline BELOW the drum
//   tracks, behaving like DAW input channels: a live INPUT METER bounces as
//   soon as the mic is open, a rolling waveform draws while recording, and
//   each lane has its own fader (L1–L4 in the Volume panel). Recording is
//   press-to-press and the take loops immediately at exactly the recorded
//   length — classic looper-pedal workflow.
//
//   They are INDEPENDENT of the beat/transport by design: recording starts
//   the moment you press ● (no downbeat quantize, no "press ▶ first"), the
//   loop plays continuously regardless of the drum transport's play/stop
//   state, and BPM changes don't touch it. If you want a loop in time with
//   the beat, record while the beat plays and press on the "1" — your press
//   timing IS the sync (and it self-compensates output latency, since you
//   press on what you hear).
//
// CAPTURE RUNS ON ITS OWN NATIVE AudioContext (important!)
//   Tone 14 wraps its context in the standardized-audio-context shim;
//   `Tone.context.rawContext` is NOT a native AudioContext. The global
//   AudioWorkletNode constructor rejects it and the shim has no
//   createScriptProcessor — capturing "through Tone" silently records
//   nothing. So, exactly like the beatbox mic in audio.js, the looper opens
//   a dedicated native AudioContext (_looperCtx) for capture. All record
//   timestamps live on that context's clock; the finished AudioBuffer is
//   plain data and plays fine on Tone's context (Tone.Player resamples if
//   the rates ever differ).
//
// INPUT-ONLY BY CONSTRUCTION (the core requirement)
//   The capture graph reads ONLY a getUserMedia mic stream — there is no
//   loopback/system-audio source anywhere, so the playing mix cannot enter
//   the recording via software. The remaining path is ACOUSTIC bleed
//   (speakers → mic), which two things address:
//     1. echoCancellation: true — Chrome's AEC uses the machine's own
//        playback as the cancellation reference, so the playing mix is
//        subtracted from the mic signal.
//     2. Headphones make bleed physically impossible (lane tooltip says so).
//   noiseSuppression/autoGainControl are OFF: both mangle musical dynamics.
//   The mic is NEVER connected to any speaker path — the capture tap ends in
//   a 0-gain node (needed only to keep the graph pulling samples), so there
//   is no monitoring output and no feedback risk.
//
// TIMING
//   The take window is [press + comp, release + comp): press-to-press sets
//   the loop length; comp (~30ms, override via setLooperLatencyMs) shifts
//   the whole window later to absorb mic input latency, so an onset sung
//   right on the press isn't clipped.
//
// CPU RULE (from the live-FX suite): loop lanes add NO always-on FX — each
//   is player → gain → masterBusIn. The meter is one peak per PCM batch and
//   a 20 Hz DOM tick; the rolling record-waveform draws one column per batch.
//
// LIMITATIONS (documented, deliberate):
//   - Takes live outside undo/save/load (audio buffers don't snapshot).
//   - No time-stretch: a take keeps its recorded tempo forever.
//   - Master ▶/⏸ does NOT stop loop lanes (independence); the topbar ⏹
//     CLEAR wipes them with the rest of the session.
// ─────────────────────────────────────────────

const LOOPER_TRACK_COUNT = 4;
const LOOPER_MIN_TAKE_S = 0.25; // shorter = a misclick, discard
const LOOPER_MAX_TAKE_S = 60;   // auto-stop a forgotten take (~11 MB of PCM)
const LOOPER_COLOR = '#00D4FF'; // lane accent — distinct from all drum colors

// Per-lane state machine:
//   'empty' → (press) 'mic' (permission/ctx spin-up) → 'recording'
//   → (press) 'closing' → (finalize) 'playing' ↔ (mute) 'muted';
//   clear → 'empty'. Only one lane records at a time (_looperRecTrack).
const looperTracks = [];
for (let i = 0; i < LOOPER_TRACK_COUNT; i++) {
  looperTracks.push({
    state: 'empty',
    player: null,     // Tone.Player (loop=true) once a take exists
    gain: null,       // Tone.Gain → masterBusIn (mute = gain 0, player keeps running)
    buffer: null,     // the take's AudioBuffer (kept for the lane waveform)
    durSec: 0,        // take length = press-to-press seconds
    vol: 80,          // channel fader value 0-100 (L1-L4 sliders, Volume panel)
    _recStart: 0,     // capture-clock time of the record press
    _recEnd: 0,       // capture-clock time of the stop press
    _timers: [],      // pending setTimeout ids (auto-stop + finalize)
  });
}
let _looperRecTrack = -1; // index of the lane currently in mic/recording/closing

// ── capture plumbing ─────────────────────────────────────────────────────
let _looperCtx = null;      // dedicated NATIVE AudioContext (see header note)
let _looperStream = null;   // the getUserMedia mic stream (kept across takes)
let _looperSrc = null;      // MediaStreamSource on _looperCtx
let _looperTap = null;      // AudioWorkletNode or ScriptProcessorNode
let _looperZero = null;     // 0-gain sink that keeps the tap pulling samples
let _capOn = false;         // gate: collect chunks for a take only while true
let _capChunks = [];        // [{t0: capCtxTimeOfFirstSample, data: Float32Array}]
let _looperCompOverrideMs = null; // setLooperLatencyMs() override
let _looperMeterPeak = 0;   // decaying input peak for the lane meters
let _looperMeterTimer = null;

function _looperLog(msg) { if (typeof addLog === 'function') addLog('JARVIS', msg, null); }
function _looperToast(msg) { if (typeof showToast === 'function') showToast(msg); }

// Capture-clock "now". Falls back to Tone's clock before the mic exists
// (only reachable in tests — real takes always run on _looperCtx).
function _looperNow() {
  if (_looperCtx) return _looperCtx.currentTime;
  return (typeof Tone !== 'undefined') ? Tone.now() : 0;
}

// ── pure helpers (exercised directly by tests/13_looper.js) ──────────────

// Press-to-press duration → usable take length, or null for a misclick.
function _looperClampTakeDur(durSec) {
  if (!(durSec >= LOOPER_MIN_TAKE_S)) return null;
  return Math.min(durSec, LOOPER_MAX_TAKE_S);
}

// Index into the capture PCM where the take starts: the record press plus
// the input-latency compensation, relative to the first captured sample.
function _looperSliceIndex(capStartCtx, pressCtx, compSec, sampleRate) {
  return Math.max(0, Math.round((pressCtx + compSec - capStartCtx) * sampleRate));
}

// Mic input latency (ADC + buffering) — the Web Audio API doesn't expose it,
// so 30ms stands in. Output latency is deliberately NOT added: the reference
// is the user's press, and a human pressing on what they hear has already
// absorbed output latency.
function _looperCompSec() {
  if (_looperCompOverrideMs != null) return _looperCompOverrideMs / 1000;
  return 0.03;
}

// Fader value → gain, matching the drum channels' curve (volumeToGain).
function _looperGainFor(tr) {
  const v = (typeof tr.vol === 'number') ? tr.vol : 80;
  return (typeof volumeToGain === 'function') ? volumeToGain(v) : v / 100;
}

// Console calibration: if takes consistently start clipped or late, nudge
// this (e.g. setLooperLatencyMs(60)) and re-record. null → back to auto.
function setLooperLatencyMs(ms) {
  _looperCompOverrideMs = (ms == null ? null : Number(ms));
  _looperLog(`Looper latency compensation ${_looperCompOverrideMs == null ? 'auto' : _looperCompOverrideMs + 'ms'}.`);
  return _looperCompOverrideMs;
}

// ── mic + tap setup ──────────────────────────────────────────────────────

// The worklet forwards mono PCM to the main thread in ~2048-sample batches,
// stamping each batch with the context time of its first sample so slicing
// can align to the press exactly.
const _LOOPER_WORKLET_SRC = `
registerProcessor('jarvis-looper-capture', class extends AudioWorkletProcessor {
  constructor() { super(); this._q = []; this._n = 0; this._t0 = -1; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      if (this._t0 < 0) this._t0 = currentTime;
      this._q.push(new Float32Array(ch));
      this._n += ch.length;
      if (this._n >= 2048) {
        const out = new Float32Array(this._n);
        let o = 0;
        for (const b of this._q) { out.set(b, o); o += b.length; }
        this.port.postMessage({ t0: this._t0, buf: out.buffer }, [out.buffer]);
        this._q = []; this._n = 0; this._t0 = -1;
      }
    }
    return true;
  }
});`;

// Every batch feeds the input meter; batches are kept for a take only while
// _capOn. While recording, each batch also appends to the rolling waveform.
function _looperOnChunk(t0, samples) {
  let peak = 0;
  for (let j = 0; j < samples.length; j += 8) { // stride-8 scan is plenty for a meter
    const a = Math.abs(samples[j]);
    if (a > peak) peak = a;
  }
  if (peak > _looperMeterPeak) _looperMeterPeak = peak;
  if (_capOn) {
    _capChunks.push({ t0, data: samples });
    if (_looperRecTrack !== -1) _looperLiveWaveColumn(_looperRecTrack, samples);
  }
}

async function _looperEnsureMic() {
  if (_looperTap) return true;
  const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
  if (!AC || typeof navigator === 'undefined' || !navigator.mediaDevices) {
    _looperLog('Loop tracks need a browser mic (no AudioContext/getUserMedia here).');
    return false;
  }
  // Dedicated NATIVE context — capturing through Tone's standardized-audio-
  // context shim records nothing (see header). Same pattern as audio.js's mic.
  if (!_looperCtx) _looperCtx = new AC();
  try { _looperCtx.resume().catch(() => {}); } catch (e) {}
  try {
    // Input only. echoCancellation ON so the playing mix (over speakers) is
    // subtracted from the capture; NS/AGC OFF for musical fidelity. See the
    // header block for the full reasoning — don't flip these casually.
    _looperStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch (err) {
    _looperLog(`Loop tracks need mic access (${err.message}).`);
    _looperToast('Mic denied');
    return false;
  }
  _looperSrc = _looperCtx.createMediaStreamSource(_looperStream);
  _looperZero = _looperCtx.createGain();
  _looperZero.gain.value = 0; // keeps the tap pulled by the graph, outputs silence

  try {
    const url = URL.createObjectURL(new Blob([_LOOPER_WORKLET_SRC], { type: 'application/javascript' }));
    await _looperCtx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    _looperTap = new AudioWorkletNode(_looperCtx, 'jarvis-looper-capture', {
      numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1,
    });
    _looperTap.port.onmessage = (e) => _looperOnChunk(e.data.t0, new Float32Array(e.data.buf));
  } catch (err) {
    // Worklet failure → ScriptProcessor fallback (native ctx has it).
    // playbackTime = ctx time of the buffer, same alignment contract.
    try {
      _looperTap = _looperCtx.createScriptProcessor(4096, 1, 1);
      _looperTap.onaudioprocess = (e) => {
        _looperOnChunk(e.playbackTime, new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      _looperLog('Looper: AudioWorklet unavailable — using ScriptProcessor fallback.');
    } catch (err2) {
      _looperLog(`Looper capture failed to start (${err2.message}).`);
      try { _looperStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      _looperStream = null; _looperTap = null;
      return false;
    }
  }
  _looperSrc.connect(_looperTap);
  _looperTap.connect(_looperZero);
  _looperZero.connect(_looperCtx.destination); // gain=0: silent, no monitoring path
  _looperStartMeter();
  return true;
}

// ── record / stop / finalize ─────────────────────────────────────────────

function _looperClearTimers(tr) {
  tr._timers.forEach(id => clearTimeout(id));
  tr._timers = [];
}

function _looperCancelTake(i, why) {
  const tr = looperTracks[i];
  _looperClearTimers(tr);
  _capOn = false;
  _capChunks = [];
  _looperRecTrack = -1;
  _looperRemoveLiveWave(i);
  // Back to whatever the lane was before the take: a previous loop keeps
  // playing through a cancelled re-record, so nothing is lost.
  tr.state = tr.player ? (tr.gain && tr.gain.gain.value === 0 ? 'muted' : 'playing') : 'empty';
  if (why) _looperLog(`Loop ${i + 1}: ${why}`);
  renderLooper(i);
}

async function looperToggleRecord(i) {
  const tr = looperTracks[i];
  if (!tr) return false;

  if (tr.state === 'mic') { _looperCancelTake(i, 'record cancelled.'); return true; }
  if (tr.state === 'recording') return _looperStopTake(i);
  if (tr.state === 'closing') return false; // finalize in flight — ignore

  // Start path (empty / playing / muted → re-record replaces the old take).
  if (_looperRecTrack !== -1) {
    _looperLog(`Already recording on loop ${_looperRecTrack + 1} — stop that first.`);
    return false;
  }
  _looperRecTrack = i; // claim the slot before the mic await (double-press guard)
  tr.state = 'mic';
  renderLooper(i);

  // The press is a user gesture — wake BOTH clocks: Tone's (playback) and the
  // capture context's (resumed inside ensureMic). Never await Tone.start().
  if (typeof Tone !== 'undefined') Tone.start().catch(() => {});
  const ok = await _looperEnsureMic();
  if (!ok) { _looperCancelTake(i, null); return false; }
  if (tr.state !== 'mic') return false; // cancelled while the permission prompt was up

  // Recording starts NOW — free-running, no downbeat, no transport required.
  _capChunks = [];
  _capOn = true;
  tr._recStart = _looperNow();
  tr.state = 'recording';
  _looperMakeLiveWave(i);
  renderLooper(i);
  _looperToast(`L${i + 1} ● REC`);
  _looperLog(`Loop ${i + 1} recording — press again to close the loop. (Headphones avoid bleed entirely.)`);

  tr._timers.push(setTimeout(() => {
    if (tr.state === 'recording') {
      _looperLog(`Loop ${i + 1}: hit the ${LOOPER_MAX_TAKE_S}s cap — closing the take.`);
      _looperStopTake(i);
    }
  }, LOOPER_MAX_TAKE_S * 1000));
  return true;
}

function _looperStopTake(i) {
  const tr = looperTracks[i];
  if (tr.state === 'mic') { _looperCancelTake(i, 'record cancelled.'); return true; }
  if (tr.state !== 'recording') return false;

  _looperClearTimers(tr); // kill the auto-stop
  tr._recEnd = _looperNow();
  const dur = _looperClampTakeDur(tr._recEnd - tr._recStart);
  if (dur == null) { _looperCancelTake(i, 'take too short — discarded.'); return false; }
  tr.durSec = dur;
  tr.state = 'closing';
  renderLooper(i);

  // Keep capturing a beat longer so the input-latency tail of the last note
  // is in the chunk list, then assemble.
  const comp = _looperCompSec();
  tr._timers.push(setTimeout(() => _looperFinalize(i, comp), (comp + 0.15) * 1000));
  return true;
}

function _looperFinalize(i, compSec) {
  const tr = looperTracks[i];
  _capOn = false;
  _looperRecTrack = -1;
  _looperClearTimers(tr);
  _looperRemoveLiveWave(i);

  const chunks = _capChunks;
  _capChunks = [];
  if (!chunks.length || !_looperCtx || typeof Tone === 'undefined') {
    _looperCancelTake(i, 'no audio captured — is the mic muted at the OS level?');
    return;
  }

  const sr = _looperCtx.sampleRate;
  const need = Math.round(tr.durSec * sr);

  // Chunks are contiguous mic frames; anchor everything on the first chunk's
  // capture timestamp and concatenate.
  const total = chunks.reduce((a, c) => a + c.data.length, 0);
  const pcm = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { pcm.set(c.data, o); o += c.data.length; }
  const startIdx = _looperSliceIndex(chunks[0].t0, tr._recStart, compSec, sr);

  const buf = _looperCtx.createBuffer(1, need, sr);
  const out = buf.getChannelData(0);
  const avail = Math.max(0, Math.min(need, pcm.length - startIdx));
  if (avail > 0) out.set(pcm.subarray(startIdx, startIdx + avail));
  if (avail < need) {
    // Shouldn't happen (finalize waits for the tail) — pad with silence and say so.
    _looperLog(`Loop ${i + 1}: capture ran ${(((need - avail) / sr) * 1000).toFixed(0)}ms short — tail padded.`);
  }

  // Swap the new take in: player → gain → masterBusIn. No FX chain (CPU rule).
  if (!tr.gain) {
    tr.gain = new Tone.Gain(1);
    if (typeof masterBusIn !== 'undefined' && masterBusIn) tr.gain.connect(masterBusIn);
    else tr.gain.toDestination(); // pre-initSynths fallback (nothing else built yet)
  }
  if (tr.player) { try { tr.player.stop(); tr.player.dispose(); } catch (e) {} }
  tr.player = new Tone.Player(buf);
  tr.player.loop = true;
  tr.player.connect(tr.gain);
  tr.buffer = buf;
  tr.gain.gain.value = _looperGainFor(tr); // fresh take comes in at the lane fader

  // The loop musically began at the stop press; finalize runs ~comp+0.15s
  // later, so start mid-buffer to land exactly in phase with that press.
  const offset = ((_looperNow() - tr._recEnd) % tr.durSec + tr.durSec) % tr.durSec;
  tr.player.start(Tone.now(), offset);

  tr.state = 'playing';
  renderLooper(i);
  _looperLog(`Loop ${i + 1}: ${tr.durSec.toFixed(2)}s — looping. (● re-records, M mutes, ✕ clears.)`);
  _looperToast(`L${i + 1} ▶ LOOP`);
}

// v0.10: put any audio on a loop lane without the mic (sampler pad → SEND →
// L1–L4). Starts on the next bar when the beat is playing, else right away;
// after that it free-runs like a recorded take. Like takes, it lives outside
// undo/save.
function looperLoadBuffer(i, buf, name) {
  const tr = looperTracks[i];
  if (!tr || !buf || typeof Tone === 'undefined') return false;
  if (tr.state === 'mic' || tr.state === 'recording' || tr.state === 'closing') _looperCancelTake(i, 'take replaced.');
  if (!tr.gain) {
    tr.gain = new Tone.Gain(1);
    if (typeof masterBusIn !== 'undefined' && masterBusIn) tr.gain.connect(masterBusIn);
    else tr.gain.toDestination();
  }
  if (tr.player) { try { tr.player.stop(); tr.player.dispose(); } catch (e) {} }
  tr.player = new Tone.Player(buf);
  tr.player.loop = true;
  tr.player.connect(tr.gain);
  tr.buffer = buf;
  tr.durSec = buf.duration;
  tr.name = name || 'audio';
  tr.gain.gain.value = _looperGainFor(tr);
  const playing = typeof isPlaying !== 'undefined' && isPlaying;
  let at = Tone.now();
  if (playing) { try { at = Tone.Transport.nextSubdivision('1m'); } catch (e) {} }
  tr.player.start(at);
  tr.state = 'playing';
  renderLooper(i);
  _looperLog(`Loop ${i + 1} ← "${tr.name}" (${tr.durSec.toFixed(2)}s), looping${playing ? ' from the next bar' : ''}. (M mutes, ✕ clears.)`);
  _looperToast(`L${i + 1} ← ${tr.name}`);
  return true;
}

// ── fader / mute / clear ─────────────────────────────────────────────────

// Lane fader (L1-L4 sliders in the Volume panel). Same 0-100 → gain curve as
// the drum channels. Mute state wins until unmuted.
function looperSetVol(i, v) {
  const tr = looperTracks[i];
  if (!tr) return false;
  tr.vol = (typeof clamp === 'function') ? clamp(Number(v) || 0, 0, 100)
                                         : Math.max(0, Math.min(100, Number(v) || 0));
  if (tr.gain && tr.state !== 'muted') tr.gain.gain.value = _looperGainFor(tr);
  return true;
}

// Mute keeps the player RUNNING at gain 0 so unmute drops back in mid-phrase
// exactly where the loop would be — stopping it would lose the loop's place.
function looperSetMuted(i, on) {
  const tr = looperTracks[i];
  if (!tr || !tr.player) return false;
  const want = !(on === false || on === 0 || on === 'false');
  if (tr.gain) tr.gain.gain.value = want ? 0 : _looperGainFor(tr);
  if (tr.state === 'playing' || tr.state === 'muted') tr.state = want ? 'muted' : 'playing';
  renderLooper(i);
  return true;
}

function looperClear(i) {
  const tr = looperTracks[i];
  if (!tr) return false;
  if (tr.state === 'mic' || tr.state === 'recording' || tr.state === 'closing') {
    _looperCancelTake(i, 'take discarded.');
  }
  if (tr.player) { try { tr.player.stop(); tr.player.dispose(); } catch (e) {} tr.player = null; }
  tr.buffer = null;
  tr.durSec = 0;
  tr.state = 'empty';
  if (tr.gain) tr.gain.gain.value = _looperGainFor(tr);
  renderLooper(i);
  return true;
}

// Topbar ⏹ CLEAR = whole-session reset (called from clearSession, transport.js).
// Master ▶/⏸ deliberately do NOT touch loop lanes — they're independent.
function looperOnClearSession() {
  for (let i = 0; i < LOOPER_TRACK_COUNT; i++) looperClear(i);
}

// ── timeline lanes (UI) ──────────────────────────────────────────────────

// Build the four looper lanes under the drum rows. Called at the end of
// buildTimeline() (which wipes tracksContainer), so lanes survive rebuilds.
// Existing takes re-render into the fresh DOM.
function buildLooperLanes() {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('tracksContainer');
  if (!container) return;
  for (let i = 0; i < LOOPER_TRACK_COUNT; i++) {
    const row = document.createElement('div');
    row.className = 'track-row looper-row';
    row.id = `lp-row-${i}`;
    row.innerHTML = `
      <div class="track-info">
        <div class="track-color-bar" style="background:${LOOPER_COLOR}"></div>
        <div>
          <div class="track-name" style="font-size:11px;">LOOP ${i + 1}</div>
          <div class="track-type">MIC · KEY ${i + 5}</div>
        </div>
        <div class="lp-controls">
          <button type="button" class="lp-btn lp-rec" id="lp-rec-${i}"
                  title="Record loop ${i + 1} — starts on press, press again to close. Mic only (use headphones, or echo cancellation strips the playing mix)."
                  onclick="looperToggleRecord(${i});this.blur()">●</button>
          <button type="button" class="lp-btn" id="lp-mute-${i}"
                  title="Mute/unmute loop ${i + 1} (keeps running in place)"
                  onclick="looperSetMuted(${i}, looperTracks[${i}].state !== 'muted');this.blur()">M</button>
          <button type="button" class="lp-btn"
                  title="Clear loop ${i + 1}"
                  onclick="looperClear(${i});this.blur()">✕</button>
        </div>
        <div class="lp-meter"><div class="lp-meter-fill" id="lp-meter-${i}"></div></div>
      </div>
      <div class="track-clips lp-clips" id="lp-clips-${i}">
        <div class="lp-status" id="lp-status-${i}">—</div>
      </div>
    `;
    container.appendChild(row);
    renderLooper(i);
  }
}

const _LOOPER_STATUS_TXT = {
  empty: '—', mic: 'MIC…', recording: '● REC', closing: 'CLOSING…',
  playing: '', muted: 'MUTED',
};

function renderLooper(i) {
  if (typeof document === 'undefined') return;
  const tr = looperTracks[i];
  const row = document.getElementById(`lp-row-${i}`);
  if (!row) return;
  row.className = `track-row looper-row lp-${tr.state}`;
  const st = document.getElementById(`lp-status-${i}`);
  if (st) {
    st.textContent = _LOOPER_STATUS_TXT[tr.state] +
      ((tr.state === 'playing' || tr.state === 'muted') && tr.durSec
        ? `${tr.state === 'muted' ? ' · ' : ''}${tr.durSec.toFixed(1)}s` : '');
  }
  const rec = document.getElementById(`lp-rec-${i}`);
  if (rec) rec.classList.toggle('active', tr.state === 'mic' || tr.state === 'recording' || tr.state === 'closing');
  const mute = document.getElementById(`lp-mute-${i}`);
  if (mute) mute.classList.toggle('active', tr.state === 'muted');
  _looperDrawWave(i);
}

// ── live input meter (DAW-style: bounces as soon as the mic is open) ─────

// One shared mic feeds all four lanes, so every lane that isn't showing a
// take displays the input level — you can SEE the looper hearing you before
// you ever record. 20 Hz tick; peak decays ~0.8/tick.
function _looperStartMeter() {
  if (_looperMeterTimer || typeof document === 'undefined') return;
  _looperMeterTimer = setInterval(() => {
    _looperMeterPeak *= 0.8;
    const pct = Math.min(100, Math.round(_looperMeterPeak * 240)); // vocals peak ~0.4 → ~96%
    for (let i = 0; i < LOOPER_TRACK_COUNT; i++) {
      const el = document.getElementById(`lp-meter-${i}`);
      if (!el) continue;
      const stt = looperTracks[i].state;
      const show = stt === 'mic' || stt === 'recording' || stt === 'closing' || stt === 'empty';
      el.style.width = show ? pct + '%' : '0%';
      el.style.background = _looperMeterPeak > 0.9 ? 'var(--red)' : LOOPER_COLOR;
    }
  }, 50);
}

// ── rolling record waveform (grows while you record) ─────────────────────

let _liveWaveCanvas = null, _liveWaveCtx = null;

function _looperMakeLiveWave(i) {
  if (typeof document === 'undefined') return;
  const clips = document.getElementById(`lp-clips-${i}`);
  if (!clips) return;
  _looperRemoveLiveWave(i);
  const c = document.createElement('canvas');
  c.className = 'lp-live';
  c.width = 800; c.height = 42;
  c.style.cssText = 'position:absolute; top:4px; bottom:4px; left:0; width:100%; height:calc(100% - 8px); pointer-events:none;';
  clips.appendChild(c);
  _liveWaveCanvas = c;
  _liveWaveCtx = c.getContext('2d');
}

function _looperRemoveLiveWave(i) {
  if (typeof document === 'undefined') return;
  const clips = document.getElementById(`lp-clips-${i}`);
  const old = clips && clips.querySelector('.lp-live');
  if (old) old.remove();
  _liveWaveCanvas = null;
  _liveWaveCtx = null;
}

// One min/max column per PCM batch (~40ms), scrolling left — the DAW-style
// "it's recording me" feedback. drawImage(self, -2) shifts the history.
function _looperLiveWaveColumn(i, samples) {
  const ctx = _liveWaveCtx;
  if (!ctx || !_liveWaveCanvas) return;
  const W = _liveWaveCanvas.width, H = _liveWaveCanvas.height, COL = 2;
  let min = 1, max = -1;
  for (let j = 0; j < samples.length; j += 4) {
    const v = samples[j];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  ctx.drawImage(_liveWaveCanvas, -COL, 0);
  ctx.clearRect(W - COL, 0, COL, H);
  ctx.fillStyle = 'rgba(255,68,68,0.9)';
  const y1 = (1 - (max + 1) / 2) * H;
  const y2 = (1 - (min + 1) / 2) * H;
  ctx.fillRect(W - COL, Math.min(y1, y2), COL, Math.max(1, Math.abs(y2 - y1)));
}

// Fill the lane with the finished take's waveform (same min/max column style
// as renderSampleClip). The lane spans the take's OWN loop length, not the
// transport cycle — these lanes are free-running.
function _looperDrawWave(i) {
  if (typeof document === 'undefined') return;
  const tr = looperTracks[i];
  const clips = document.getElementById(`lp-clips-${i}`);
  if (!clips) return;
  const old = clips.querySelector('.lp-wave');
  if (old) old.remove();
  if (!tr.buffer || (tr.state !== 'playing' && tr.state !== 'muted')) return;

  const clip = document.createElement('div');
  clip.className = 'lp-wave';
  clip.style.cssText = `position:absolute; top:4px; bottom:4px; left:0; width:100%;`
    + ` background:${LOOPER_COLOR}14; border:1px solid ${LOOPER_COLOR};`
    + ` border-radius:4px; overflow:hidden; box-sizing:border-box; pointer-events:none;`
    + (tr.state === 'muted' ? ' opacity:0.35;' : '');

  const W = 800, H = 42;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.style.cssText = 'width:100%; height:100%; display:block;';
  const ctx = canvas.getContext('2d');
  const data = tr.buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / W));
  ctx.strokeStyle = LOOPER_COLOR;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  for (let x = 0; x < W; x++) {
    let min = 1, max = -1;
    for (let j = 0; j < step; j++) {
      const v = data[x * step + j];
      if (v === undefined) break;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    ctx.moveTo(x + 0.5, (1 - (max + 1) / 2) * H);
    ctx.lineTo(x + 0.5, (1 - (min + 1) / 2) * H);
  }
  ctx.stroke();
  clip.appendChild(canvas);
  clips.appendChild(clip);
}

// ── voice/editor API (wired through buildApi in api.js) ──────────────────
// n is 1-based here because that's how people (and the LLM prompt) count.

function recordLoop(n) {
  const i = Math.round(Number(n)) - 1;
  if (i < 0 || i >= LOOPER_TRACK_COUNT) { _looperLog(`No loop track ${n} — tracks are 1-${LOOPER_TRACK_COUNT}.`); return false; }
  const st = looperTracks[i].state;
  if (st === 'recording' || st === 'mic') return _looperStopTake(i); // "record loop 2" twice = stop
  return looperToggleRecord(i);
}

function stopLoopRecording() {
  if (_looperRecTrack === -1) { _looperLog('No loop track is recording.'); return false; }
  return _looperStopTake(_looperRecTrack);
}

function muteLoop(n, on) {
  const i = Math.round(Number(n)) - 1;
  if (i < 0 || i >= LOOPER_TRACK_COUNT) { _looperLog(`No loop track ${n} — tracks are 1-${LOOPER_TRACK_COUNT}.`); return false; }
  return looperSetMuted(i, on !== false);
}

function clearLoop(n) {
  const i = Math.round(Number(n)) - 1;
  if (i < 0 || i >= LOOPER_TRACK_COUNT) { _looperLog(`No loop track ${n} — tracks are 1-${LOOPER_TRACK_COUNT}.`); return false; }
  return looperClear(i);
}
