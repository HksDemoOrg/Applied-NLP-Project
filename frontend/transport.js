// ─────────────────────────────────────────────
// transport.js — record/play/clear, scheduling, timeline, playhead, focus
//
// v0.8.9 changes
//   - Hit editing on the timeline. Click empty space on a track-clips row
//     to add a hit at that time on that channel; click an existing marker
//     to delete it. addHit / removeHit / renderAllMarkers are also exposed
//     via buildApi so the LLM can phrase "add a kick on beat 2".
//   - renderHitMarker now stores data-t on each marker DOM node so deletion
//     can find the exact hitLog entry (closest within 10ms) without
//     depending on render order or array indices.
//   - If playback is active when a hit is edited, scheduleAllHits is
//     re-run so the change is audible on the current loop iteration.
//
// v0.8.8 changes
//   - stopPlayback re-anchor now uses ticks/384 (musical-at-reference-120)
//     instead of Tone.Transport.seconds (wall-clock). Aligns with the
//     v0.8.5 playhead and v0.8.6 scheduling frames so post-pause hits
//     land where the user perceived the pause at any BPM. (Note: with
//     the v0.8.5 recordingPaused gate this re-anchor is currently never
//     read — every path that reads recordStart is either gated out by
//     recordingPaused or overwritten by toggleRecord. Kept correct for
//     when that gating logic changes; cheap insurance.)
//   - clearSession no longer resets distortion.wet.value to 0. That was
//     undoing the v0.8.7 fix on every CLEAR press, silencing the
//     distortion stage until next init.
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
// v0.10: two ways to record. toggleRecord(true) = BEATBOX (mic → detected
// hits, asks for mic permission). togglePadRecord() = REC: records what you
// play on the pads / keys / sampler, and never touches the microphone.
// Either button stops the take that is running.
let recordUsesMic = true;
function togglePadRecord() { return toggleRecord(isRecording ? recordUsesMic : false); }
function _resetRecordButtons() {
  const b = document.getElementById('recordBtn'), l = document.getElementById('recordLabel');
  const pb = document.getElementById('padRecBtn'), pl = document.getElementById('padRecLabel');
  if (b) b.classList.remove('recording');
  if (l) l.textContent = 'BEATBOX';
  if (pb) pb.classList.remove('recording');
  if (pl) pl.textContent = 'REC';
}

