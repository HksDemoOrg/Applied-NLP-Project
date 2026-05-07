// ─────────────────────────────────────────────
// audio.js — Tone.js synths, effects, mic, waveform, beat detection
// ─────────────────────────────────────────────

let kickSynth, snareSynth, hihatSynth, clapSynth;
const toneNodes = {};

async function initSynths() {
  if (synthsReady) return;
  await Tone.start();

  function createFxChain(name, synth, initialVol) {
    const eq = new Tone.EQ3({ low: 0, mid: 0, high: 0, lowFrequency: 400, highFrequency: 2500 });
    const filter = new Tone.Filter({ frequency: 20000, type: 'lowpass' });
    const compressor = new Tone.Compressor({ threshold: -24, ratio: 2, attack: 0.02, release: 0.25 });
    const distortion = new Tone.Distortion({ distortion: 0, wet: 0 });
    const reverb = new Tone.Freeverb({ roomSize: 0.5, dampening: 3000 });
    reverb.wet.value = 0;
    const gain = new Tone.Gain(volumeToGain(initialVol));

    // Lightweight chain — compressor, distortion, reverb bypassed until used,
    // prevents audio dropouts from processing 6 nodes of silence per channel.
    synth.chain(eq, filter, gain, Tone.Destination);

    toneNodes[name] = {
      synth, eq, filter, compressor, distortion, reverb, gain,
      _heavyConnected: false
    };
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
}

// Splice compressor+distortion+reverb into chain when first needed
function connectHeavyFx(name) {
  const n = toneNodes[name];
  if (!n || n._heavyConnected) return;
  n.filter.disconnect();
  n.filter.connect(n.compressor);
  n.compressor.connect(n.distortion);
  n.distortion.connect(n.reverb);
  n.reverb.connect(n.gain);
  n._heavyConnected = true;
}

function triggerDrum(type, fromDetection = false) {
  if (!synthsReady || muted[type]) return;

  // In focused mode, only allow the focused instrument to trigger
  if (fromDetection && focusMode !== 'all' && focusMode !== type) return;

  switch(type) {
    case 'kick':  kickSynth.triggerAttackRelease('C1', '8n'); break;
    case 'snare': snareSynth.triggerAttackRelease('16n'); break;
    case 'hihat': hihatSynth.triggerAttackRelease('32n'); break;
    case 'clap':  clapSynth.triggerAttackRelease('16n'); break;
  }

  const pad = document.getElementById('pad' + type[0].toUpperCase() + type.slice(1));
  if (pad) { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 80); }

  if (!fromDetection || focusMode === 'all' || focusMode === type) {
    const pill = document.getElementById('det' + type[0].toUpperCase() + type.slice(1));
    if (pill) { pill.classList.add('active'); setTimeout(() => pill.classList.remove('active'), 150); }
  }

  if (isRecording && recordStart) {
    const t = isPlaying
      ? Tone.Transport.seconds % Tone.Transport.loopEnd
      : (Date.now() - recordStart) / 1000;
    hitLog[type].push(t);
    renderHitMarker(type, t);

    if (isPlaying) {
      Tone.Transport.cancel();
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
