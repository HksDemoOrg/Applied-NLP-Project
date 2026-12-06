// ─────────────────────────────────────────────
// api.js — high-level Jarvis effect API (setEQ, setReverb, etc.)
// Used by the manual code editor and kept available for back-compat.
// The LLM paths now prefer pluginSetParam (see llm.js).
//
// v0.8.9 changes
//   - buildApi exposes addHit / removeHit so the LLM and the manual code
//     editor can edit the timeline (insert/delete hits on a channel).
//
// v0.8.1 changes
//   - Removed connectHeavyFx() calls (function no longer exists; chain is
//     fully wired at synth init in audio.js).
//   - buildApi: setBpm, toggleMute, adjustVol are now wrapped with
//     codeLog so LLM-issued versions show ✓ in the code-output panel.
//
// State-drift caveat (NOT fixed in this patch)
//   setEQ / setReverb / setCompressor / setDistortion / setSaturation
//   write to Tone nodes (and to projectState.channels[ch].*) using a
//   different parameter space than the AbletonEQ8 / ValhallaRoom /
//   FabFilterProC / Decapitator plugin classes. Both write to the same
//   Tone nodes. Mixing legacy setters with pluginSetParam in the same
//   session produces silently-divergent state between projectState
//   channel fields and the plugin instances' _values. The LLM is told to
//   use pluginSetParam exclusively (llm.js system prompt) so this is
//   latent in the LLM path; the manual code editor / sliders can still
//   trigger it. Long-term fix is to deprecate the legacy setters or have
//   them route through pluginSetParam.
// ─────────────────────────────────────────────

function setEQ(channel, params) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  const eq = projectState.channels[channel].eq;
  const node = toneNodes[channel];
  if (!node) return;

  if (params.highCut !== undefined) {
    eq.highCut = clamp(params.highCut, 1000, 20000);
    node.filter.frequency.value = eq.highCut;
  }
  if (params.lowShelf !== undefined) {
    eq.lowShelf = clamp(params.lowShelf, -12, 12);
    node.eq.low.value = eq.lowShelf;
  }
  if (params.midFreq !== undefined) {
    eq.midFreq = clamp(params.midFreq, 200, 8000);
    node.eq.lowFrequency.value = Math.min(eq.midFreq * 0.5, 400);
    node.eq.highFrequency.value = Math.max(eq.midFreq * 1.5, 2500);
  }
  if (params.midGain !== undefined) {
    eq.midGain = clamp(params.midGain, -12, 12);
    node.eq.mid.value = eq.midGain;
  }

  emitCode(`setEQ('${channel}', ${JSON.stringify(params)})`);
}

function setCompressor(channel, params) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  const comp = projectState.channels[channel].compressor;
  const node = toneNodes[channel]?.compressor;
  if (!node) return;

  if (params.attack !== undefined)    { comp.attack    = clamp(params.attack, 1, 100);    node.attack.value    = comp.attack / 1000; }
  if (params.release !== undefined)   { comp.release   = clamp(params.release, 50, 500);   node.release.value   = comp.release / 1000; }
  if (params.ratio !== undefined)     { comp.ratio     = clamp(params.ratio, 1, 20);       node.ratio.value     = comp.ratio; }
  if (params.threshold !== undefined) { comp.threshold  = clamp(params.threshold, -60, 0);  node.threshold.value = comp.threshold; }

  emitCode(`setCompressor('${channel}', ${JSON.stringify(params)})`);
}

function setReverb(channel, params) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  const rev = projectState.channels[channel].reverb;
  const node = toneNodes[channel]?.reverb;
  if (!node) return;

  if (params.wet !== undefined)      { rev.wet = clamp(params.wet, 0, 1);            node.wet.value = rev.wet; }
  if (params.roomSize !== undefined) { rev.roomSize = clamp(params.roomSize, 0, 1);  node.roomSize.value = rev.roomSize; }

  emitCode(`setReverb('${channel}', ${JSON.stringify(params)})`);
}

function setDistortion(channel, params) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  const dist = projectState.channels[channel].distortion;
  const node = toneNodes[channel]?.distortion;
  if (!node) return;

  if (params.amount !== undefined) {
    dist.amount = clamp(params.amount, 0, 1);
    node.distortion = dist.amount;
    node.wet.value = dist.amount > 0 ? 1 : 0;
  }
  if (params.type !== undefined) {
    dist.type = params.type;
  }

  emitCode(`setDistortion('${channel}', ${JSON.stringify(params)})`);
}

