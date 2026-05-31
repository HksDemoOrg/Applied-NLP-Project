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

function executeCode(codeString) {
  // v0.8.9 undo: one RUN press = one undo step regardless of how many
  // setX/pluginSetParam/addHit/etc. calls the code contains. startBatch
  // captures one snapshot at entry; nested pushUndo() calls no-op while
  // inside the batch.
  if (typeof startBatch === 'function') startBatch();
  try {
    const api = buildApi();
    const fn = new Function(...Object.keys(api), codeString);
    fn(...Object.values(api));
    return { ok: true };
  } catch(err) {
    codeLog('err', `// Error: ${err.message}`);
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