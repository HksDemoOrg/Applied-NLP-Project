// ─────────────────────────────────────────────
// audio.js — Tone.js synths, effects, mic, waveform, beat detection
//
// v0.8.1 chain fix
// ─────────────
// The full FX chain is now wired at synth init. Previously, compressor /
// distortion / reverb were created but not connected — `connectHeavyFx`
// would lazy-splice them in on legacy setter calls (setReverb / setComp /
// setDist / setSat). But `pluginSetParam` (the path the LLM is told to
// use) never called connectHeavyFx, so every LLM-issued reverb / comp /
// dist / saturation command had been silently doing nothing since v0.7.
//
// Compressor defaults remain at -24/2 (Option B from handoff_2) so
// single-param compressor commands stay meaningful. To revert to Option A
// (transparent baseline, single-param comp commands appear silent), set
// the constructor below to `{ threshold: 0, ratio: 1, ... }` and matching
// constants in state.js (defaultChannel) and transport.js (clearSession).
//
// Tradeoff to be aware of: the always-on compressor adds ~6ms lookahead
// latency uniformly to all four channels, and lightly compresses kick/
// snare transients above -24 dBFS. Inter-channel timing is preserved.
// ─────────────────────────────────────────────

let kickSynth, snareSynth, hihatSynth, clapSynth, clapSmack;
// v0.8.15: master bus nodes. Declared at module scope so other files
// (api.js, export.js, future master-FX UI) can poke at them. Built in
// initSynths before any channel chain so createFxChain has a target.
let masterCompressor = null;
let masterLimiter    = null;
let masterBusIn      = null; // alias: per-channel chains terminate here
const toneNodes = {};

// Serialize concurrent initSynths calls (e.g. main.js init racing with
// a user dropping a sample before init completes). Without this, two
// concurrent calls would each create a full set of synths and overwrite
// kickSynth/etc., leaking the first set.
let _initSynthsPromise = null;