function setSaturation(channel, amount) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  amount = clamp(amount, 0, 1);
  projectState.channels[channel].saturation.amount = amount;
  const node = toneNodes[channel]?.distortion;
  if (node) {
    const totalDist = projectState.channels[channel].distortion.amount + (amount * 0.3);
    node.distortion = Math.min(totalDist, 1);
    node.wet.value = totalDist > 0 ? 1 : 0;
  }
  emitCode(`setSaturation('${channel}', ${amount})`);
}

function setNoise(channel, amount) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  amount = clamp(amount, 0, 1);
  projectState.channels[channel].noise.amount = amount;
  emitCode(`setNoise('${channel}', ${amount}) // state only, audio pending`);
}

function setVelocity(channel, velocity) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  velocity = clamp(velocity, 0, 1);
  projectState.channels[channel].velocity = velocity;
  emitCode(`setVelocity('${channel}', ${velocity})`);
}

function setSwing(channel, amount) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  amount = clamp(amount, 0, 1);
  projectState.channels[channel].swing = amount;
  Tone.Transport.swing = amount;
  emitCode(`setSwing('${channel}', ${amount})`);
}

function setPattern(channel, steps) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  if (!Array.isArray(steps) || steps.length !== 16) { addLog('JARVIS', 'Pattern must be array of 16 values.', null); return; }
  projectState.channels[channel].pattern = steps.map(s => s ? 1 : 0);
  // Update the sequencer grid if it's been rendered
  if (typeof renderSequencerRow === 'function') renderSequencerRow(channel);
  emitCode(`setPattern('${channel}', [${steps.join(',')}])`);
}

function solo(channel) {
  if (!projectState.channels[channel]) { addLog('JARVIS', `Unknown channel: ${channel}`, null); return; }
  const ch = projectState.channels[channel];
  ch.solo = !ch.solo;

  const anySoloed = Object.values(projectState.channels).some(c => c.solo);
  Object.entries(projectState.channels).forEach(([name, c]) => {
    if (toneNodes[name] && synthsReady) {
      if (anySoloed) {
        toneNodes[name].gain.gain.value = c.solo ? volumeToGain(c.volume) : 0;
      } else {
        toneNodes[name].gain.gain.value = c.mute ? 0 : volumeToGain(c.volume);
      }
    }
  });
  addLog('JARVIS', `${channel} ${ch.solo ? 'soloed' : 'unsoloed'}.`, null);
  emitCode(`solo('${channel}')`);
}

function adjustVol(target, delta) {
  const types = target === 'all' ? TRACKS : [target];
  types.forEach(t => {
    const newVol = clamp(projectState.channels[t].volume + delta, 0, 100);
    setVol(t, newVol);
  });
}

// v0.8.15: master bus controls. Writes to the live nodes if initialized.
// Keys mirror Tone.Compressor/Limiter param names so the LLM can map
// natural-language descriptors (e.g. "tighten the kit" → threshold -12,
// ratio 4) without inventing custom parameter names.
//
// v0.8.17 fix: the standalone setters used to call addLog() + emitCode() on
// every invocation. The MASTER panel sliders use `oninput=` which fires ~30
// times/second during a drag — that was flooding the voice log and code
// editor with dozens of redundant entries per slider movement. Matches the
// convention for setVol / setBpm: state-only here, codeLog only inside
// buildApi (LLM/code-editor path), no per-write log spam from sliders.
function setMasterCompressor(params) {
  if (!masterCompressor) return; // pre-init guard — silent (slider drags before initSynths just no-op)
  if (typeof params !== 'object' || params === null) return;
  if (typeof params.threshold === 'number') masterCompressor.threshold.value = params.threshold;
  if (typeof params.ratio === 'number')     masterCompressor.ratio.value     = clamp(params.ratio, 1, 20);
  if (typeof params.attack === 'number')    masterCompressor.attack.value    = clamp(params.attack, 0.001, 1);
  if (typeof params.release === 'number')   masterCompressor.release.value   = clamp(params.release, 0.001, 5);
  if (typeof params.knee === 'number')      masterCompressor.knee.value      = clamp(params.knee, 0, 40);
}

function setMasterLimiter(params) {
  if (!masterLimiter) return;
  if (typeof params !== 'object' || params === null) return;
  if (typeof params.threshold === 'number') {
    masterLimiter.threshold.value = clamp(params.threshold, -60, 0);
  }
}