async function toggleRecord(useMic) {
  if (useMic === undefined) useMic = true;
  await Tone.start(); // v0.8.2: unlock AudioContext from this user gesture
  await initSynths();

  if (!isRecording) {
    // v0.8.9 undo: snapshot once at take start. Per-detection hitLog pushes
    // during the take are NOT individually snapshotted — undo rolls back
    // the entire take, which matches DAW expectations.
    if (typeof pushUndo === 'function') pushUndo();
    recordUsesMic = !!useMic;
    const ok = recordUsesMic ? await startMic() : true;
    isRecording = true;
    recordStart = Date.now();
    recordingPaused = false; // v0.8.5: fresh recording state

    // v0.8.18: a fresh take must start at the timeline origin. triggerDrum
    // timestamps hits via Tone.Transport.ticks whenever isPlaying is true, so
    // if playback was left running (record → stop → PLAY → record again) the
    // new take would punch in at the current loop position instead of t≈0.
    // Rewind the Transport so the take records from the top regardless of
    // branch. Leave it alone if a sequencer pattern owns the Transport.
    if (!patternPlaying) Tone.Transport.position = 0;

    startPlayhead(TIMELINE_S, 'recording');

    document.getElementById(recordUsesMic ? 'recordBtn' : 'padRecBtn').classList.add('recording');
    document.getElementById(recordUsesMic ? 'recordLabel' : 'padRecLabel').textContent = 'STOP';
    document.getElementById('statusDot').className = 'status-dot recording';

    if (!recordUsesMic) {
      addLog('YOU', 'Started recording — pads', null);
      addLog('JARVIS', 'Recording pads (no mic). Play Q W E A, click the pads, or the sampler keys Z…, ' +
        'press ▶ first to play along with the beat. R or REC stops.', null);
      showToast('● REC pads');
      emitCode(`// ─── Take ${Date.now()} ───\nstartRecording('pads')`);
      return;
    }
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
    if (recordUsesMic) stopMic();

    if (!isPlaying) stopPlayhead();

    _resetRecordButtons();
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
  const src = (typeof channelSource !== 'undefined') ? channelSource[type] : null;

  // Loop-clip channels are momentary (hold-to-play): start the player once on
  // press and stop on release. We bypass triggerDrum here — its stop()+start()
  // restarts the clip on every press event (so a held pad stuttered "from the
  // start over and over") and its .hit-class flash churns layout. The _held
  // guard makes repeated pointerdowns during a single hold idempotent.
  if (src && src.isClip && src.player) {
    if (src._held) return;
    src._held = true;
    const play = () => { try { src.player.stop(); src.player.start(); } catch(e) {} };
    if (!synthsReady) initSynths().then(play); else play();
    return;
  }

  if (!synthsReady) { initSynths().then(() => triggerDrum(type)); }
  else triggerDrum(type);
}

// Pad release for loop-clip channels: stop the held clip. No-ops for synth /
// short-sample channels (they ring out naturally). Idempotent — safe to call
// from the pad's own pointerup AND the global document pointerup backstop.
function releaseHit(type) {
  const src = (typeof channelSource !== 'undefined') ? channelSource[type] : null;
  if (src && src.isClip && src.player && src._held) {
    src._held = false;
    try { src.player.stop(); } catch(e) {}
    return true;
  }
  return false;
}

// Backstop: release every held clip on any pointerup, anywhere. The pad's own
// pointerup can be missed if the pointer is released after drifting off the
// pad (no pointer capture set), which left long clips playing to the end.
document.addEventListener('pointerup', () => {
  if (typeof channelSource === 'undefined') return;
  TRACKS.forEach(t => { if (channelSource[t] && channelSource[t]._held) releaseHit(t); });
});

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

// ─────────────────────────────────────────────
// v0.8.15 — HIT SELECTION (shift-click marker, Delete to remove)
//
// We key by stringified type+time to avoid object identity headaches when
// hitLog entries are spliced/sorted/rewritten across drags and quantizes.
// On render, renderHitMarker checks selection membership and adds a class.
// ─────────────────────────────────────────────
const selectedHits = new Set();
function _selKey(type, t) { return `${type}:${t.toFixed(4)}`; }

function toggleHitSelection(type, t) {
  const k = _selKey(type, t);
  if (selectedHits.has(k)) selectedHits.delete(k);
  else selectedHits.add(k);
  // Cheap: just re-render that channel's markers to reflect new state.
  renderAllMarkers(type);
}

function clearHitSelection() {
  if (selectedHits.size === 0) return;
  // Re-render any track that had selected hits
  const tracksToRerender = new Set();
  selectedHits.forEach(k => tracksToRerender.add(k.split(':')[0]));
  selectedHits.clear();
  tracksToRerender.forEach(t => renderAllMarkers(t));
}

function deleteSelectedHits() {
  if (selectedHits.size === 0) {
    showToast('Nothing selected');
    return;
  }
  // Single undo step for the whole batch.
  if (typeof startBatch === 'function') startBatch();
  // Snapshot keys to avoid mutating during iteration via removeHit's renders.
  const toDelete = Array.from(selectedHits);
  toDelete.forEach(k => {
    const [type, tStr] = k.split(':');
    const t = parseFloat(tStr);
    // Use the existing closest-within-TOL match path.
    let bestIdx = -1, bestDist = Infinity;
    hitLog[type].forEach((h, i) => {
      const d = Math.abs(hitT(h) - t);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    });
    if (bestIdx !== -1 && bestDist <= REMOVE_TOL_S) {
      hitLog[type].splice(bestIdx, 1);
    }
  });
  selectedHits.clear();
  TRACKS.forEach(t => renderAllMarkers(t));
  if (isPlaying) scheduleAllHits();
  if (typeof endBatch === 'function') endBatch();
  addLog('JARVIS', `Deleted ${toDelete.length} selected hits`, null);
  showToast(`Deleted ${toDelete.length}`);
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
    hitLog[type].forEach(h => {
      // v0.8.12: hitLog entries are {t, v} objects (tolerates legacy
      // bare-number entries via hitT/hitV helpers).
      const t = hitT(h);
      const v = hitV(h);
      const tickPos = Math.round(t * ticksPerSec);
      const id = Tone.Transport.schedule((time) => {
        if (muted[type]) return;
        triggerSynthAt(type, time, v);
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
  // B1 fix: wake the AudioContext from this user gesture. Without it, pressing
  // ▶ on a cold/suspended context plays SILENTLY with no error (Chrome autoplay
  // lock) — the worst on-stage failure. Pad presses already did this; now ▶ is
  // a valid first-action warmup too. Fire-and-forget (never await — CLAUDE.md).
  if (typeof Tone !== 'undefined') Tone.start().catch(() => {});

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
  startMetronome(); // v0.8.16
  showToast('Playing');
  addLog('JARVIS', `Playing ${totalHits} hits, loop: ${loopLen.toFixed(1)}s`, null);
}

// ─────────────────────────────────────────────
// v0.8.16 — VISUAL METRONOME
//
// Pulses the .metronome-dot every quarter note while the transport is
// running. Uses Tone.Transport.scheduleRepeat ('4n') anchored at musical
// position 0, so the dot stays musically in sync regardless of BPM
// changes mid-playback. Tone.getDraw().schedule defers the DOM tweak to
// requestAnimationFrame so we don't fight the audio callback's deadline.
// ─────────────────────────────────────────────
let _metronomeId = null;
function startMetronome() {
  if (_metronomeId !== null) return;
  _metronomeId = Tone.Transport.scheduleRepeat((time) => {
    Tone.getDraw().schedule(() => {
      const dot = document.getElementById('metronomeDot');
      if (!dot) return;
      dot.classList.add('beat');
      setTimeout(() => dot.classList.remove('beat'), 90);
    }, time);
  }, '4n', 0);
}
function stopMetronome() {
  if (_metronomeId === null) return;
  try { Tone.Transport.clear(_metronomeId); } catch(e) {}
  _metronomeId = null;
  const dot = document.getElementById('metronomeDot');
  if (dot) dot.classList.remove('beat');
}

// ─────────────────────────────────────────────
// v0.8.16 — TAP TEMPO
//
// Click the TAP button (or press 't') N≥2 times; we compute the average
// inter-tap interval and derive BPM. Taps older than TAP_WINDOW_MS are
// dropped so a rough first tap doesn't poison subsequent measurements.
// The BPM is clamped to a sensible range; the existing setBpm path
// applies it to Tone.Transport and the UI.
// ─────────────────────────────────────────────
let _tapTimes = [];
const TAP_WINDOW_MS = 2400;
function tapTempo() {
  const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  _tapTimes = _tapTimes.filter(t => now - t < TAP_WINDOW_MS);
  _tapTimes.push(now);

  // Brief visual ack on the button
  const btn = document.getElementById('tapBtn');
  if (btn) {
    btn.classList.add('active');
    setTimeout(() => btn.classList.remove('active'), 80);
  }

  if (_tapTimes.length < 2) {
    showToast(`tap... (${_tapTimes.length}/2)`);
    return;
  }
  const intervals = [];
  for (let i = 1; i < _tapTimes.length; i++) intervals.push(_tapTimes[i] - _tapTimes[i - 1]);
  const avgMs = intervals.reduce((s, x) => s + x, 0) / intervals.length;
  const derivedBpm = clamp(Math.round(60000 / avgMs), 40, 300);
  if (typeof setBpm === 'function') setBpm(derivedBpm);
  showToast(`Tap → ${derivedBpm} BPM`);
}

function triggerSynthAt(type, time, velocity) {
  // v0.8.12: velocity (0..1) — Tone's triggerAttackRelease takes it as
  // the trailing arg on all relevant synths. For sample channels we route
  // through triggerChannel which scales player.volume in dB.
  if (typeof velocity !== 'number') velocity = 1;
  if (typeof triggerChannel === 'function' && triggerChannel(type, time, velocity)) {
    return;
  }
  // Otherwise fall through to synth
  switch(type) {
    case 'kick':  kickSynth.triggerAttackRelease('C1', '8n', time, velocity); break;
    case 'snare': snareSynth.triggerAttackRelease('16n', time, velocity); break;
    // MetalSynth enforces a monotonic schedule on its internal frequency Signal:
    // a scheduled trigger at a time <= the synth's last-scheduled time throws
    // ("time must be >= last scheduled time") and produces NO sound. That happens
    // on loop wraps, addHit-while-playing re-scheduling, and when the sequencer +
    // hit-log both drive this one shared synth. Clearing the signal's scheduled
    // values at `time` first re-seats the timeline so the trigger fires on-beat.
    // (NoiseSynth snare/clap and MembraneSynth kick have no such constraint.)
    case 'hihat':
      // MetalSynth pitfalls combine here: (1) it enforces a monotonic schedule
      // on its frequency Signal, so a scheduled trigger at time <= the last
      // scheduled time throws "time must be >= last scheduled time" and is
      // silently aborted; (2) repeated scheduled triggers leave that Signal
      // ramped down toward ~16 Hz (sub-audible). Re-seating the base frequency
      // at `time` before each trigger fixes both: cancelScheduledValues clears
      // the stale monotonic timeline, and setValueAtTime restores audible pitch.
      // 400 mirrors the constructor value in audio.js (which is dropped under a
      // suspended context — see CLAUDE.md). The live pad path triggers at "now"
      // and never trips this, which is why pad presses always sounded.
      try {
        hihatSynth.frequency.cancelScheduledValues(time);
        hihatSynth.frequency.setValueAtTime(400, time);
      } catch (e) {}
      hihatSynth.triggerAttackRelease('32n', time, velocity);
      break;
    case 'clap':  triggerClapBurst(clapSynth, time, velocity); break;
  }
}

function stopPlayback() {
  // v0.8.3: capture Transport position BEFORE Tone.Transport.stop() resets
  // it, so we can re-anchor recordStart if BEATBOX is still on.
  // v0.8.8: previously this used Tone.Transport.seconds (wall-clock), but
  // since v0.8.5/v0.8.6 the playhead and hit scheduling both live in the
  // "ticks at reference BPM 120" coordinate frame. At BPM != 120, wall-clock
  // and reference-120 musical position diverge — re-anchoring to wall-clock
  // made hits triggered immediately after pause land at the wrong spot on
  // the visual timeline. Converting via ticks/384 keeps the re-anchor in
  // the same frame as the playhead.
  const REFERENCE_TICKS_PER_SEC = Tone.Transport.PPQ * 120 / 60; // 384
  const transportPosBeforeStop =
    (Tone.Transport.ticks / REFERENCE_TICKS_PER_SEC) % TIMELINE_S;

  // Clear ONLY our hits — leave any active pattern Sequence intact.
  clearScheduledHits();

  // Only stop Transport / disable loop if the pattern isn't using them.
  if (!patternPlaying) {
    Tone.Transport.stop();
    Tone.Transport.loop = false;
  }

  // Stop any in-flight sample players. Long loop-stems otherwise keep ringing
  // to the end of their buffer after the transport stops, since stopping the
  // Transport only cancels future triggers, not an already-started Player.
  if (typeof channelSource !== 'undefined') {
    TRACKS.forEach(t => {
      const p = channelSource[t] && channelSource[t].player;
      if (p) { try { p.stop(); } catch(e) {} }
    });
  }

  // (v0.9.1: loop lanes deliberately keep playing through ▶/⏸ — they're
  // free-running and independent of the beat. Only ⏹ CLEAR wipes them.)

  isPlaying = false;
  document.getElementById('playBtn').textContent = '▶';
  document.getElementById('playBtn').classList.remove('active');
  stopMetronome(); // v0.8.16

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
  if (typeof pushUndo === 'function') pushUndo(); // v0.8.9 — accidental CLEAR is recoverable
  if (isPlaying) stopPlayback();
  if (typeof patternPlaying !== 'undefined' && patternPlaying) stopPatternPlayback();

  isRecording = false;
  stopMic();

  // Now that both playback paths are stopped, full Transport tear-down is safe.
  Tone.Transport.stop();
  Tone.Transport.cancel();
  Tone.Transport.loop = false;
  scheduledHitIds = [];

  // v0.9.1: CLEAR means the whole session — wipe the mic loop tracks too.
  if (typeof looperOnClearSession === 'function') looperOnClearSession();

  _resetRecordButtons();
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
      // v0.8.8: was `wet.value = 0`, which silently undid the v0.8.7 fix
      // every time the user pressed CLEAR. After clearSession the dry/wet
      // gate would be closed even though `distortion = 0` already makes
      // the node a no-op. Match init: keep wet open at 1 so subsequent
      // pluginSetParam('saturation', 'Drive', N) actually audibly bites.
      // The Decapitator Mix default is 100 → wet 1, so this also keeps
      // the plugin _values and Tone node in sync after clear.
      toneNodes[t].distortion.wet.value = 1;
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

    // v0.8.9: click empty space on this channel's clip area to add a hit
    // at that time. Marker clicks stopPropagation, so a click landing on
    // an existing marker won't double-fire add+remove.
    const clipsEl = row.querySelector(`#clips-${type}`);
    clipsEl.addEventListener('click', (e) => {
      const rect = clipsEl.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const t = (x / rect.width) * TIMELINE_S;
      addHit(type, t);
    });
  });

  // v0.9.1: the four free-running mic loop lanes live under the drum rows.
  // buildTimeline wipes tracksContainer, so re-create them on every rebuild
  // (existing takes re-render into the fresh DOM).
  if (typeof buildLooperLanes === 'function') buildLooperLanes();
}

function renderHitMarker(type, t, v) {
  const clips = document.getElementById(`clips-${type}`);
  if (!clips) return;
  if (typeof v !== 'number') v = 1;
  const pct = Math.min((t / TIMELINE_S) * 100, 99.5);
  const m = document.createElement('div');
  m.className = 'hit-marker';
  // v0.8.15: reflect selection state visually
  if (selectedHits.has(_selKey(type, t))) m.classList.add('selected');
  // v0.8.9: record t on the marker so click-to-delete can find the exact
  // hitLog entry without relying on DOM position (markers can be re-rendered
  // in any order; sort changes; etc.). 4-decimal precision = 0.1ms resolution.
  m.dataset.t = t.toFixed(4);
  m.dataset.type = type;
  m.dataset.v = v.toFixed(3);
  // v0.8.12: marker height encodes velocity (full = v 1.0, half = 0.5, etc).
  // We do this via CSS custom property so :hover and .dragging rules can
  // still inflate width without fighting inline height.
  const heightPct = Math.max(20, v * 100); // floor at 20% so v≈0 hits are still clickable
  m.style.cssText =
    `left:${pct}%; height:${heightPct}%; top:${(100 - heightPct) / 2}%; bottom:auto;` +
    `background:${COLORS[type]}; box-shadow:0 0 4px ${COLORS[type]}`;

  // v0.8.11: drag-to-move. v0.8.12: also drag-vertically to set velocity.
  // v0.8.15: shift+click toggles selection (no delete, no drag).
  // Axis is resolved on the first move past DRAG_THRESHOLD_PX — whichever
  // of |dx|/|dy| crosses first wins, then locks for the rest of the drag.
  // Below threshold and released = click (delete, unless shift held).
  const DRAG_THRESHOLD_PX = 3;
  const VEL_RANGE_PX      = 60;  // 60px = full 0..1 velocity sweep
  m.addEventListener('click', (e) => e.stopPropagation()); // logic in mouseup below
  m.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    e.preventDefault(); // avoid text selection during drag

    // v0.8.15: shift+click is a pure selection toggle — no drag, no delete.
    if (e.shiftKey) {
      toggleHitSelection(type, parseFloat(m.dataset.t));
      return;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const startT = parseFloat(m.dataset.t);
    const startV = parseFloat(m.dataset.v);
    const containerRect = clips.getBoundingClientRect();
    let didDrag = false;
    let axis = null; // 'time' | 'velocity'
    m.classList.add('dragging');

    const onMove = (em) => {
      const dx = em.clientX - startX;
      const dy = em.clientY - startY;
      if (!didDrag) {
        const absX = Math.abs(dx), absY = Math.abs(dy);
        if (absX > DRAG_THRESHOLD_PX || absY > DRAG_THRESHOLD_PX) {
          didDrag = true;
          axis = absX >= absY ? 'time' : 'velocity';
        } else {
          return;
        }
      }
      if (axis === 'time') {
        const newX = em.clientX - containerRect.left;
        const newT = clamp((newX / containerRect.width) * TIMELINE_S, 0, TIMELINE_S);
        const newPct = Math.min((newT / TIMELINE_S) * 100, 99.5);
        m.style.left = `${newPct}%`;
        m.dataset.t = newT.toFixed(4);
      } else {
        // Drag UP (dy negative) = louder; range = VEL_RANGE_PX.
        const newV = clamp(startV - dy / VEL_RANGE_PX, 0, 1);
        const heightPct = Math.max(20, newV * 100);
        m.style.height = `${heightPct}%`;
        m.style.top = `${(100 - heightPct) / 2}%`;
        m.dataset.v = newV.toFixed(3);
      }
    };

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      m.classList.remove('dragging');
      if (!didDrag) {
        removeHit(type, startT);
        return;
      }
      if (axis === 'time') {
        const endT = parseFloat(m.dataset.t);
        moveHit(type, startT, endT);
      } else {
        const endV = parseFloat(m.dataset.v);
        setHitVelocity(type, startT, endV);
      }
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });

  clips.appendChild(m);
}

// v0.8.9: hit editing surface.
//   addHit(type, t, v?)   — insert a hit at time t (seconds, musical-at-120)
//                           with optional velocity v (0..1, default 1)
//   removeHit(type, t)    — delete the hit closest to t within REMOVE_TOL
//   renderAllMarkers      — full wipe+rebuild of one channel's marker DOM,
//                           used after any destructive edit
function addHit(type, t, v) {
  if (!TRACKS.includes(type)) { codeLog('err', `// addHit: unknown channel '${type}'`); return; }
  // v0.8.9: guard against NaN/Infinity — clamp() would silently propagate
  // them, hitLog would end up with a non-finite t, and downstream schedule
  // / renderHitMarker would produce broken DOM + scheduler entries.
  if (typeof t !== 'number' || !isFinite(t)) {
    codeLog('err', `// addHit: t must be a finite number, got ${t}`);
    return;
  }
  if (typeof pushUndo === 'function') pushUndo(); // v0.8.9 undo
  t = clamp(t, 0, TIMELINE_S);
  // v0.8.12: store as {t, v} object
  if (typeof v !== 'number' || !isFinite(v)) v = 1;
  v = clamp(v, 0, 1);
  hitLog[type].push(makeHit(t, v));
  hitLog[type].sort((a, b) => hitT(a) - hitT(b));
  renderHitMarker(type, t, v);
  // If playback is active, push the new hit into the schedule so it fires
  // on the current loop iteration too — feels much more responsive than
  // waiting for the next loop wrap.
  if (isPlaying) scheduleAllHits();
  emitCode(`addHit('${type}', ${t.toFixed(3)}${v === 1 ? '' : ', ' + v.toFixed(2)})`);
}

const REMOVE_TOL_S = 0.01; // 10 ms — well under any audible swing

function removeHit(type, t) {
  if (!TRACKS.includes(type)) { codeLog('err', `// removeHit: unknown channel '${type}'`); return; }
  if (typeof t !== 'number' || !isFinite(t)) {
    codeLog('err', `// removeHit: t must be a finite number, got ${t}`);
    return;
  }
  let bestIdx = -1, bestDist = Infinity;
  hitLog[type].forEach((h, i) => {
    const d = Math.abs(hitT(h) - t);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  });
  if (bestIdx === -1 || bestDist > REMOVE_TOL_S) {
    codeLog('err', `// removeHit: no ${type} hit within ${REMOVE_TOL_S}s of ${t.toFixed(3)}`);
    return;
  }
  if (typeof pushUndo === 'function') pushUndo(); // v0.8.9 undo
  const removed = hitT(hitLog[type].splice(bestIdx, 1)[0]);
  renderAllMarkers(type);
  if (isPlaying) scheduleAllHits();
  emitCode(`removeHit('${type}', ${removed.toFixed(3)})`);
}

function renderAllMarkers(type) {
  const clips = document.getElementById(`clips-${type}`);
  if (!clips) return;
  clips.innerHTML = '';
  // A flagged loop-stem renders as a waveform clip spanning its duration
  // instead of point-hits. The underlying hit still drives looping playback;
  // it's just not shown as a dot. Drag-drop "sample-as-drum-voice" channels
  // (no isClip flag) keep their hit markers. Clip drag/trim is deferred.
  const src = (typeof channelSource !== 'undefined') ? channelSource[type] : null;
  if (src && src.isClip && src.mode === 'sample' && src.buffer) {
    renderSampleClip(type);
    return;
  }
  hitLog[type].forEach(h => renderHitMarker(type, hitT(h), hitV(h)));
}

// Draw a loaded loop-stem as a waveform clip across its musical span. Visual
// only — playback is still the channel's hit(s). Clip manipulation (drag,
// trim, multiple clips per lane) is deferred to the post-demo backlog.
function renderSampleClip(type) {
  const clips = document.getElementById(`clips-${type}`);
  const src = channelSource[type];
  if (!clips || !src || !src.buffer) return;

  const toneBuf = src.buffer;
  const audioBuf = (typeof toneBuf.get === 'function') ? toneBuf.get() : toneBuf;
  if (!audioBuf || typeof audioBuf.getChannelData !== 'function') return;

  // Map real seconds → timeline (reference-120) percent at the current BPM:
  // ref-seconds = realSeconds * bpm / 120; the lane spans TIMELINE_S ref-sec.
  const refSeconds = audioBuf.duration * (bpm / 120);
  const startT = hitLog[type].length ? hitT(hitLog[type][0]) : 0;
  const leftPct = clamp((startT / TIMELINE_S) * 100, 0, 100);
  const widthPct = clamp((refSeconds / TIMELINE_S) * 100, 1, 100 - leftPct);

  const clip = document.createElement('div');
  clip.className = 'sample-clip';
  clip.style.cssText = `position:absolute; top:4px; bottom:4px; left:${leftPct}%;`
    + ` width:${widthPct}%; background:${COLORS[type]}22; border:1px solid ${COLORS[type]};`
    + ` border-radius:4px; overflow:hidden; box-sizing:border-box; pointer-events:none;`;
  clip.title = src.sampleName || 'sample';

  const W = 800, H = 60;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.style.cssText = 'width:100%; height:100%; display:block;';
  const ctx = canvas.getContext('2d');
  const data = audioBuf.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / W));
  ctx.strokeStyle = COLORS[type];
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  for (let x = 0; x < W; x++) {
    let min = 1, max = -1;
    for (let i = 0; i < step; i++) {
      const v = data[x * step + i];
      if (v === undefined) break;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    ctx.moveTo(x + 0.5, (1 - (max + 1) / 2) * H);
    ctx.lineTo(x + 0.5, (1 - (min + 1) / 2) * H);
  }
  ctx.stroke();

  const label = document.createElement('div');
  label.textContent = src.sampleName || 'sample';
  label.style.cssText = `position:absolute; top:2px; left:5px; font-size:9px; font-weight:600;`
    + ` color:${COLORS[type]}; text-shadow:0 0 3px #000; pointer-events:none;`
    + ` white-space:nowrap; overflow:hidden; max-width:94%;`;

  clip.appendChild(canvas);
  clip.appendChild(label);
  clips.appendChild(clip);
}

// v0.8.11: move a single hit from fromT to toT (drag commit). Finds the
// closest hitLog entry to fromT and rewrites it to toT, then re-renders.
// Same closest-within-REMOVE_TOL_S matching as removeHit.
// v0.8.12: velocity preserved across the move.
function moveHit(type, fromT, toT) {
  if (!TRACKS.includes(type)) { codeLog('err', `// moveHit: unknown channel '${type}'`); return; }
  toT = clamp(toT, 0, TIMELINE_S);
  let bestIdx = -1, bestDist = Infinity;
  hitLog[type].forEach((h, i) => {
    const d = Math.abs(hitT(h) - fromT);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  });
  if (bestIdx === -1 || bestDist > REMOVE_TOL_S) {
    codeLog('err', `// moveHit: no ${type} hit near ${fromT.toFixed(3)}`);
    return;
  }
  if (typeof pushUndo === 'function') pushUndo();
  const existing = hitLog[type][bestIdx];
  hitLog[type][bestIdx] = makeHit(toT, hitV(existing));
  hitLog[type].sort((a, b) => hitT(a) - hitT(b));
  renderAllMarkers(type);
  if (isPlaying) scheduleAllHits();
  emitCode(`moveHit('${type}', ${fromT.toFixed(3)}, ${toT.toFixed(3)})`);
}

// v0.8.12: set the velocity of an existing hit (drag-vertical commit or
// direct API). Matches by closest-within-REMOVE_TOL_S like removeHit.
function setHitVelocity(type, t, v) {
  if (!TRACKS.includes(type)) { codeLog('err', `// setHitVelocity: unknown channel '${type}'`); return; }
  if (typeof v !== 'number' || !isFinite(v)) { codeLog('err', `// setHitVelocity: v must be a finite number`); return; }
  let bestIdx = -1, bestDist = Infinity;
  hitLog[type].forEach((h, i) => {
    const d = Math.abs(hitT(h) - t);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  });
  if (bestIdx === -1 || bestDist > REMOVE_TOL_S) {
    codeLog('err', `// setHitVelocity: no ${type} hit near ${t.toFixed(3)}`);
    return;
  }
  if (typeof pushUndo === 'function') pushUndo();
  const existing = hitLog[type][bestIdx];
  hitLog[type][bestIdx] = makeHit(hitT(existing), clamp(v, 0, 1));
  renderAllMarkers(type);
  if (isPlaying) scheduleAllHits();
  emitCode(`setHitVelocity('${type}', ${hitT(existing).toFixed(3)}, ${clamp(v, 0, 1).toFixed(2)})`);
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
      // v0.10: lanes can be zoomed wider than the container (editor.js), so
      // measure a lane row rather than the container.
      const row0 = container.querySelector('.track-row');
      const clipsWidth = (row0 ? row0.offsetWidth : container.offsetWidth) - 140;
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