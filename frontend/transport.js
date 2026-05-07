// ─────────────────────────────────────────────
// transport.js — record/play/clear, scheduling, timeline, playhead, focus
// ─────────────────────────────────────────────

const FOCUS_COLORS = {
  all:   { color:'var(--lime)',   label:'ALL INSTRUMENTS', bg:'rgba(204,255,0,0.08)',  border:'rgba(204,255,0,0.3)' },
  kick:  { color:'var(--orange)', label:'KICK ONLY',       bg:'rgba(255,107,53,0.08)', border:'rgba(255,107,53,0.3)' },
  snare: { color:'var(--yellow)', label:'SNARE ONLY',      bg:'rgba(255,210,63,0.08)', border:'rgba(255,210,63,0.3)' },
  hihat: { color:'var(--green)',  label:'HI-HAT ONLY',     bg:'rgba(6,255,165,0.08)',  border:'rgba(6,255,165,0.3)' },
  clap:  { color:'var(--purple)', label:'CLAP ONLY',       bg:'rgba(123,97,255,0.08)', border:'rgba(123,97,255,0.3)' },
};

function setFocus(mode) {
  focusMode = mode;

  // Reset detection energy buffers so first hit after switch isn't eaten
  Object.keys(prevEnergy).forEach(k => prevEnergy[k] = 0);

  document.querySelectorAll('.focus-btn').forEach(b => {
    b.className = 'focus-btn';
    const id = b.id.replace('focus-','');
    if (id === mode) b.classList.add(`selected-${mode}`);
  });

  const ind = document.getElementById('focusIndicator');
  const fc  = FOCUS_COLORS[mode];
  ind.textContent = fc.label;
  ind.style.color = fc.color;
  ind.style.borderColor = fc.border;
  ind.style.background = fc.bg;

  TRACKS.forEach(t => {
    const pill = document.getElementById('det' + t[0].toUpperCase() + t.slice(1));
    pill.style.opacity = (mode === 'all' || mode === t) ? '1' : '0.2';
  });

  showToast(`Recording: ${fc.label}`);
  emitCode(`setFocus('${mode}') // detect ${fc.label.toLowerCase()} only`);
  addLog('JARVIS', `Focused on ${fc.label.toLowerCase()}. Beatbox only that sound now.`, null);
}

// ─────────────────────────────────────────────
// RECORD TOGGLE
// ─────────────────────────────────────────────
async function toggleRecord() {
  await initSynths();

  if (!isRecording) {
    const ok = await startMic();
    isRecording = true;
    recordStart = Date.now();

    startPlayhead(TIMELINE_S, 'recording');

    document.getElementById('recordBtn').classList.add('recording');
    document.getElementById('recordLabel').textContent = 'STOP';
    document.getElementById('statusDot').className = 'status-dot recording';

    const focusLabel = FOCUS_COLORS[focusMode].label;
    addLog('YOU', `Started recording — ${focusLabel}`, null);
    addLog('JARVIS', ok
      ? `Listening for ${focusLabel.toLowerCase()}. Beatbox now.`
      : 'Mic unavailable. Use the pads.', null);
    showToast(ok ? `◉ Recording ${focusLabel}` : 'Use pads — mic denied');
    emitCode(`// ─── Take ${Date.now()} ───\nstartRecording('${focusMode}')`);

  } else {
    isRecording = false;
    stopMic();

    if (!isPlaying) stopPlayhead();

    document.getElementById('recordBtn').classList.remove('recording');
    document.getElementById('recordLabel').textContent = 'BEATBOX';
    document.getElementById('statusDot').className = 'status-dot active';
    setTimeout(() => document.getElementById('statusDot').className = 'status-dot', 2000);

    const total = Object.values(hitLog).reduce((a,b) => a+b.length, 0);
    const used  = TRACKS.filter(t => hitLog[t].length > 0);
    addLog('JARVIS',
      `Recorded ${total} hits. Tracks: ${used.join(', ') || 'none'}.`,
      `${hitLog.kick.length}K · ${hitLog.snare.length}S · ${hitLog.hihat.length}HH · ${hitLog.clap.length}CL`
    );
    emitCode(`stopRecording() // ${total} hits logged`);
    showToast(`${total} hits recorded`);
  }
}

// ─────────────────────────────────────────────
// MANUAL / CONTROLS
// ─────────────────────────────────────────────
function manualHit(type) {
  if (!synthsReady) { initSynths().then(() => triggerDrum(type)); }
  else triggerDrum(type);
}