function getProjectState() {
  if (projectState.plugins) {
    TRACKS.forEach(ch => {
      if (plugins[ch]) {
        projectState.plugins[ch] = {
          reverb:     plugins[ch].reverb.getParams(),
          compressor: plugins[ch].compressor.getParams(),
          saturation: plugins[ch].saturation.getParams(),
          eq:         plugins[ch].eq.getParams(),
        };
      }
    });
  }
  const copy = JSON.parse(JSON.stringify(projectState));
  copy.hitLog = JSON.parse(JSON.stringify(hitLog));
  addLog('JARVIS', 'Project state snapshot taken.', null);
  emitCode(`// getProjectState() →\n// ${JSON.stringify(copy, null, 2).split('\n').join('\n// ')}`);
  return copy;
}

// ─────────────────────────────────────────────
// SHARED CODE EXECUTION SANDBOX
// Used by runCode() (manual editor) and both LLM paths (processFunctionalCmd, processSubjectiveCmd)
// ─────────────────────────────────────────────
function buildApi() {
  return {
    setBpm:          (v)     => { setBpm(v);          codeLog('ok', `// setBpm(${v}) ✓`); },
    setVol:          (ch, v) => { setVol(ch, v);          codeLog('ok', `// setVol('${ch}', ${v}) ✓`); },
    toggleMute:      (ch)    => { toggleMute(ch);         codeLog('ok', `// toggleMute('${ch}') ✓`); },
    solo,
    setEQ:           (ch, p) => { setEQ(ch, p);           codeLog('ok', `// setEQ('${ch}', ...) ✓`); },
    setCompressor:   (ch, p) => { setCompressor(ch, p);   codeLog('ok', `// setCompressor('${ch}', ...) ✓`); },
    setReverb:       (ch, p) => { setReverb(ch, p);       codeLog('ok', `// setReverb('${ch}', ...) ✓`); },
    setDistortion:   (ch, p) => { setDistortion(ch, p);   codeLog('ok', `// setDistortion('${ch}', ...) ✓`); },
    setSaturation:   (ch, a) => { setSaturation(ch, a);   codeLog('ok', `// setSaturation('${ch}', ${a}) ✓`); },
    setNoise:        (ch, a) => { setNoise(ch, a);        codeLog('ok', `// setNoise('${ch}', ${a}) ✓`); },
    setVelocity:     (ch, v) => { setVelocity(ch, v);     codeLog('ok', `// setVelocity('${ch}', ${v}) ✓`); },
    setSwing:        (ch, a) => { setSwing(ch, a);        codeLog('ok', `// setSwing('${ch}', ${a}) ✓`); },
    setPattern:      (ch, s) => { setPattern(ch, s);      codeLog('ok', `// setPattern('${ch}', [...]) ✓`); },
    clearAll:        () => { clearSession();               codeLog('ok', '// clearAll() ✓'); },
    getProjectState: () => { const s = getProjectState(); codeLog('ok', '// getProjectState() ✓'); return s; },
    setFocus:        (m) => { setFocus(m);                codeLog('ok', `// setFocus('${m}') ✓`); },
    adjustVol:       (ch, d) => { adjustVol(ch, d);       codeLog('ok', `// adjustVol('${ch}', ${d}) ✓`); },
    // v0.8.9: hit editing — LLM can now phrase "add a kick on beat 2" or
    // "remove the snare around 3.5s" as direct API calls.
    addHit:          (ch, t, v) => { addHit(ch, t, v);    codeLog('ok', `// addHit('${ch}', ${t}${v==null?'':', '+v}) ✓`); },
    removeHit:       (ch, t) => { removeHit(ch, t);       codeLog('ok', `// removeHit('${ch}', ${t}) ✓`); },
    // v0.8.11: moveHit (also used by drag-to-reposition on the timeline)
    moveHit:         (ch, fromT, toT) => { moveHit(ch, fromT, toT); codeLog('ok', `// moveHit('${ch}', ${fromT}, ${toT}) ✓`); },
    // v0.8.12: per-hit velocity
    setHitVelocity:  (ch, t, v) => { setHitVelocity(ch, t, v); codeLog('ok', `// setHitVelocity('${ch}', ${t}, ${v}) ✓`); },
    // v0.8.13: render loop offline and download as 16-bit PCM WAV
    exportLoopWav:   () => { exportLoopWav(); codeLog('ok', `// exportLoopWav() ✓ (async — check downloads)`); },
    // v0.8.14: save project to JSON / open file picker to load
    saveProject:     () => { saveProject(); codeLog('ok', `// saveProject() ✓`); },
    loadProject:     () => { triggerLoadProjectDialog(); codeLog('ok', `// loadProject() ✓ (open file picker)`); },
    // v0.8.15: master bus
    // v0.8.17: emitCode lives here (not in standalone setters) so LLM /
    // code-editor invocations still appear in the editor, but slider drags
    // (which call the standalone setter directly at ~30Hz) don't pollute.
    setMasterCompressor: (p) => { setMasterCompressor(p); emitCode(`setMasterCompressor(${JSON.stringify(p)})`); codeLog('ok', `// setMasterCompressor(${JSON.stringify(p)}) ✓`); },
    setMasterLimiter:    (p) => { setMasterLimiter(p);    emitCode(`setMasterLimiter(${JSON.stringify(p)})`);    codeLog('ok', `// setMasterLimiter(${JSON.stringify(p)}) ✓`); },
    // v0.8.10: hit-position quantize (snap in place, preserves multi-bar timing).
    quantizeHits:    (ch, g, a) => { quantizeHits(ch, g, a);    codeLog('ok', `// quantizeHits('${ch}', ${g||16}, ${a==null?1:a}) ✓`); },
    quantizeAllHits: (g, a)     => { quantizeAllHits(g, a);     codeLog('ok', `// quantizeAllHits(${g||16}, ${a==null?1:a}) ✓`); },
    pluginSetParam: (ch, plugin, param, val) => {
      const r = pluginSetParam(ch, plugin, param, val);
      codeLog('ok', `// pluginSetParam('${ch}', '${plugin}', '${param}', ${JSON.stringify(val)}) ✓`);
      return r;
    },
    pluginGetParams: (ch, plugin) => {
      const r = pluginGetParams(ch, plugin);
      codeLog('ok', `// pluginGetParams('${ch}', '${plugin}') ✓`);
      return r;
    },
    // Song library (compose-from-parts). Underlying fns live in library.js.
    useDrumsFrom:  (id)      => { useDrumsFrom(id);        codeLog('ok', `// useDrumsFrom('${id}') ✓`); },
    loadSongStem:  (id,s,ch) => { loadSongStem(id, s, ch); codeLog('ok', `// loadSongStem('${id}', '${s}'${ch ? `, '${ch}'` : ''}) ✓`); },
    matchTempo:    ()        => { matchTempo();            codeLog('ok', `// matchTempo() ✓`); },
    setPitchShift: (ch, semi)=> { setPitchShift(ch, semi); codeLog('ok', `// setPitchShift('${ch}', ${semi}) ✓`); },
    // v0.8.18: shift a loaded clip earlier(-)/later(+) in the loop to align it.
    nudgeClip:     (ch, d)   => { nudgeClip(ch, d);        codeLog('ok', `// nudgeClip('${ch}', ${d}) ✓`); },
    removeStem:    (t)       => { removeStem(t);           codeLog('ok', `// removeStem('${t}') ✓`); },
    make808:       (on)      => { make808(on);             codeLog('ok', `// make808(${on === false ? 'false' : 'true'}) ✓`); },
    bakePatternToTimeline: () => { bakePatternToTimeline(); codeLog('ok', `// bakePatternToTimeline() ✓`); },
    // v0.9: live "wow" FX — automate existing filter/gain nodes (zero added CPU).
    filterSweep: (ch, hz, dur) => { filterSweep(ch, hz, dur); emitCode(`filterSweep(${ch ? `'${ch}'` : `'all'`}, ${hz || 20000}, ${dur || 2})`); codeLog('ok', `// filterSweep ✓`); },
    drop: (ch) => { drop(ch); emitCode(`drop(${ch ? `'${ch}'` : ''})`); codeLog('ok', `// drop(${ch ? `'${ch}'` : ''}) ✓`); },
    // v0.9: Stage-2 FX — lazily created on enable, disposed on disable (CPU-safe).
    setEcho: (ch, on)   => { setEcho(ch, on);  emitCode(`setEcho('${ch}', ${on === false ? 'false' : 'true'})`); codeLog('ok', `// setEcho('${ch}', ${on === false ? 'false' : 'true'}) ✓`); },
    setLoFi: (ch, bits) => { setLoFi(ch, bits); emitCode(`setLoFi('${ch}', ${bits === false ? 'false' : (bits || 4)})`); codeLog('ok', `// setLoFi('${ch}', ${bits === false ? 'false' : (bits || 4)}) ✓`); },
    tapeStop: (dur)     => { tapeStop(dur);     emitCode(`tapeStop(${dur || 0.8})`); codeLog('ok', `// tapeStop(${dur || 0.8}) ✓`); },
    setPump: (on, dep)  => { setPump(on, dep);  emitCode(`setPump(${on === false ? 'false' : 'true'}${dep != null ? `, ${dep}` : ''})`); codeLog('ok', `// setPump(${on === false ? 'false' : 'true'}) ✓`); },
    // v0.9.1: mic loop lanes (looper.js) — record audio-in press-to-press,
    // loop free-running (independent of the beat).
    recordLoop:        (n)     => { recordLoop(n);       codeLog('ok', `// recordLoop(${n}) ✓ (recording — call again to close the loop)`); },
    stopLoopRecording: ()      => { stopLoopRecording(); codeLog('ok', `// stopLoopRecording() ✓ (take loops at its recorded length)`); },
    muteLoop:          (n, on) => { muteLoop(n, on);     codeLog('ok', `// muteLoop(${n}, ${on === false ? 'false' : 'true'}) ✓`); },
    clearLoop:         (n)     => { clearLoop(n);        codeLog('ok', `// clearLoop(${n}) ✓`); },
    log: (msg) => codeLog('info', `// ${msg}`),
  };
}

