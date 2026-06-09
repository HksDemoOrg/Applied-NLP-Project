// ─────────────────────────────────────────────
// project.js — save current project to JSON, load one back.
//
// Storage shape mirrors what history.js captures for undo snapshots, so
// the load path can pipe through _applyState (defined in history.js) and
// get all the UI sync (sliders, mute buttons, pattern cells, Tone nodes,
// plugin _values, marker DOM) for free.
//
// Saved fields
//   version    — schema marker for future-compat
//   savedAt    — ISO timestamp, informational
//   bpm        — number
//   hitLog     — { kick: [{t, v}, ...], snare: [...], hihat: [...], clap: [...] }
//   channels   — projectState.channels (volume/mute/pattern/legacy FX fields)
//   plugins    — projectState.plugins (each plugin's getParams() result)
//
// NOT saved (same gaps as undo)
//   - Sample buffers (drag-dropped WAVs). On load, sample channels revert
//     to synth mode until reloaded. Saving the audio bytes would bloat the
//     file from KB to MB+, so for now we just save what's symbolic.
//   - Sensitivity, focus mode — session-runtime, not project content.
//   - Playback position, recording state.
// ─────────────────────────────────────────────

const PROJECT_SCHEMA_VERSION = 'jarvis-v0.8.17';

function saveProject() {
  const data = {
    version:  PROJECT_SCHEMA_VERSION,
    savedAt:  new Date().toISOString(),
    bpm:      bpm,
    // Deep clone via JSON to dodge any reactive surprises from mutating
    // the live state mid-stringify (paranoia, not currently a real risk).
    hitLog:   JSON.parse(JSON.stringify(hitLog)),
    channels: JSON.parse(JSON.stringify(projectState.channels)),
    plugins:  projectState.plugins ? JSON.parse(JSON.stringify(projectState.plugins)) : null,
    // v0.8.17: master bus FX. _captureMasterFx is defined in history.js;
    // null-tolerant on load via _applyMasterFx in _applyState.
    master:   (typeof _captureMasterFx === 'function') ? _captureMasterFx() : null,
    // v0.9: per-channel varispeed pitch. null-tolerant on load (older files
    // won't have this field; _applyState no-ops when pitchRates is absent).
    pitchRates: (typeof _capturePitchRates === 'function') ? _capturePitchRates() : null,
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const ts   = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `jarvis_project_${ts}.json`;
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const totalHits = TRACKS.reduce((sum, ch) => sum + (hitLog[ch] || []).length, 0);
  addLog('JARVIS', `Project saved → ${filename} (${totalHits} hits, ${bpm} BPM)`, null);
  emitCode(`saveProject() // → ${filename}`);
  showToast('Project saved');
}

async function loadProjectFromFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);

    // Minimal validation — accept anything with the right shape.
    if (!data || typeof data !== 'object') throw new Error('Not an object');
    if (!data.hitLog || typeof data.hitLog !== 'object') throw new Error('Missing hitLog');
    if (!data.channels || typeof data.channels !== 'object') throw new Error('Missing channels');

    // Sanity: hitLog should have arrays for every track. If a saved file is
    // missing one, default to empty so apply doesn't crash on undefined.
    TRACKS.forEach(ch => {
      if (!Array.isArray(data.hitLog[ch])) data.hitLog[ch] = [];
    });

    // Snapshot current state before clobbering so the user can Ctrl+Z out
    // of a regrettable load.
    if (typeof pushUndo === 'function') pushUndo();

    // _applyState lives in history.js; it knows how to sync DOM, Tone
    // nodes, and projectState in one pass.
    if (typeof _applyState !== 'function') {
      throw new Error('history module not loaded — cannot apply project');
    }
    _applyState({
      bpm:        typeof data.bpm === 'number' ? data.bpm : 120,
      hitLog:     data.hitLog,
      channels:   data.channels,
      plugins:    data.plugins    || null,
      master:     data.master     || null,     // v0.8.17
      pitchRates: data.pitchRates || null,     // v0.9 — absent in older files
    });

    addLog('JARVIS', `Project loaded ← ${file.name} (schema ${data.version || 'unknown'})`, null);
    emitCode(`// loaded ${file.name}`);
    showToast('Project loaded');
  } catch (err) {
    addLog('JARVIS', `Load failed: ${err.message}`, null);
    showToast('Load failed');
    console.error(err);
  }
}

// Open a file picker — used by the LOAD button in the topbar.
function triggerLoadProjectDialog() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.display = 'none';
  input.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) loadProjectFromFile(file);
    document.body.removeChild(input);
  });
  document.body.appendChild(input);
  input.click();
}