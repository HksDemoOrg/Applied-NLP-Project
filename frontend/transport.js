// ─────────────────────────────────────────────
// transport.js — record/play/clear, scheduling, timeline, playhead, focus
//
// v0.8.1 changes
//   - scheduleAllHits now tracks the event IDs returned by Tone.Transport
//     .schedule() so they can be cleared selectively via clearScheduledHits()
//     instead of nuking the whole Transport with .cancel(). Fixes the
//     hit-stop-kills-pattern desync.
//   - startPlayback / stopPlayback no longer touch Tone.Transport state if
//     a pattern is already playing — they only manage their own scheduled
//     hits. Pattern keeps running.
//   - clearSession now resets BPM, sensitivity, and per-channel volume
//     SLIDER DOM values + readout text, not just internal state. Previously
//     the slider thumbs would stay where the user dragged them while
//     internal state had reverted to defaults — silent state-vs-UI desync.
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
  await Tone.start(); // v0.8.2: unlock AudioContext from this user gesture
  await initSynths();

  if (!isRecording) {
    const ok = await startMic();
    isRecording = true;
    recordStart = Date.now();
    recordingPaused = false; // v0.8.5: fresh recording state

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
    recordingPaused = false; // v0.8.5: clear pause flag when BEATBOX is turned off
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
  Tone.start().catch(() => {}); // v0.8.2: unlock AudioContext from user gesture (state transitions sync)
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

  // Sync slider DOM in case this was a code-driven setVol (LLM, live mode,
  // manual editor) so the UI thumb matches reality.
  const slider = document.getElementById('vol' + type[0].toUpperCase() + type.slice(1) + 'Slider');
  if (slider && parseInt(slider.value) !== val) slider.value = val;

  if (toneNodes[type] && synthsReady) {
    const muted_state = projectState.channels[type].mute;
    toneNodes[type].gain.gain.value = muted_state ? 0 : volumeToGain(val);
  }
}

function setSens(val) {
  sensitivity = parseInt(val);
  document.getElementById('sensVal').textContent = val;
  const slider = document.getElementById('sensSlider');
  if (slider && parseInt(slider.value) !== sensitivity) slider.value = sensitivity;
}

function setBpm(val) {
  bpm = clamp(parseInt(val), 40, 300);
  projectState.bpm = bpm;
  document.getElementById('bpmDisplay').textContent = bpm;
  document.getElementById('bpmVal').textContent = bpm;
  Tone.Transport.bpm.value = bpm;
  // Sync slider DOM too
  const slider = document.getElementById('bpmSlider');
  if (slider && parseInt(slider.value) !== bpm) slider.value = bpm;
}

async function togglePlay() {
  await Tone.start(); // v0.8.2: unlock AudioContext from this user gesture
  await initSynths();

  // v0.8.3: master pause. Hit playback (scheduledHitIds on Tone.Transport)
  // and pattern playback (Tone.Sequence) are independent loop engines that
  // share Tone.Transport. Each stop function leaves Transport alone if the
  // other is using it — symmetric and correct for keeping them separable,
  // but it meant pressing the topbar pause while the pattern was running
  // would clear hits and silently leave the pattern looping. Now: if
  // anything is playing, stop everything; otherwise start hit playback.
  if (isPlaying || patternPlaying) {
    if (isPlaying) stopPlayback();
    if (patternPlaying && typeof stopPatternPlayback === 'function') stopPatternPlayback();
  } else {
    startPlayback();
  }
}

// ─────────────────────────────────────────────
// SCHEDULED-HITS LIFECYCLE
// We track the event IDs returned by Tone.Transport.schedule so we can
// clear ONLY our hits (via Tone.Transport.clear) without disturbing any
// active Tone.Sequence (the pattern playback). Previously, every place
// that wanted to "stop hits" called Tone.Transport.cancel() which wiped
// the pattern Sequence's events too.
// ─────────────────────────────────────────────
let scheduledHitIds = [];

function clearScheduledHits() {
  scheduledHitIds.forEach(id => {
    try { Tone.Transport.clear(id); } catch(e) {}
  });
  scheduledHitIds = [];
}

function scheduleAllHits() {
  // Clear any previously-scheduled hits before re-scheduling, otherwise
  // edits to hitLog would stack rather than replace.
  clearScheduledHits();
  // v0.8.6: schedule using Tone tick-syntax at reference BPM 120 so the
  // tick count for a given hitLog entry is the same regardless of the
  // BPM at the moment scheduleAllHits runs. Without this, an overdub hit
  // detected at BPM 200 would re-schedule everything else at BPM 200's
  // tick rate (4 sec → 2560 ticks instead of 1536), which the v0.8.5
  // ticks/384 playhead would then read at the wrong position.
  const REFERENCE_BPM = 120;
  const ticksPerSec = Tone.Transport.PPQ * (REFERENCE_BPM / 60); // 384
  TRACKS.forEach(type => {
    hitLog[type].forEach(t => {
      const tickPos = Math.round(t * ticksPerSec);
      const id = Tone.Transport.schedule((time) => {
        if (muted[type]) return;
        triggerSynthAt(type, time);
        Tone.getDraw().schedule(() => {
          const pad = document.getElementById('pad' + type[0].toUpperCase() + type.slice(1));
          if (pad) { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 80); }
        }, time);
      }, `${tickPos}i`);
      scheduledHitIds.push(id);
    });
  });
}

