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

let kickSynth, snareSynth, hihatSynth, clapSynth;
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

    function createFxChain(name, synth, initialVol) {
      const eq = new Tone.EQ3({ low: 0, mid: 0, high: 0, lowFrequency: 400, highFrequency: 2500 });
      const filter = new Tone.Filter({ frequency: 20000, type: 'lowpass' });
      const compressor = new Tone.Compressor({ threshold: -24, ratio: 2, attack: 0.02, release: 0.25 });
      const distortion = new Tone.Distortion({ distortion: 0 });
      // v0.8.7: set wet explicitly after construction. Tone.js 14.x silently
      // ignores the `wet` option passed to Effect subclass constructors when
      // the AudioContext is still suspended at build time — the internal
      // Signal.setValueAtTime call is a no-op and .value reads back as 0.
      // Explicit post-construction assignment always sticks.
      distortion.wet.value = 1;
      const reverb = new Tone.Freeverb({ roomSize: 0.5, dampening: 3000 });
      reverb.wet.value = 0;
      const gain = new Tone.Gain(volumeToGain(initialVol));

      // v0.8.15: terminate the per-channel chain at the master bus, not
      // at Tone.Destination. The master chain → Destination is wired
      // above before any channel is built.
      synth.chain(eq, filter, compressor, distortion, reverb, gain, masterBusIn);

      toneNodes[name] = { synth, eq, filter, compressor, distortion, reverb, gain };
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
    createFxChain('hihat', hihatSynth, CHANNEL_INIT_VOLS.hihat);

    clapSynth = new Tone.NoiseSynth({
      noise: { type:'pink' },
      envelope: { attack:0.001, decay:0.09, sustain:0, release:0.04 }
    });
    createFxChain('clap', clapSynth, CHANNEL_INIT_VOLS.clap);

    synthsReady = true;
    initPlugins();
  })();
  return _initSynthsPromise;
}

// `connectHeavyFx` removed — chain is fully wired at init.
// Callers in api.js have been updated to no longer reference it.

function triggerDrum(type, fromDetection = false) {
  if (!synthsReady || muted[type]) return;

  // In focused mode, only allow the focused instrument to trigger
  if (fromDetection && focusMode !== 'all' && focusMode !== type) return;

  // If a sample is loaded for this channel, play it instead of the synth.
  // triggerChannel returns true if it played; false means fall through to synth.
  const playedSample = (typeof triggerChannel === 'function') && triggerChannel(type);

  if (!playedSample) {
    switch(type) {
      case 'kick':  kickSynth.triggerAttackRelease('C1', '8n'); break;
      case 'snare': snareSynth.triggerAttackRelease('16n'); break;
      case 'hihat': hihatSynth.triggerAttackRelease('32n'); break;
      case 'clap':  clapSynth.triggerAttackRelease('16n'); break;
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

  function draw() {
    animFrameId = requestAnimationFrame(draw);
    canvas.width  = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    if (!analyser) return;

    const buf = new Uint8Array(analyser.frequencyBinCount);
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

function startDetection() {
  if (detectIntervalId) { clearInterval(detectIntervalId); detectIntervalId = null; }
  if (!analyser) return;

  const localAnalyser = analyser;
  const localCtx = audioCtx;
  const bufLen = localAnalyser.frequencyBinCount;
  const sampleRate = localCtx.sampleRate;
  const freqBuf = new Float32Array(bufLen);

  Object.keys(prevEnergy).forEach(k => prevEnergy[k] = 0);
  let prevOverallEnergy = 0;
  let inOnset = false;
  let onsetSilenceCounter = 0;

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

    if (focusMode === 'all') {
      // ALL MODE: frequency band classification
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
    } else {
      // FOCUSED MODE: onset detection only
      const overall = getOverallEnergy();
      const ONSET_THRESH = 0.025 / sf;
      const DELTA_THRESH = 0.015 / sf;
      const delta = overall - prevOverallEnergy;
      const cooldownOk = (now - lastHit[focusMode]) > COOLDOWN[focusMode];

      if (!inOnset && delta > DELTA_THRESH && overall > ONSET_THRESH && cooldownOk) {
        inOnset = true;
        onsetSilenceCounter = 0;
        lastHit[focusMode] = now;
        triggerDrum(focusMode, true);
      }

      if (inOnset) {
        if (overall < ONSET_THRESH * 0.4) {
          onsetSilenceCounter++;
          if (onsetSilenceCounter > 3) inOnset = false;
        } else {
          onsetSilenceCounter = 0;
        }
      }

      prevOverallEnergy = overall * 0.55 + prevOverallEnergy * 0.45;
    }
  }, 15);
}