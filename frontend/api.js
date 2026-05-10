// ─────────────────────────────────────────────
// api.js — high-level Jarvis effect API (setEQ, setReverb, etc.)
// Used by the manual code editor and kept available for back-compat.
// The LLM paths now prefer pluginSetParam (see llm.js).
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
    log: (msg) => codeLog('info', `// ${msg}`),
  };
}

function executeCode(codeString) {
  try {
    const api = buildApi();
    const fn = new Function(...Object.keys(api), codeString);
    fn(...Object.values(api));
    return { ok: true };
  } catch(err) {
    codeLog('err', `// Error: ${err.message}`);
    return { ok: false, error: err.message };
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