// Varispeed pitch on a loaded stem: shift the channel's player by N semitones
// RELATIVE to its current pitch (so "pitch it up" repeated keeps climbing).
// Uses Tone.Player.playbackRate — pitch and tempo move together (the chosen
// tradeoff). No-ops on synth-mode pads (nothing loaded to pitch).
function setPitchShift(channel, deltaSemitones) {
  const p = channelSource[channel] && channelSource[channel].player;
  if (!p) { addLog('JARVIS', `Nothing loaded on ${channel} to pitch.`, null); return false; }
  if (typeof pushUndo === 'function') pushUndo(); // snapshot before mutation so Ctrl+Z works
  const curSemis = 12 * Math.log2(p.playbackRate || 1);
  p.playbackRate = Math.pow(2, (curSemis + deltaSemitones) / 12);
  addLog('JARVIS', `Pitched ${channel} ${deltaSemitones >= 0 ? '+' : ''}${deltaSemitones} st (now ${Math.round(curSemis + deltaSemitones)} st).`, null);
  return true;
}

// v0.8.18: nudge a loaded clip earlier(-)/later(+) within the loop so that
// overlapping clips (e.g. drums + synth + acapella from different songs) can be
// aligned by ear. deltaSec is in timeline-seconds at reference-120
// (0.5 = one beat, 0.125 = one 16th). Rides the clip's single t=0 trigger and
// reuses moveHit, which clamps to [0, TIMELINE_S], preserves velocity, pushes
// undo, reflows the waveform, and reschedules live during playback. No-ops on a
// pad with no loaded clip (so it won't disturb a synth pad or a drum pattern).
function nudgeClip(channel, deltaSec) {
  const src = channelSource[channel];
  if (!src || !src.isClip || !hitLog[channel] || !hitLog[channel].length) {
    addLog('JARVIS', `No loaded clip on ${channel} to move.`, null);
    return false;
  }
  const fromT = hitT(hitLog[channel][0]);
  const toT = clamp(fromT + (Number(deltaSec) || 0), 0, TIMELINE_S);
  if (toT === fromT) return false; // already pinned at the lane edge
  moveHit(channel, fromT, toT); // re-renders + reschedules + emitCode + undo
  return true;
}