async function initSynths() {
  if (synthsReady) return;
  if (_initSynthsPromise) return _initSynthsPromise;
  _initSynthsPromise = (async () => {
    // v0.8.2: Fire-and-forget instead of await.
    // Chrome's autoplay policy blocks AudioContext.resume() before a user
    // gesture, returning a Promise that NEVER resolves. Awaiting it here
    // left _initSynthsPromise permanently pending. Synth nodes can be
    // created while the context is suspended; it unlocks on the first
    // user interaction via the explicit Tone.start() calls in
    // toggleRecord / togglePlay / manualHit (transport.js v0.8.2).
    // v0.8.18 GLITCH FIX: widen the scheduler lookahead (default 0.1s) before
    // the graph is built. With 3 stem loops live, all three FX chains plus the
    // synchronized t=0 loop-boundary retriggers were overrunning the default
    // render deadline → crackle/dropouts. More lookahead = more scheduling
    // headroom for those retriggers, with no change to any audio value/routing.
    // (lookAhead is mutable on the live context; latencyHint is NOT — it's only
    // read at context creation, so escalate to a new Tone.Context if needed.)
    Tone.context.lookAhead = 0.2;
    Tone.start().catch(() => {});

    // v0.8.15: master bus — glue compressor + brickwall limiter between
    // all per-channel gains and Tone.Destination. Per-channel chains now
    // connect to `masterBusIn` instead of going straight to Destination,
    // so the comp/limiter sees the sum of the kit and prevents
    // inter-sample peaks from clipping. Defaults are gentle and the
    // user can tweak via setMasterCompressor / setMasterLimiter.
    masterCompressor = new Tone.Compressor({
      threshold: -8, ratio: 2, attack: 0.005, release: 0.1, knee: 6
    });
    masterLimiter = new Tone.Limiter(-1); // -1 dBFS ceiling
    masterCompressor.connect(masterLimiter);
    masterLimiter.toDestination();
    masterBusIn = masterCompressor; // alias used by createFxChain below

    function createFxChain(name, synth, initialVol, preFx) {
      const eq = new Tone.EQ3({ low: 0, mid: 0, high: 0, lowFrequency: 400, highFrequency: 2500 });
      const filter = new Tone.Filter({ frequency: 20000, type: 'lowpass' });
      const compressor = new Tone.Compressor({ threshold: -24, ratio: 2, attack: 0.02, release: 0.25 });
      // v0.9: oversample '2x' (was '4x'). 4x on all four channels spiked the
      // audio thread — applying several FX at once during playback could miss
      // the render deadline and glitch (intermittent, load-dependent). The
      // audible grit comes from the sqrt Drive curve in plugins.js, not from
      // oversample, so 2x keeps the wow at ~half the CPU cost.
      const distortion = new Tone.Distortion({ distortion: 0, oversample: '2x' });
      // v0.8.7: set wet explicitly after construction. Tone.js 14.x silently
      // ignores the `wet` option passed to Effect subclass constructors when
      // the AudioContext is still suspended at build time — the internal
      // Signal.setValueAtTime call is a no-op and .value reads back as 0.
      // Explicit post-construction assignment always sticks.
      distortion.wet.value = 1;
      const reverb = new Tone.Freeverb({ roomSize: 0.7, dampening: 1200 });
      reverb.wet.value = 0;
      // Signal-backed (.roomSize, .dampening) — re-seat post-construction so
      // the bigger/brighter hall sticks even if context was suspended at build.
      reverb.roomSize.value = 0.7;
      reverb.dampening.value = 1200;
      const gain = new Tone.Gain(volumeToGain(initialVol));

      // v0.8.15: terminate the per-channel chain at the master bus, not
      // at Tone.Destination. The master chain → Destination is wired
      // above before any channel is built.
      // preFx (optional) sits between the raw synth and the user-facing FX
      // chain, shaping the source before eq/comp/etc. — e.g. the clap "smack"
      // bandpass. It is NOT one of the user-controllable nodes, so sliders and
      // pluginSetParam leave it alone. null for the other channels.
      if (preFx) {
        synth.chain(preFx, eq, filter, compressor, distortion, reverb, gain, masterBusIn);
      } else {
        synth.chain(eq, filter, compressor, distortion, reverb, gain, masterBusIn);
      }

      toneNodes[name] = { synth, eq, filter, compressor, distortion, reverb, gain };
      if (preFx) toneNodes[name].preFx = preFx;
    }

    kickSynth = new Tone.MembraneSynth({
      pitchDecay: 0.07, octaves: 6,
      envelope: { attack:0.001, decay:0.28, sustain:0, release:0.1 }
    });
    createFxChain('kick', kickSynth, CHANNEL_INIT_VOLS.kick);

    snareSynth = new Tone.NoiseSynth({
      noise: { type:'white' },
      envelope: { attack:0.001, decay:0.13, sustain:0, release:0.05 }
    });
    createFxChain('snare', snareSynth, CHANNEL_INIT_VOLS.snare);

    hihatSynth = new Tone.MetalSynth({
      frequency:400, harmonicity:5.1, modulationIndex:32,
      resonance:4000, octaves:1.5,
      envelope: { attack:0.001, decay:0.035, release:0.01 }
    });
    // Signal-backed `frequency` constructor option is silently dropped while
    // the AudioContext is suspended (CLAUDE.md gotcha). Re-seat via `.value =`
    // after construction so the base pitch sticks before any trigger.
    hihatSynth.frequency.value = 400;
    createFxChain('hihat', hihatSynth, CHANNEL_INIT_VOLS.hihat);

    clapSynth = new Tone.NoiseSynth({
      noise: { type:'pink' },
      // Decay sets the clap TAIL length; triggerClapBurst chokes the first
      // slaps short and lets the final burst ring out this decay. v2: longer
      // tail (0.13) for a fuller, more diffuse clap.
      envelope: { attack:0.001, decay:0.13, sustain:0, release:0.04 }
    });
    // v3 "smack": a dedicated bandpass between the noise source and the FX
    // chain. Pink noise alone reads as a diffuse "shh"; focusing its energy
    // into the ~1.5 kHz crack band gives the burst the sharp hand-clap smack.
    // Q ~1.2 (≈ one octave) keeps low-mid body and lets the slap transients
    // through rather than sounding papery. Ear-tuning knobs: raise frequency
    // for a sharper/thinner crack, raise Q for more resonant smack. Signal-
    // backed frequency/Q re-seated via .value (suspended-context gotcha).
    clapSmack = new Tone.Filter({ frequency: 1500, type: 'bandpass', Q: 1.2 });
    clapSmack.frequency.value = 1500;
    clapSmack.Q.value = 1.2;
    createFxChain('clap', clapSynth, CHANNEL_INIT_VOLS.clap, clapSmack);

    synthsReady = true;
    initPlugins();
  })();
  return _initSynthsPromise;
}