function toggleMute(type) {
  muted[type] = !muted[type];
  projectState.channels[type].mute = muted[type];
  document.getElementById(`mute-${type}`).classList.toggle('muted', muted[type]);
  if (toneNodes[type] && synthsReady) {
    toneNodes[type].gain.gain.value = muted[type] ? 0 : volumeToGain(projectState.channels[type].volume);
  }
  showToast(`${type.toUpperCase()} ${muted[type] ? 'muted' : 'unmuted'}`);
  emitCode(`toggleMute('${type}')`);
}

function setVol(type, val) {
  val = clamp(parseInt(val), 0, 100);
  document.getElementById('vol' + type[0].toUpperCase() + type.slice(1)).textContent = val;
  projectState.channels[type].volume = val;
  if (toneNodes[type] && synthsReady) {
    const muted_state = projectState.channels[type].mute;
    toneNodes[type].gain.gain.value = muted_state ? 0 : volumeToGain(val);
  }
}

function setSens(val) {
  sensitivity = parseInt(val);
  document.getElementById('sensVal').textContent = val;
}

function setBpm(val) {
  bpm = clamp(parseInt(val), 40, 300);
  projectState.bpm = bpm;
  document.getElementById('bpmDisplay').textContent = bpm;
  document.getElementById('bpmVal').textContent = bpm;
  Tone.Transport.bpm.value = bpm;
}

async function togglePlay() {
  await initSynths();
  if (isPlaying) {
    stopPlayback();
  } else {
    startPlayback();
  }
}

function startPlayback() {
  const totalHits = Object.values(hitLog).reduce((a,b) => a+b.length, 0);
  if (totalHits === 0) {
    showToast('Nothing recorded yet');
    addLog('JARVIS', 'Nothing to play — record something first.', null);
    return;
  }

  Tone.Transport.cancel();
  Tone.Transport.stop();
  Tone.Transport.position = 0;

  const loopLen = TIMELINE_S;

  scheduleAllHits();

  Tone.Transport.loopStart = 0;
  Tone.Transport.loopEnd = loopLen;
  Tone.Transport.loop = true;
  Tone.Transport.bpm.value = bpm;
  Tone.Transport.start('+0.05');

  isPlaying = true;
  document.getElementById('playBtn').textContent = '⏸';
  document.getElementById('playBtn').classList.add('active');
  startPlayhead(loopLen, 'playing');
  showToast('Playing');
  addLog('JARVIS', `Playing ${totalHits} hits, loop: ${loopLen.toFixed(1)}s`, null);
}

function scheduleAllHits() {
  TRACKS.forEach(type => {
    hitLog[type].forEach(t => {
      Tone.Transport.schedule((time) => {
        if (muted[type]) return;
        triggerSynthAt(type, time);
        Tone.getDraw().schedule(() => {
          const pad = document.getElementById('pad' + type[0].toUpperCase() + type.slice(1));
          if (pad) { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 80); }
        }, time);
      }, t);
    });
  });
}

function triggerSynthAt(type, time) {
  switch(type) {
    case 'kick':  kickSynth.triggerAttackRelease('C1', '8n', time); break;
    case 'snare': snareSynth.triggerAttackRelease('16n', time); break;
    case 'hihat': hihatSynth.triggerAttackRelease('32n', time); break;
    case 'clap':  clapSynth.triggerAttackRelease('16n', time); break;
  }
}

function stopPlayback() {
  Tone.Transport.stop();
  Tone.Transport.cancel();
  Tone.Transport.loop = false;
  isPlaying = false;
  document.getElementById('playBtn').textContent = '▶';
  document.getElementById('playBtn').classList.remove('active');
  stopPlayhead();
  showToast('Stopped');
}