// ─────────────────────────────────────────────
// LIVE "WOW" FX — filter sweep + build-and-drop
// These AUTOMATE EXISTING nodes (the per-channel lowpass `filter` and output
// `gain`) instead of adding always-on processors, so they cost ZERO steady-state
// CPU — deliberate, given the multi-stem render-thread starvation we fought.
// Both schedule against the transport loop so the payoff lands on the downbeat.
// ─────────────────────────────────────────────

// Seconds from now until the next loop "downbeat" (loop boundary). The transport
// loops every TIMELINE_S*120/bpm seconds (the 1920/bpm cycle); Tone.Transport
// .progress is the 0..1 fraction through the current loop. Returns 0 when the
// transport is stopped (there is no downbeat to sync to).
function _secondsToNextDownbeat() {
  if (typeof Tone === 'undefined' || Tone.Transport.state !== 'started') return 0;
  const loopSec = TIMELINE_S * 120 / bpm;
  const prog = Tone.Transport.progress; // 0..1 through the current 8-bar loop
  return Math.max(0, (1 - prog) * loopSec);
}

// Sweep a channel's (or all channels') lowpass filter to targetHz over
// durationSec — a riser/build ("open it up") or a close ("filter it down").
// Automates the existing `filter` node; no new nodes, no added CPU.
function filterSweep(channel, targetHz, durationSec) {
  const chans = TRACKS.includes(channel) ? [channel] : TRACKS;
  const dur = Number(durationSec) > 0 ? Number(durationSec) : 2;
  const target = clamp(Number(targetHz) || 20000, 60, 20000);
  const now = (typeof Tone !== 'undefined') ? Tone.now() : 0;
  let touched = 0;
  chans.forEach(ch => {
    const f = toneNodes[ch] && toneNodes[ch].filter && toneNodes[ch].filter.frequency;
    if (!f) return;
    const cur = clamp(f.value || 20000, 60, 20000);
    f.cancelScheduledValues(now);
    f.setValueAtTime(cur, now);
    f.exponentialRampToValueAtTime(target, now + dur);
    touched++;
  });
  if (touched) addLog('JARVIS', `Filter sweep ${TRACKS.includes(channel) ? channel : 'all'} → ${Math.round(target)} Hz over ${dur}s`, null);
  return touched > 0;
}