// `connectHeavyFx` removed — chain is fully wired at init.
// Callers in api.js have been updated to no longer reference it.

// 808/909-style clap: three tight noise slaps + one longer burst that rings
// out as the diffuse tail — so the clap pad reads as an actual hand-clap, not a
// single "shh". The synth is monophonic, so each retrigger chokes the previous;
// that truncation is exactly what shortens the first three into slaps. Works on
// any NoiseSynth (live clapSynth or the offline-export clap) — the caller passes
// the base context time (Tone.now()+ε live, the scheduled `time` otherwise).
function triggerClapBurst(synth, time, velocity) {
  if (!synth) return;
  const v = (typeof velocity === 'number') ? velocity : 1;
  // v2: four tight slaps (denser, slightly humanized in spacing + level) then a
  // final burst that rings the long decay as the diffuse tail. The mono synth
  // chokes each slap short; only the last one is left to ring.
  synth.triggerAttackRelease(0.05, time,          v);
  synth.triggerAttackRelease(0.05, time + 0.009,  v * 0.9);
  synth.triggerAttackRelease(0.05, time + 0.019,  v * 0.82);
  synth.triggerAttackRelease(0.05, time + 0.030,  v * 0.78);
  synth.triggerAttackRelease(0.18, time + 0.043,  v * 0.95); // diffuse tail
}

// ── 808 kick mode ────────────────────────────────────────────────────────
// Reshapes the kick MembraneSynth into a long, deep 808-style sub boom and
// boosts the kick channel's low EQ. FULLY REVERSIBLE: make808(false) restores
// the exact pre-808 values (snapshotted on enable, so it preserves whatever
// the kick was — factory or user-tweaked). Touches only synth envelope params
// + the kick's existing EQ.low Signal — no chain rewiring, no trigger-site or
// scheduling changes — so live/playback paths are structurally unaffected and
// every other instrument is untouched.
let kick808On = false;
let _kick808Saved = null;

function make808(on = true) {
  if (!kickSynth) return false;
  const want = !(on === false || on === 'false' || on === 0 || on === 'off');
  const kEq = (toneNodes.kick && toneNodes.kick.eq) ? toneNodes.kick.eq : null;

  if (want && !kick808On) {
    _kick808Saved = {
      decay:      kickSynth.envelope.decay,
      release:    kickSynth.envelope.release,
      octaves:    kickSynth.octaves,
      pitchDecay: kickSynth.pitchDecay,
      eqLow:      kEq ? kEq.low.value : 0,
    };
    kickSynth.envelope.decay   = 0.85;  // long boom (was ~0.28 = punchy)
    kickSynth.envelope.release = 0.4;
    kickSynth.octaves          = 8;     // deeper pitch sweep into the sub
    kickSynth.pitchDecay       = 0.05;  // snappy drop to the low fundamental
    if (kEq) kEq.low.value     = 8;     // +8 dB sub-bass shelf
    kick808On = true;
    if (typeof addLog === 'function')   addLog('JARVIS', 'Kick → 808 mode (deep sub boom).', null);
    if (typeof showToast === 'function') showToast('KICK ← 808');
    if (typeof emitCode === 'function') emitCode('make808(true)');
    return true;
  }

  if (!want && kick808On) {
    const s = _kick808Saved || {};
    if (typeof s.decay === 'number')      kickSynth.envelope.decay = s.decay;
    if (typeof s.release === 'number')    kickSynth.envelope.release = s.release;
    if (typeof s.octaves === 'number')    kickSynth.octaves = s.octaves;
    if (typeof s.pitchDecay === 'number') kickSynth.pitchDecay = s.pitchDecay;
    if (kEq && typeof s.eqLow === 'number') kEq.low.value = s.eqLow;
    kick808On = false;
    if (typeof addLog === 'function')   addLog('JARVIS', 'Kick → normal (808 off).', null);
    if (typeof showToast === 'function') showToast('KICK ← normal');
    if (typeof emitCode === 'function') emitCode('make808(false)');
    return true;
  }

  return false; // already in the requested state
}