function startPlayback() {
  const totalHits = Object.values(hitLog).reduce((a,b) => a+b.length, 0);
  if (totalHits === 0) {
    showToast('Nothing recorded yet');
    addLog('JARVIS', 'Nothing to play — record something first.', null);
    return;
  }

  // If pattern isn't running we can do a hard reset of Transport state.
  // If pattern IS running, leave Transport alone — just clear our own hits
  // and re-schedule. Hits will start firing at whatever Transport position
  // the pattern is currently at; they'll wrap with Transport.loop.
  clearScheduledHits();
  if (!patternPlaying) {
    Tone.Transport.stop();
    Tone.Transport.position = 0;
  }

  const loopLen = TIMELINE_S;
  scheduleAllHits();

  Tone.Transport.loopStart = 0;
  // v0.8.6: lock loopEnd in ticks at reference BPM 120, matching the
  // scheduling convention. If loopEnd is set as bare seconds it would be
  // resolved at whatever BPM was current when startPlayback ran, drifting
  // out of agreement with the (also reference-120) hit schedules.
  Tone.Transport.loopEnd = `${TIMELINE_S * Tone.Transport.PPQ * 120 / 60}i`;
  Tone.Transport.loop = true;
  Tone.Transport.bpm.value = bpm;
  if (Tone.Transport.state !== 'started') Tone.Transport.start('+0.05');

  isPlaying = true;
  recordingPaused = false; // v0.8.5: resume detection + hitLog appends
  document.getElementById('playBtn').textContent = '⏸';
  document.getElementById('playBtn').classList.add('active');
  startPlayhead(loopLen, 'playing');
  showToast('Playing');
  addLog('JARVIS', `Playing ${totalHits} hits, loop: ${loopLen.toFixed(1)}s`, null);
}

function triggerSynthAt(type, time) {
  // If a sample is loaded, play it at the scheduled time.
  if (typeof triggerChannel === 'function' && triggerChannel(type, time)) {
    return;
  }
  // Otherwise fall through to synth
  switch(type) {
    case 'kick':  kickSynth.triggerAttackRelease('C1', '8n', time); break;
    case 'snare': snareSynth.triggerAttackRelease('16n', time); break;
    case 'hihat': hihatSynth.triggerAttackRelease('32n', time); break;
    case 'clap':  clapSynth.triggerAttackRelease('16n', time); break;
  }
}

function stopPlayback() {
  // v0.8.3: capture Transport position BEFORE Tone.Transport.stop() resets
  // .seconds to 0, so we can re-anchor recordStart if BEATBOX is still on.
  const transportPosBeforeStop = Tone.Transport.seconds % TIMELINE_S;

  // Clear ONLY our hits — leave any active pattern Sequence intact.
  clearScheduledHits();

  // Only stop Transport / disable loop if the pattern isn't using them.
  if (!patternPlaying) {
    Tone.Transport.stop();
    Tone.Transport.loop = false;
  }

  isPlaying = false;
  document.getElementById('playBtn').textContent = '▶';
  document.getElementById('playBtn').classList.remove('active');

  if (isRecording) {
    // v0.8.4: re-anchor recordStart so a hit triggered immediately after
    // pause lands at the position where playback stopped, not at total
    // wall-clock-elapsed-since-BEATBOX.
    recordStart = Date.now() - transportPosBeforeStop * 1000;
    // v0.8.5: gate detection + hitLog appends. Without this, the mic
    // detection loop keeps firing on environmental noise long after
    // pause, audibly triggering synths and accumulating drift hits.
    recordingPaused = true;
  }
  stopPlayhead();
  showToast('Stopped');
}

function clearSession() {
  if (isPlaying) stopPlayback();
  if (typeof patternPlaying !== 'undefined' && patternPlaying) stopPatternPlayback();

  isRecording = false;
  stopMic();

  // Now that both playback paths are stopped, full Transport tear-down is safe.
  Tone.Transport.stop();
  Tone.Transport.cancel();
  Tone.Transport.loop = false;
  scheduledHitIds = [];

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

    // Reset volume slider DOM + readout (UI was previously left stale)
    const T = t[0].toUpperCase() + t.slice(1);
    const slider = document.getElementById('vol' + T + 'Slider');
    if (slider) slider.value = initVol;
    const readout = document.getElementById('vol' + T);
    if (readout) readout.textContent = initVol;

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

  // Reset BPM + sensitivity sliders/readouts
  projectState.bpm = 120;
  bpm = 120;
  Tone.Transport.bpm.value = 120;
  document.getElementById('bpmDisplay').textContent = '120';
  document.getElementById('bpmVal').textContent = '120';
  const bpmSlider = document.getElementById('bpmSlider');
  if (bpmSlider) bpmSlider.value = 120;

  sensitivity = 5;
  const sensSlider = document.getElementById('sensSlider');
  if (sensSlider) sensSlider.value = 5;
  const sensVal = document.getElementById('sensVal');
  if (sensVal) sensVal.textContent = '5';

  addLog('JARVIS', 'Session cleared. Choose a focus mode and hit BEATBOX.', null);
  if (typeof renderSequencer === 'function') renderSequencer();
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
      // v0.8.5: BPM-aware playhead. Tone.Transport.seconds advances at
      // wall-clock rate regardless of BPM, but scheduled hits are stored
      // as ticks and fire at BPM-scaled wall-clock times — so at 240 BPM
      // the audio is 2x ahead of a seconds-based playhead. Convert ticks
      // back to "seconds at the reference BPM (120)" so the playhead's
      // visual rate scales with BPM the same way the audio does, and
      // markers (rendered at original recorded-second positions) line up
      // with their audio firings.
      const REFERENCE_BPM = 120;
      const ticksPerRefSec = Tone.Transport.PPQ * (REFERENCE_BPM / 60);
      pos = (Tone.Transport.ticks / ticksPerRefSec) % playheadLoopLen;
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