// Build-and-drop: strip the mix to one anchor lane (default kick) NOW, run a
// filter riser on it, then slam every lane back in on the next downbeat — the
// automated version of the manual "mute everything, then unmute on the 1" move.
// Snapshots each channel's CURRENT gain and restores exactly that, so a lane the
// user already muted stays muted through the drop. Fire it during playback so it
// locks to the downbeat (falls back to a 1-bar build if stopped).
let _dropActiveUntil = 0;
function drop(keepChannel) {
  const keep = TRACKS.includes(keepChannel) ? keepChannel : 'kick';
  const now = (typeof Tone !== 'undefined') ? Tone.now() : 0;
  // Ignore a second drop fired mid-build: re-reading gains while they're stripped
  // would snapshot 0 and "restore" to silence. One drop per build window.
  if (now > 0 && now < _dropActiveUntil) { addLog('JARVIS', 'Drop already building…', null); return false; }
  const sync = _secondsToNextDownbeat();
  const buildSec = sync > 0.2 ? sync : (TIMELINE_S * 120 / bpm) / 8;
  const dropAt = now + buildSec;
  _dropActiveUntil = dropAt;

  TRACKS.forEach(ch => {
    const g = toneNodes[ch] && toneNodes[ch].gain && toneNodes[ch].gain.gain;
    if (!g) return;
    const snap = g.value;
    g.cancelScheduledValues(now);
    if (ch === keep) {
      g.setValueAtTime(snap, now);          // anchor keeps playing
    } else {
      g.setValueAtTime(0, now);             // strip it for the build
      g.setValueAtTime(snap, dropAt);       // ...slam back in on the downbeat
    }
  });

  // Filter riser on the anchor lane: muffled → back to its own setting at the drop.
  const f = toneNodes[keep] && toneNodes[keep].filter && toneNodes[keep].filter.frequency;
  if (f) {
    const curF = clamp(f.value || 20000, 60, 20000);
    f.cancelScheduledValues(now);
    f.setValueAtTime(Math.min(600, curF), now);
    f.exponentialRampToValueAtTime(curF, dropAt);
  }

  addLog('JARVIS', `Build → DROP on the next downbeat (anchor: ${keep}, in ${buildSec.toFixed(2)}s)`, null);
  return true;
}

// ─────────────────────────────────────────────
// LIVE "WOW" FX — Stage 2: echo · lo-fi · tape-stop · sidechain pump
// These need NEW nodes, so each is LAZILY CREATED on enable and DISCONNECTED +
// DISPOSED on disable — out of the render path = zero CPU when off (the rule
// that keeps us clear of the multi-stem render-thread starvation). All default
// off. Disposal restores the original graph wiring so a toggle can never strand
// the signal path.
// ─────────────────────────────────────────────