function triggerDrum(type, fromDetection = false) {
  if (!synthsReady || muted[type]) return;

  // In focused mode, only allow the focused instrument to trigger
  if (fromDetection && focusMode !== 'all' && focusMode !== type) return;

  // If a sample is loaded for this channel, play it instead of the synth.
  // triggerChannel returns true if it played; false means fall through to synth.
  // v0.8.17 fix: pass explicit v=1 for live triggers (pad click / mic-detected).
  // Without this, samples.js triggerChannel skips its `player.volume.value =
  // gainToDb(velocity)` write (typeof velocity !== 'number'), and the Player
  // keeps whatever dB the previous scheduled hit left on it. Side effect: a
  // scheduled v=0.05 hit followed by a live pad press would play the live
  // trigger at ~-26 dB. Now live = 1.0 = 0 dB unconditionally.
  const playedSample = (typeof triggerChannel === 'function') && triggerChannel(type, undefined, 1);

  if (!playedSample) {
    switch(type) {
      case 'kick':  kickSynth.triggerAttackRelease('C1', '8n'); break;
      case 'snare': snareSynth.triggerAttackRelease('16n'); break;
      case 'hihat': hihatSynth.triggerAttackRelease('32n'); break;
      case 'clap':  triggerClapBurst(clapSynth, Tone.now() + 0.005, 1); break;
    }
  }

  const pad = document.getElementById('pad' + type[0].toUpperCase() + type.slice(1));
  if (pad) { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 80); }

  if (!fromDetection || focusMode === 'all' || focusMode === type) {
    const pill = document.getElementById('det' + type[0].toUpperCase() + type.slice(1));
    if (pill) { pill.classList.add('active'); setTimeout(() => pill.classList.remove('active'), 150); }
  }

  if (isRecording && recordStart && !recordingPaused) {
    // v0.8.6: when overdubbing during playback, capture position from
    // ticks-at-reference-BPM-120 instead of Transport.seconds (wall-clock).
    // Otherwise a hit punched at "wall-second 1.2 of a BPM-200 loop" would
    // be stored as t=1.2, but the user's musical intent was "musical-second
    // 2 of the loop" (since BPM 200 advances ticks 1.67x faster than 120).
    // Storing musical-position keeps the hit at the same spot on the
    // timeline at any playback BPM.
    const t = isPlaying
      ? (Tone.Transport.ticks / (Tone.Transport.PPQ * 120 / 60)) % TIMELINE_S
      : (Date.now() - recordStart) / 1000;
    // v0.8.12: store {t, v} objects. Live/mic-detected hits default to
    // velocity 1.0 — deriving velocity from peak detection energy is a
    // future polish item (Bug C work in audio.js).
    hitLog[type].push(makeHit(t, 1.0));
    renderHitMarker(type, t, 1.0);

    if (isPlaying) {
      // scheduleAllHits self-clears via clearScheduledHits — no longer
      // calls Tone.Transport.cancel() which would have killed any active
      // pattern Sequence too.
      scheduleAllHits();
    }
  }
}

// ─────────────────────────────────────────────
// MIC
// ─────────────────────────────────────────────
async function startMic() {
  if (audioCtx) {
    try { audioCtx.close(); } catch(e) {}
    audioCtx = null; analyser = null;
  }

  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    audioCtx  = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(micStream);

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.4;
    source.connect(analyser);

    startWaveform();
    startDetection();
    return true;
  } catch(err) {
    codeLog('err', `// Mic error: ${err.message}`);
    addLog('JARVIS', 'Mic access denied. Use the drum pads to test sounds.', null);
    return false;
  }
}

