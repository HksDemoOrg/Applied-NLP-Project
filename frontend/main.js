// ─────────────────────────────────────────────
// main.js — init sequence and keyboard shortcuts
// This file MUST load last, after all other scripts.
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// KEYBOARD SHORTCUTS
// ─────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  switch(e.key.toLowerCase()) {
    case 'r': toggleRecord(); break;
    case ' ': e.preventDefault(); togglePlay(); break;
    case 'q': manualHit('kick');  break;
    case 'w': manualHit('snare'); break;
    case 'e': manualHit('hihat'); break;
    case 'a': manualHit('clap');  break;
    case '1': setFocus('kick');   break;
    case '2': setFocus('snare');  break;
    case '3': setFocus('hihat');  break;
    case '4': setFocus('clap');   break;
    case '0': setFocus('all');    break;
  }
});

// Scrub stub — kept for backward compat with any old onclick=scrubPlayhead refs
function scrubPlayhead(e) { /* no-op */ }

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
addLog('JARVIS', 'v0.8 ready. Drag .wav onto pads · Click ▦ Sequencer tab to program patterns · Beatbox + QUANTIZE turns hits into a pattern · Type "kick: 1 0 1 0..." in chat', null);
addLog('JARVIS', 'Shortcuts: 0=all 1=kick 2=snare 3=hihat 4=clap · R=record · Space=play hits · Q/W/E/A=pads', null);
emitCode('// Jarvis v0.8 — samples + sequencer + quantize + live code\n// Type setBpm(140) and click LIVE to hear it run as you type');