function clearSession() {
  if (isPlaying) stopPlayback();

  isRecording = false;
  stopMic();

  Tone.Transport.stop();
  Tone.Transport.cancel();
  Tone.Transport.loop = false;

  document.getElementById('recordBtn').classList.remove('recording');
  document.getElementById('recordLabel').textContent = 'BEATBOX';
  document.getElementById('playBtn').textContent = '▶';
  document.getElementById('playBtn').classList.remove('active');
  document.getElementById('statusDot').className = 'status-dot';

  TRACKS.forEach(t => {
    hitLog[t] = [];
    muted[t] = false;
    const c = document.getElementById(`clips-${t}`);
    if (c) c.innerHTML = '';
    const muteBtn = document.getElementById(`mute-${t}`);
    if (muteBtn) muteBtn.classList.remove('muted');

    const initVol = CHANNEL_INIT_VOLS[t];
    projectState.channels[t] = { ...defaultChannel(), volume: initVol };

    if (toneNodes[t] && synthsReady) {
      toneNodes[t].gain.gain.value = volumeToGain(initVol);
      toneNodes[t].filter.frequency.value = 20000;
      toneNodes[t].eq.low.value = 0;
      toneNodes[t].eq.mid.value = 0;
      toneNodes[t].eq.high.value = 0;
      toneNodes[t].compressor.threshold.value = -24;
      toneNodes[t].compressor.ratio.value = 2;
      toneNodes[t].compressor.attack.value = 0.02;
      toneNodes[t].compressor.release.value = 0.25;
      toneNodes[t].reverb.roomSize.value = 0.5;
      toneNodes[t].reverb.wet.value = 0;
      toneNodes[t].distortion.distortion = 0;
      toneNodes[t].distortion.wet.value = 0;
    }
  });

  projectState.bpm = 120;
  bpm = 120;
  Tone.Transport.bpm.value = 120;
  document.getElementById('bpmDisplay').textContent = '120';
  document.getElementById('bpmVal').textContent = '120';

  addLog('JARVIS', 'Session cleared. Choose a focus mode and hit BEATBOX.', null);
  emitCode('clearAll()');
  showToast('Cleared');
}

// ─────────────────────────────────────────────
// TIMELINE
// ─────────────────────────────────────────────
function buildTimeline() {
  const ruler = document.getElementById('barRuler');
  ruler.innerHTML = '';
  for (let i = 1; i <= 16; i++) {
    const m = document.createElement('div');
    m.className = 'bar-marker';
    m.textContent = i;
    ruler.appendChild(m);
  }

  const container = document.getElementById('tracksContainer');
  container.innerHTML = '';
  const playheadLine = document.createElement('div');
  playheadLine.id = 'playheadLine';
  playheadLine.style.cssText = `
    position:absolute; top:0; bottom:0; width:2px;
    background:var(--lime); z-index:10; left:0%;
    display:none; pointer-events:none;
    box-shadow:0 0 6px rgba(204,255,0,0.5);
  `;
  container.appendChild(playheadLine);
  TRACKS.forEach(type => {
    const row = document.createElement('div');
    row.className = 'track-row';
    row.id = `track-${type}`;
    row.innerHTML = `
      <div class="track-info">
        <div class="track-color-bar" style="background:${COLORS[type]}"></div>
        <div>
          <div class="track-name">${type.toUpperCase()}</div>
          <div class="track-type">BEATBOX</div>
        </div>
        <button class="track-mute" id="mute-${type}" onclick="toggleMute('${type}')">M</button>
      </div>
      <div class="track-clips" id="clips-${type}"></div>
    `;
    container.appendChild(row);
  });
}

function renderHitMarker(type, t) {
  const clips = document.getElementById(`clips-${type}`);
  if (!clips) return;
  const pct = Math.min((t / TIMELINE_S) * 100, 99.5);
  const m = document.createElement('div');
  m.className = 'hit-marker';
  m.style.cssText = `left:${pct}%; background:${COLORS[type]}; box-shadow:0 0 4px ${COLORS[type]}`;
  clips.appendChild(m);
}

// ─────────────────────────────────────────────
// PLAYHEAD LINE
// ─────────────────────────────────────────────
let playheadRafId = null;
let playheadLoopLen = TIMELINE_S;
let playheadMode = 'off';

function startPlayhead(loopLen, mode) {
  playheadLoopLen = loopLen || TIMELINE_S;
  playheadMode = mode || 'playing';
  const line = document.getElementById('playheadLine');
  if (line) line.style.display = 'block';
  if (playheadRafId) cancelAnimationFrame(playheadRafId);

  function tick() {
    playheadRafId = requestAnimationFrame(tick);

    let pos;
    if (playheadMode === 'recording') {
      pos = (Date.now() - recordStart) / 1000;
      if (pos > TIMELINE_S) pos = TIMELINE_S;
    } else {
      pos = Tone.Transport.seconds % playheadLoopLen;
    }

    const pct = pos / TIMELINE_S;
    const line = document.getElementById('playheadLine');
    if (line) {
      const container = document.getElementById('tracksContainer');
      const clipsWidth = container.offsetWidth - 140;
      const pixelPos = 140 + (pct * clipsWidth);
      line.style.left = pixelPos + 'px';
    }
  }
  tick();
}

function stopPlayhead() {
  if (playheadRafId) { cancelAnimationFrame(playheadRafId); playheadRafId = null; }
  playheadMode = 'off';
  const line = document.getElementById('playheadLine');
  if (line) {
    line.style.left = '140px';
    line.style.display = 'none';
  }
}