function stopMic() {
  if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; }
  if (detectIntervalId) { clearInterval(detectIntervalId); detectIntervalId = null; }
  if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  if (audioCtx) { try { audioCtx.close(); } catch(e){} audioCtx = null; }
  analyser = null;
}

// ─────────────────────────────────────────────
// WAVEFORM
// ─────────────────────────────────────────────
function startWaveform() {
  const canvas = document.getElementById('waveCanvas');
  const ctx = canvas.getContext('2d');

  // v0.8.18 GLITCH FIX: size the canvas ONCE and reuse one read buffer, instead
  // of reallocating the backing store + a fresh Uint8Array EVERY animation frame
  // (~60/s). The per-frame realloc was a main-thread/GC drain that starved the
  // audio render thread whenever the mic ran during stem playback. Behaviour is
  // visually identical (resize during a session is not handled, which is fine).
  canvas.width  = canvas.offsetWidth;
  canvas.height = canvas.offsetHeight;
  let buf = null;

  function draw() {
    animFrameId = requestAnimationFrame(draw);
    if (!analyser) return;
    if (!buf || buf.length !== analyser.frequencyBinCount) {
      buf = new Uint8Array(analyser.frequencyBinCount);
    }
    analyser.getByteTimeDomainData(buf);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = isRecording ? '#FF444488' : '#CCFF0044';
    ctx.lineWidth = 1.5;
    ctx.beginPath();

    const sw = canvas.width / buf.length;
    for (let i = 0; i < buf.length; i++) {
      const y = (buf[i] / 128.0) * canvas.height / 2;
      i === 0 ? ctx.moveTo(0, y) : ctx.lineTo(i * sw, y);
    }
    ctx.stroke();
  }
  draw();
}

// ─────────────────────────────────────────────
// BEAT DETECTION — onset-based, per focus mode
// (Bug C work — AGC constraints, lifted prevOverallEnergy, band recalibration,
//  and per-band level meter — is NOT in this patch. Tracked as Priority 1
//  in STATE.md.)
// ─────────────────────────────────────────────
const prevEnergy = { kick:0, snare:0, hihat:0, clap:0 };

// TEMP debug meter — visualises live mic energy vs the current trigger
// threshold so focused-mode sensitivity can be calibrated to a real mic.
// The threshold marker sits at 50% of the track; the bar turns lime when
// energy crosses it (= would fire). Remove once detection is dialed in.
// TEMP calibration capture — records onset-candidate samples during focused
// recording (every tick where there's sound above the ambient floor) so
// detection can be tuned to a real mic. After a take, call dumpMicTrace() in
// the browser console and copy the table. Remove with the debug meter.
let _micTrace = [];
function dumpMicTrace() {
  if (!_micTrace.length) { console.log('mic trace empty — record in a FOCUSED mode (one pad) first'); return; }
  const firedN = _micTrace.filter(r => r.fired).length;
  const t0 = _micTrace[0].now;
  const rows = _micTrace.map(r =>
    `${r.now - t0}\t${r.e.toFixed(4)}\t${r.flux.toFixed(4)}\t${r.floor.toFixed(4)}\t${r.rise.toFixed(4)}\t${r.fired ? 'FIRED' : ''}`
  ).join('\n');
  console.log(`=== mic trace: ${_micTrace.length} samples above floor, ${firedN} fired ===\nms\tenergy\tflux\tfloor\trise\tfired\n${rows}\n=== end ===`);
  return `${_micTrace.length} samples, ${firedN} fired — copy the table above and paste it back`;
}