// Per-channel echo SEND: tap the channel's gain into a FeedbackDelay that mixes
// back at the master bus (the dry path is untouched). wet=1 because the send
// carries only the repeats. Tempo-synced ('8n').
function setEcho(channel, on) {
  if (!TRACKS.includes(channel)) { addLog('JARVIS', `Echo: unknown channel "${channel}"`, null); return false; }
  const node = toneNodes[channel];
  if (!node || !node.gain || typeof Tone === 'undefined') return false;
  if (on === false) {
    if (node.echo) {
      const dead = node.echo; node.echo = null;
      try { dead.feedback.rampTo(0, 0.2); } catch (e) {}
      // let the tail drain, then tear it out of the graph
      setTimeout(() => {
        try { node.gain.disconnect(dead); } catch (e) {}
        try { dead.disconnect(); dead.dispose(); } catch (e) {}
      }, 600);
    }
    addLog('JARVIS', `Echo off (${channel})`, null);
    return true;
  }
  if (!node.echo) {
    node.echo = new Tone.FeedbackDelay({ delayTime: '8n', feedback: 0.4, wet: 1 });
    node.gain.connect(node.echo);
    if (masterBusIn) node.echo.connect(masterBusIn);
  }
  addLog('JARVIS', `Echo on (${channel})`, null);
  return true;
}

// Per-channel lo-fi: a BitCrusher INSERTED on the channel's dry output
// (gain → crusher → master) instead of gain → master. bits 1..16 (lower =
// grittier); 0/false removes it and restores the direct dry path.
function setLoFi(channel, bits) {
  if (!TRACKS.includes(channel)) { addLog('JARVIS', `Lo-fi: unknown channel "${channel}"`, null); return false; }
  const node = toneNodes[channel];
  if (!node || !node.gain || !masterBusIn || typeof Tone === 'undefined') return false;
  const want = (bits === false || Number(bits) === 0) ? 0 : clamp(Math.round(Number(bits) || 4), 1, 16);
  if (!want) {
    if (node.crusher) {
      try { node.gain.disconnect(node.crusher); } catch (e) {}
      try { node.crusher.disconnect(); node.crusher.dispose(); } catch (e) {}
      node.crusher = null;
      try { node.gain.connect(masterBusIn); } catch (e) {} // restore the dry path
    }
    addLog('JARVIS', `Lo-fi off (${channel})`, null);
    return true;
  }
  if (!node.crusher) {
    node.crusher = new Tone.BitCrusher(want);
    try { node.gain.disconnect(masterBusIn); } catch (e) {} // reroute dry through the crusher
    node.gain.connect(node.crusher);
    node.crusher.connect(masterBusIn);
  } else {
    try { node.crusher.bits.value = want; } catch (e) { try { node.crusher.bits = want; } catch (e2) {} }
  }
  addLog('JARVIS', `Lo-fi on (${channel}, ${want}-bit)`, null);
  return true;
}

// Tape-stop: slow the whole groove to a near-halt and wind it back up. Ramps the
// transport tempo (a Signal) and steps each loaded clip's playbackRate down then
// restores it (Player.playbackRate isn't a Signal, so it's stepped). Needs
// playback. Guarded against overlapping calls.
let _tapeStopping = false;
function tapeStop(durationSec) {
  if (_tapeStopping) return false;
  if (typeof Tone === 'undefined' || Tone.Transport.state !== 'started') {
    addLog('JARVIS', 'Tape-stop: press ▶ first (needs playback).', null);
    return false;
  }
  _tapeStopping = true;
  const dur = Number(durationSec) > 0 ? Number(durationSec) : 0.8;
  const baseBpm = bpm;
  try {
    Tone.Transport.bpm.cancelScheduledValues(Tone.now());
    Tone.Transport.bpm.rampTo(Math.max(8, baseBpm * 0.12), dur);
  } catch (e) {}
  const players = TRACKS.map(ch => channelSource[ch] && channelSource[ch].player).filter(Boolean);
  const baseRates = players.map(p => p.playbackRate || 1);
  const steps = 12, stepMs = (dur * 1000) / steps;
  let i = 0;
  const iv = setInterval(() => {
    i++;
    const k = 1 - i / steps; // 1 → 0
    players.forEach((p, idx) => { try { p.playbackRate = Math.max(0.06, baseRates[idx] * (0.06 + 0.94 * k)); } catch (e) {} });
    if (i >= steps) {
      clearInterval(iv);
      try { Tone.Transport.bpm.rampTo(baseBpm, dur * 0.6); } catch (e) {}
      players.forEach((p, idx) => { try { p.playbackRate = baseRates[idx]; } catch (e) {} });
      setTimeout(() => { _tapeStopping = false; }, Math.round(dur * 600));
    }
  }, stepMs);
  addLog('JARVIS', `Tape-stop (${dur}s)…`, null);
  return true;
}

