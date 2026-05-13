// ─────────────────────────────────────────────
// history.js — undo / redo (v0.8.9)
//
// Snapshot-based. captureState() serializes the parts of session state
// the user can meaningfully roll back: hitLog, bpm, per-channel
// projectState (volume / mute / pattern / legacy FX fields), and plugin
// _values. applyState() pushes those back into the live state, syncing
// Tone nodes, sliders, and marker DOM in the process.
//
// Granularity:
//   - One snapshot per discrete user op (addHit, removeHit, clearSession,
//     toggleStep, setBpm, pluginSetParam, toggleRecord-on, ...).
//   - LLM command runners and the manual code RUN button wrap their
//     work in startBatch()/endBatch() so a multi-call command costs one
//     undo step, not N.
//
// Things deliberately NOT in the snapshot:
//   - synthsReady, audio context state, mic stream — runtime, not data.
//   - sample assignments (Tone.Player instances on toneNodes[ch]). Those
//     are blob URLs / decoded buffers; restoring is non-trivial. v1 of
//     undo doesn't cover this — drag-drop a sample after undo to re-attach.
//   - focusMode, sensitivity — UI-mode flags, not project content. Same
//     reasoning as above; can be added later if anyone misses them.
//   - playback position (isPlaying, Tone.Transport) — undo while playing
//     leaves you playing; just the *content* of the loop changed.
//
// Stack cap: 50 each. Beyond that we drop the oldest, no warning.
// ─────────────────────────────────────────────

const MAX_HISTORY = 50;
let _undoStack = [];
let _redoStack = [];
let _batchDepth = 0;

function _captureState() {
  // Deep clone via JSON. Everything in scope here is plain data — no
  // circular refs, no DOM, no Tone instances.
  return JSON.parse(JSON.stringify({
    bpm: bpm,
    hitLog: hitLog,
    channels: projectState.channels,
    plugins: projectState.plugins || null,
  }));
}

function _applyState(snap) {
  // Restore hitLog and re-render markers for each channel.
  TRACKS.forEach(t => {
    hitLog[t].length = 0;
    if (snap.hitLog && Array.isArray(snap.hitLog[t])) {
      snap.hitLog[t].forEach(v => hitLog[t].push(v));
    }
    if (typeof renderAllMarkers === 'function') renderAllMarkers(t);
  });

  // Restore BPM (+ Transport + slider + readouts).
  if (typeof snap.bpm === 'number') {
    bpm = snap.bpm;
    projectState.bpm = snap.bpm;
    if (typeof Tone !== 'undefined') Tone.Transport.bpm.value = snap.bpm;
    const bpmDisp = document.getElementById('bpmDisplay');
    const bpmVal  = document.getElementById('bpmVal');
    const bpmSlider = document.getElementById('bpmSlider');
    if (bpmDisp)   bpmDisp.textContent = snap.bpm;
    if (bpmVal)    bpmVal.textContent  = snap.bpm;
    if (bpmSlider) bpmSlider.value     = snap.bpm;
  }

  // Restore per-channel projectState: volume, mute, pattern, etc.
  // Sync sliders, mute buttons, and Tone gain nodes so the UI doesn't
  // lie about state after an undo.
  if (snap.channels) {
    Object.entries(snap.channels).forEach(([ch, data]) => {
      if (!projectState.channels[ch]) return;
      projectState.channels[ch] = JSON.parse(JSON.stringify(data));

      // Tone gain + mute flag
      muted[ch] = !!data.mute;
      if (toneNodes[ch] && synthsReady) {
        toneNodes[ch].gain.gain.value = data.mute ? 0 : volumeToGain(data.volume);
      }

      // Slider + readout
      const T = ch[0].toUpperCase() + ch.slice(1);
      const slider  = document.getElementById('vol' + T + 'Slider');
      const readout = document.getElementById('vol' + T);
      if (slider)  slider.value     = data.volume;
      if (readout) readout.textContent = data.volume;

      // Mute button visual
      const muteBtn = document.getElementById(`mute-${ch}`);
      if (muteBtn) muteBtn.classList.toggle('muted', !!data.mute);

      // Re-render pattern row (sequencer)
      if (typeof renderSequencerRow === 'function') renderSequencerRow(ch);
    });
  }

  // Restore plugin _values + push them back to Tone nodes via _applyToTone.
  // Going through _values directly (not setParam) bypasses validation and
  // doesn't pollute pluginMemory with replayed "discoveries".
  // Two-pass: write ALL _values first, then apply. Several _applyToTone
  // cases (e.g. ValhallaRoom Size, which reads both _values.Size and
  // _values.DecayTime) would otherwise see stale neighbor values during
  // restore until the loop reached them.
  if (snap.plugins && typeof plugins !== 'undefined') {
    Object.entries(snap.plugins).forEach(([ch, perCh]) => {
      if (!plugins[ch]) return;
      Object.entries(perCh).forEach(([pType, pData]) => {
        const inst = plugins[ch][pType];
        if (!inst) return;
        const params = pData.params || pData;
        if (!params) return;
        // Pass 1: hydrate _values
        Object.entries(params).forEach(([name, value]) => {
          inst._values[name] = value;
        });
        // Pass 2: push to Tone nodes
        Object.entries(params).forEach(([name, value]) => {
          try { inst._applyToTone(name, value); } catch (e) { /* tolerate */ }
        });
      });
      projectState.plugins[ch] = {
        reverb:     plugins[ch].reverb.getParams(),
        compressor: plugins[ch].compressor.getParams(),
        saturation: plugins[ch].saturation.getParams(),
        eq:         plugins[ch].eq.getParams(),
      };
    });
  }

  // If we're playing, push the new hitLog into the schedule so the change
  // is audible on the current loop iteration (same logic as addHit).
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') {
    scheduleAllHits();
  }
}