let _meterTick = 0, _meterPeak = 0, _meterHits = 0;
function updateMicMeter(overall, triggerLevel, noiseFloor, fired) {
  const m = document.getElementById('micMeter');
  if (!m) return;
  if (fired) { _meterHits++; m.classList.add('fired'); setTimeout(() => m.classList.remove('fired'), 120); }
  // Peak-hold: a beatbox hit is a fast transient, so hold the max and decay it
  // slowly (~0.97/tick) so the peak value is actually readable.
  _meterPeak = Math.max(overall, _meterPeak * 0.97);
  if (++_meterTick % 4 !== 0) return;  // ~60ms refresh
  const bar = document.getElementById('micMeterBar');
  const val = document.getElementById('micMeterVal');
  if (triggerLevel) {
    const pct = Math.min(100, (overall / (triggerLevel * 2)) * 100);
    if (bar) { bar.style.width = pct + '%'; bar.style.background = overall > triggerLevel ? 'var(--lime)' : 'var(--orange)'; }
    if (val) val.textContent = `now ${overall.toFixed(4)} · peak ${_meterPeak.toFixed(4)} · thr ${triggerLevel.toFixed(4)} · floor ${(noiseFloor || 0).toFixed(4)} · hits ${_meterHits}`;
  } else {
    if (bar) { bar.style.width = Math.min(100, (overall / 0.05) * 100) + '%'; bar.style.background = 'var(--orange)'; }
    if (val) val.textContent = `now ${overall.toFixed(4)} · peak ${_meterPeak.toFixed(4)} · (ALL mode — per-band)`;
  }
}

