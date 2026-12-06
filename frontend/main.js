// ─────────────────────────────────────────────
// main.js — init sequence and keyboard shortcuts
// This file MUST load last, after all other scripts.
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// KEYBOARD SHORTCUTS
// ─────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  // v0.8.9: undo / redo. Ctrl+Z (or Cmd+Z), Ctrl+Shift+Z, Ctrl+Y.
  // Handled before the single-key switch so 'z' isn't intercepted as a
  // regular keybinding when modifiers are present.
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (e.key === 'y' || e.key === 'Y') {
      e.preventDefault();
      redo();
      return;
    }
    // Ctrl+S to save project
    if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      if (typeof saveProject === 'function') saveProject();
      return;
    }
  }

  // v0.8.15: Delete / Backspace removes selected hits; Esc clears selection
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (typeof selectedHits !== 'undefined' && selectedHits.size > 0) {
      e.preventDefault();
      deleteSelectedHits();
      return;
    }
  }
  if (e.key === 'Escape') {
    if (typeof selectedHits !== 'undefined' && selectedHits.size > 0) {
      clearHitSelection();
      return;
    }
  }

  switch(e.key.toLowerCase()) {
    case 'r': togglePadRecord(); break; // v0.10: R = REC pads, no mic (BEATBOX is its own button)
    case ' ': e.preventDefault(); togglePlay(); break;
    case 'q': manualHit('kick');  break;
    case 'w': manualHit('snare'); break;
    case 'e': manualHit('hihat'); break;
    case 'a': manualHit('clap');  break;
    case 't': tapTempo(); break; // v0.8.16
    case '1': setFocus('kick');   break;
    case '2': setFocus('snare');  break;
    case '3': setFocus('hihat');  break;
    case '4': setFocus('clap');   break;
    case '0': setFocus('all');    break;
    // v0.9.1: loop tracks — 5/6/7/8 toggle record on looper lanes 1-4 (arm →
    // the take starts on the next downbeat; press again to close it). One
    // press per action (key-repeat ignored, matching 'd' and the nudge keys).
    case '5': case '6': case '7': case '8': {
      if (e.repeat) break;
      if (typeof looperToggleRecord === 'function') looperToggleRecord(Number(e.key) - 5);
      break;
    }
    case 'd': // v0.9: build-and-drop on the next downbeat (one-key live "drop")
      if (e.repeat) break; // hold = one drop, not a flood
      if (typeof drop === 'function') drop();
      break;
    // v0.8.18: nudge a loaded clip earlier '[' / later ']' to align it by ear.
    // Targets the focused channel; if none is focused, the first pad holding a
    // loaded clip. OS key-repeat is ignored (one press = one nudge) — tap
    // repeatedly to slide it into place.
    case '[':
    case ']': {
      if (e.repeat) break; // ignore OS key-repeat: one press = one nudge (no undo/emit flood)
      const step = (e.key === '[') ? -0.05 : 0.05;
      // target the focused channel only if IT holds a clip; otherwise the first pad that does
      const ch = (focusMode && focusMode !== 'all' && channelSource[focusMode] && channelSource[focusMode].isClip)
        ? focusMode
        : TRACKS.find(t => channelSource[t] && channelSource[t].isClip);
      if (ch && typeof nudgeClip === 'function') nudgeClip(ch, step);
      break;
    }
  }
});

// Pad key release → stop held loop-clips (mirrors the pad pointerup). Synth
// and short-sample pads no-op in releaseHit, so their behavior is unchanged.
// The keydown above auto-repeats while a key is held; manualHit's _held guard
// makes that idempotent for clips, and this keyup ends the hold.
document.addEventListener('keyup', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  switch (e.key.toLowerCase()) {
    case 'q': releaseHit('kick');  break;
    case 'w': releaseHit('snare'); break;
    case 'e': releaseHit('hihat'); break;
    case 'a': releaseHit('clap');  break;
  }
});

// ─────────────────────────────────────────────
// INIT
// ─────────────────────────────────────────────
pluginMemory.load();
buildTimeline();
initSynths();
setFocus('all');
updateKeyBtn();
renderPluginMemory();
renderSteTrace();
initSampleDragDrop();
renderSequencer();
initLibrary(); // fetch library/index.json (song catalog for compose-from-parts)
addLog('JARVIS', 'v0.8 ready. Drag .wav onto pads · Click ▦ Sequencer tab to program patterns · Beatbox + QUANTIZE turns hits into a pattern · Type "kick: 1 0 1 0..." in chat', null);
addLog('JARVIS', 'Shortcuts: 0=all 1=kick 2=snare 3=hihat 4=clap · R=record pads (no mic) · Space=play · Q/W/E/A=pads · Ctrl+Z=undo · Ctrl+S=save · Shift+click hit to select · Delete to remove selected', null);

// v0.8.16: master FX popover toggle. Reads the live values into the
// sliders on first open so they reflect current state (the LLM may have
// changed them via setMasterCompressor since defaults).
function toggleMasterPanel(e) {
  if (e) e.stopPropagation();
  const panel = document.getElementById('masterPanel');
  if (!panel) return;
  const opening = panel.style.display === 'none';
  panel.style.display = opening ? 'block' : 'none';
  if (opening && typeof masterCompressor !== 'undefined' && masterCompressor) {
    // Sync slider values to live nodes
    const ct = document.getElementById('masterCompThresh');
    const cr = document.getElementById('masterCompRatio');
    const lt = document.getElementById('masterLimThresh');
    if (ct) { ct.value = masterCompressor.threshold.value; document.getElementById('masterCompThreshVal').textContent = ct.value + ' dB'; }
    if (cr) { cr.value = masterCompressor.ratio.value;     document.getElementById('masterCompRatioVal').textContent = cr.value + ':1'; }
    if (lt) { lt.value = masterLimiter.threshold.value;    document.getElementById('masterLimThreshVal').textContent = lt.value + ' dB'; }
  }
}

// Close master panel on outside click. Ignores clicks on the MASTER button
// itself (that already toggles) and inside the panel.
document.addEventListener('click', (e) => {
  const panel = document.getElementById('masterPanel');
  if (!panel || panel.style.display === 'none') return;
  if (panel.contains(e.target)) return;
  const btn = document.getElementById('masterBtn');
  if (btn && btn.contains(e.target)) return;
  panel.style.display = 'none';
});
emitCode('// Jarvis v0.8 — samples + sequencer + quantize + live code\n// Type setBpm(140) and click LIVE to hear it run as you type');