// Sidechain pump: duck the master output on each beat for that house "pump".
// Inserts a gain node after the limiter (limiter → pumpGain → Destination) and
// modulates it with a beat-synced LFO. Disable restores limiter → Destination.
let _pumpGain = null, _pumpLfo = null;
function setPump(on, depth) {
  if (typeof Tone === 'undefined' || !masterLimiter) return false;
  if (on === false) {
    if (_pumpLfo) { try { _pumpLfo.stop(); _pumpLfo.disconnect(); _pumpLfo.dispose(); } catch (e) {} _pumpLfo = null; }
    if (_pumpGain) {
      try { masterLimiter.disconnect(); } catch (e) {}
      try { _pumpGain.disconnect(); _pumpGain.dispose(); } catch (e) {}
      _pumpGain = null;
      try { masterLimiter.toDestination(); } catch (e) {} // restore the direct output
    }
    addLog('JARVIS', 'Sidechain pump off', null);
    return true;
  }
  const d = clamp(Number(depth) || 0.6, 0.1, 0.95);
  if (!_pumpGain) {
    // Guarded as a unit: once masterLimiter.disconnect() has run, a throw from
    // connect()/toDestination() would otherwise strand the master bus off
    // Destination (total silence) with _pumpGain set, so a retry would skip
    // this block and never rewire. On any failure, restore the direct output.
    try {
      _pumpGain = new Tone.Gain(1);
      try { masterLimiter.disconnect(); } catch (e) {}
      masterLimiter.connect(_pumpGain);
      _pumpGain.toDestination();
    } catch (e) {
      try { if (_pumpGain) _pumpGain.dispose(); } catch (e2) {}
      _pumpGain = null;
      try { masterLimiter.disconnect(); } catch (e2) {}
      try { masterLimiter.toDestination(); } catch (e2) {}
      addLog('JARVIS', 'Sidechain pump failed to wire — master output restored.', null);
      return false;
    }
  }
  if (!_pumpLfo) {
    _pumpLfo = new Tone.LFO({ frequency: Math.max(0.1, bpm / 60), min: 1 - d, max: 1, type: 'sawtooth' });
    _pumpLfo.connect(_pumpGain.gain);
    _pumpLfo.start();
  } else {
    try { _pumpLfo.frequency.value = Math.max(0.1, bpm / 60); _pumpLfo.min = 1 - d; _pumpLfo.max = 1; } catch (e) {}
  }
  addLog('JARVIS', `Sidechain pump on (depth ${d})`, null);
  return true;
}

function executeCode(codeString) {
  // NOT an isolation sandbox — and deliberately so. new Function only shadows
  // the api's names; the body can still reach every browser global. That
  // global reach is load-bearing: emitted/editor code legitimately calls
  // functions that aren't in buildApi (library loaders, transport controls).
  // Threat model is a single-user local app running code from the user's own
  // editor or our own LLM prompt — don't "harden" this without a design pass.
  //
  // v0.8.9 undo: one RUN press = one undo step regardless of how many
  // setX/pluginSetParam/addHit/etc. calls the code contains. startBatch
  // captures one snapshot at entry; nested pushUndo() calls no-op while
  // inside the batch.
  //
  // A run is all-or-nothing: if any call throws, rollbackBatch() restores
  // the state from before the run (STE retries then start from a clean
  // state). Code that doesn't parse never runs, so it needs no rollback.
  const api = buildApi();
  let fn;
  try {
    fn = new Function(...Object.keys(api), codeString);
  } catch (err) {
    codeLog('err', `// Error: ${err.message}`);
    return { ok: false, error: err.message };
  }
  if (typeof startBatch === 'function') startBatch();
  try {
    fn(...Object.values(api));
    return { ok: true };
  } catch(err) {
    const rolledBack = typeof rollbackBatch === 'function' && rollbackBatch();
    codeLog('err', `// Error: ${err.message}${rolledBack ? ' (earlier edits in this run undone)' : ''}`);
    return { ok: false, error: err.message };
  } finally {
    if (typeof endBatch === 'function') endBatch();
  }
}

// Manual code panel runner
function runCode() {
  const code = document.getElementById('codeEditor').value;
  codeLog('info', '// Running...');
  const result = executeCode(code);
  if (result.ok) codeLog('ok', '// Done');
}

function clearCode() {
  document.getElementById('codeEditor').value = '// Code cleared\n';
  document.getElementById('codeOutput').innerHTML = '<div class="code-out-line info">// Output</div>';
}

function copyCode() {
  navigator.clipboard.writeText(document.getElementById('codeEditor').value);
  showToast('Code copied');
}