function startDetection() {
  if (detectIntervalId) { clearInterval(detectIntervalId); detectIntervalId = null; }
  if (!analyser) return;

  const localAnalyser = analyser;
  const localCtx = audioCtx;
  const bufLen = localAnalyser.frequencyBinCount;
  const sampleRate = localCtx.sampleRate;
  const freqBuf = new Float32Array(bufLen);

  Object.keys(prevEnergy).forEach(k => prevEnergy[k] = 0);
  _meterPeak = 0; _meterHits = 0; _micTrace = [];
  let prevOverallEnergy = 0;
  let noiseFloor = 0;        // adaptive ambient baseline (focused mode)
  let inHit = false, hitPeak = 0;  // envelope-hysteresis re-arm state

  function getOverallEnergy() {
    let sum = 0;
    for (let i = 0; i < bufLen; i++) {
      const lin = Math.pow(10, freqBuf[i] / 20);
      sum += lin * lin;
    }
    return Math.sqrt(sum / bufLen);
  }

  function getBandEnergy(lowHz, highHz) {
    const lo = Math.floor(lowHz / (sampleRate / 2) * bufLen);
    const hi = Math.ceil(highHz / (sampleRate / 2) * bufLen);
    let sum = 0, count = 0;
    for (let i = lo; i <= hi && i < bufLen; i++) {
      const lin = Math.pow(10, freqBuf[i] / 20);
      sum += lin * lin;
      count++;
    }
    return count > 0 ? Math.sqrt(sum / count) : 0;
  }

  detectIntervalId = setInterval(() => {
    if (!localAnalyser || localAnalyser !== analyser) {
      clearInterval(detectIntervalId); detectIntervalId = null; return;
    }
    if (!isRecording) return;
    // v0.8.5: skip detection while paused. Without this, the mic stream stays
    // open after stopPlayback and any environmental noise (keyboard, breath,
    // chair creak) crossing the per-band threshold triggers triggerDrum,
    // which audibly fires the synth and drops a stray marker into hitLog.
    if (recordingPaused) return;

    localAnalyser.getFloatFrequencyData(freqBuf);
    const now = Date.now();
    const sf = sensitivity / 5.0;
    const overall = getOverallEnergy();

    if (focusMode === 'all') {
      // ALL MODE: frequency band classification (unchanged — the band
      // crosstalk / misclassification problem is tackled separately).
      const BASE_THRESH = { kick:0.018, snare:0.012, hihat:0.004, clap:0.010 };
      for (const type of TRACKS) {
        const energy = getBandEnergy(BANDS[type].low, BANDS[type].high);
        const threshold = BASE_THRESH[type] / sf;
        const delta = energy - prevEnergy[type];
        const cooldownOk = (now - lastHit[type]) > COOLDOWN[type];
        if (delta > threshold * 0.5 && energy > threshold && cooldownOk) {
          lastHit[type] = now;
          triggerDrum(type, true);
        }
        prevEnergy[type] = energy * 0.6 + prevEnergy[type] * 0.4;
      }
      updateMicMeter(overall, null, null, false);
    } else {
      // FOCUSED MODE: spectral-flux onset detection with a short refractory
      // window. A hit = a sharp RISE (flux) above the learned ambient floor,
      // not just crossing an absolute level — so a soft "du" riding on the
      // decaying tail of a loud "dush" still registers its little rise. After
      // firing we lock out only REFRACTORY_MS before re-arming (no waiting for
      // silence), so fast uneven rhythms ("dush du dush du") aren't swallowed.
      if (noiseFloor === 0) noiseFloor = overall;
      else if (overall < noiseFloor * 1.5) noiseFloor = noiseFloor * 0.9 + overall * 0.1;
      else noiseFloor = noiseFloor * 0.999 + overall * 0.001; // barely rise during a loud passage

      // flux = positive rise vs a fast-tracking previous level.
      const flux = Math.max(0, overall - prevOverallEnergy);

      // Sensitivity 1..10 → how big a rise counts as a hit (higher = softer).
      // The relative term (floor*ratio) handles noisy mics; on a quiet/clean
      // mic the floor sits near 0 so the ABSOLUTE floor below carries the
      // slider. minFlux maps LINEARLY across the slider onto this mic's actual
      // dynamic range (hits ~0.0006, soft "du"s ~0.0002, silence ~0.0000) so
      // the whole slider is usable — the old inverse curve put sens 1 above the
      // loudest hit, making the bottom half a dead zone.
      //   sens 1  → 0.0005  (deliberate loud hits only)
      //   sens 10 → 0.00012 (catch the soft "du"s)
      // The low end stays selective on purpose — that's what "low sensitivity"
      // is for; flattening it would remove the ignore-soft-noise option.
      const triggerRatio = 1.5 + (10 - sensitivity) * 0.4;
      const SENS_FLUX_LOUD = 0.0005;   // sensitivity = 1
      const SENS_FLUX_SOFT = 0.00012;  // sensitivity = 10
      const minFlux = SENS_FLUX_LOUD + (SENS_FLUX_SOFT - SENS_FLUX_LOUD) * (sensitivity - 1) / 9;
      const riseLevel = Math.max(noiseFloor * (triggerRatio - 1), minFlux);

      // Re-arm on DECAY, not a fixed timer (envelope hysteresis). Fire on a
      // rise; then hold until energy falls below half its peak (the onset is
      // over). A slow single onset ramps monotonically → never dips → fires
      // once. A fast soft "du" on a "dush"'s decaying tail is rise-fall-rise →
      // the fall re-arms → the "du" fires even ~80ms later, which a long
      // refractory would have swallowed. A short min-gap guards attack jitter.
      const MIN_REFRACTORY_MS = 45;
      const refractoryOk = (now - lastHit[focusMode]) > MIN_REFRACTORY_MS;

      let fired = false;
      if (!inHit && refractoryOk && flux > riseLevel && overall > noiseFloor + minFlux) {
        lastHit[focusMode] = now;
        triggerDrum(focusMode, true);
        fired = true;
        inHit = true;
        hitPeak = overall;
      }
      if (inHit) {
        if (overall > hitPeak) hitPeak = overall;       // track the peak
        else if (overall < hitPeak * 0.5) inHit = false; // decayed → ready for next onset
      }

      // Light smoothing → prev tracks closely so back-to-back hits each show a
      // fresh rise (heavy smoothing would bury the second hit under the first).
      prevOverallEnergy = overall * 0.7 + prevOverallEnergy * 0.3;

      // Calibration capture: log any activity above ambient (incl. missed "du"s)
      if (overall > noiseFloor * 1.2) {
        _micTrace.push({ now, e: overall, flux, floor: noiseFloor, rise: riseLevel, fired });
        if (_micTrace.length > 2000) _micTrace.shift();
      }

      updateMicMeter(overall, noiseFloor + riseLevel, noiseFloor, fired);
    }
  }, 15);
}