function pushUndo() {
  // Inside a batch the snapshot already happened at startBatch(). Skip.
  if (_batchDepth > 0) return;
  _undoStack.push(_captureState());
  if (_undoStack.length > MAX_HISTORY) _undoStack.shift();
  _redoStack = [];
  _updateUndoButtons();
}

function startBatch() {
  if (_batchDepth === 0) {
    _undoStack.push(_captureState());
    if (_undoStack.length > MAX_HISTORY) _undoStack.shift();
    _redoStack = [];
  }
  _batchDepth++;
}

function endBatch() {
  _batchDepth = Math.max(0, _batchDepth - 1);
  if (_batchDepth === 0) _updateUndoButtons();
}

function undo() {
  if (_undoStack.length === 0) {
    if (typeof showToast === 'function') showToast('Nothing to undo');
    return;
  }
  _redoStack.push(_captureState());
  if (_redoStack.length > MAX_HISTORY) _redoStack.shift();
  const snap = _undoStack.pop();
  _applyState(snap);
  if (typeof showToast === 'function') showToast('Undo');
  _updateUndoButtons();
}

function redo() {
  if (_redoStack.length === 0) {
    if (typeof showToast === 'function') showToast('Nothing to redo');
    return;
  }
  _undoStack.push(_captureState());
  if (_undoStack.length > MAX_HISTORY) _undoStack.shift();
  const snap = _redoStack.pop();
  _applyState(snap);
  if (typeof showToast === 'function') showToast('Redo');
  _updateUndoButtons();
}

function _updateUndoButtons() {
  const u = document.getElementById('undoBtn');
  const r = document.getElementById('redoBtn');
  if (u) u.disabled = _undoStack.length === 0;
  if (r) r.disabled = _redoStack.length === 0;
}

// Optional: clear history (called from clearSession when total wipe is
// desired). Not used in v1 — clearSession itself snapshots, so a CLEAR
// is undoable.
function clearHistory() {
  _undoStack = [];
  _redoStack = [];
  _batchDepth = 0;
  _updateUndoButtons();
}
