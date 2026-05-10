// ─────────────────────────────────────────────
// live-code.js — live-mode code editor.
//
// When live mode is on, the most recently added/changed line in the editor
// runs on debounce (250ms). The user types `setBpm(140)` and as soon as they
// stop typing, it fires. Type `setBpm(141)` next, only that runs (not 140).
//
// Implementation: track the last fired source. On each input, find the last
// non-empty, non-comment line that's NEW or CHANGED versus what we fired
// last. Then try to parse it; if it doesn't parse alone, walk backward
// including earlier lines (up to MAX_LOOKBACK) to support multi-line
// statements like:
//
//   setEQ('kick', {
//     highCut: 5000,
//     lowShelf: 3
//   })
//
// v0.8.1 changes
//   - Multi-line statements now fire (previously: only single-line statements
//     could parse, so any object-literal-spanning-lines would never run).
//   - Slightly cleaner snapshot management on no-op / parse-fail paths.
//
// Known limitations (still)
//   - Deletion handling: if you delete a line above an unchanged line, the
//     algorithm will incorrectly re-fire the now-shifted line. Acknowledged
//     in handoff_1; not fixed in this patch.
//   - Cross-statement state doesn't persist (each fire is its own
//     `new Function(...)` scope, so `let x = ...` then `console.log(x)` on
//     two separate fires won't work).
// ─────────────────────────────────────────────

let liveMode = false;
let liveDebounceTimer = null;
let lastFiredSource = '';     // full editor contents at time of last fire
let lastFiredLines = [];      // line array at time of last fire

const LIVE_MAX_LOOKBACK = 15; // lines to extend a multi-line block backward

function toggleLiveMode() {
  liveMode = !liveMode;
  const btn = document.getElementById('liveCodeBtn');
  const editor = document.getElementById('codeEditor');
  if (liveMode) {
    if (btn) { btn.classList.add('active'); btn.textContent = '◉ LIVE'; }
    if (editor) editor.classList.add('live-mode');
    addLog('JARVIS', 'LIVE mode ON — code runs as you type. Click LIVE again to turn off.', null);
    showToast('Live code: ON');
    // Snapshot current state so existing content isn't replayed
    lastFiredSource = editor ? editor.value : '';
    lastFiredLines = lastFiredSource.split('\n');
    editor?.addEventListener('input', onLiveInput);
  } else {
    if (btn) { btn.classList.remove('active'); btn.textContent = '○ LIVE'; }
    if (editor) editor.classList.remove('live-mode');
    addLog('JARVIS', 'LIVE mode OFF', null);
    showToast('Live code: OFF');
    editor?.removeEventListener('input', onLiveInput);
    if (liveDebounceTimer) { clearTimeout(liveDebounceTimer); liveDebounceTimer = null; }
  }
}

function onLiveInput() {
  if (!liveMode) return;
  if (liveDebounceTimer) clearTimeout(liveDebounceTimer);
  liveDebounceTimer = setTimeout(fireLiveStatement, 250);
}

// Find the most recently changed line; try to parse it as a single statement.
// If it doesn't parse, extend the block backward including earlier lines so
// multi-line constructs (object literals, multi-arg calls split across lines)
// can fire as a unit.
function fireLiveStatement() {
  const editor = document.getElementById('codeEditor');
  if (!editor) return;
  const current = editor.value;
  if (current === lastFiredSource) return;

  const currentLines = current.split('\n');

  // Find the last (highest-index) line that is non-empty, non-comment, and
  // either NEW or DIFFERENT from the corresponding line in lastFiredLines.
  let lastChangedIdx = -1;
  for (let i = currentLines.length - 1; i >= 0; i--) {
    const line = currentLines[i].trim();
    if (!line) continue;
    if (line.startsWith('//')) continue;
    const prev = lastFiredLines[i] !== undefined ? lastFiredLines[i].trim() : null;
    if (prev !== line) {
      lastChangedIdx = i;
      break;
    }
  }

  if (lastChangedIdx < 0) {
    // No new executable line. Update snapshot anyway so we don't keep diffing.
    lastFiredSource = current;
    lastFiredLines = currentLines;
    return;
  }

  // Try to find a parseable block. Start with the changed line alone, then
  // walk backward including earlier lines until we either parse or give up.
  let candidate = null;
  const startFloor = Math.max(0, lastChangedIdx - LIVE_MAX_LOOKBACK);
  for (let startIdx = lastChangedIdx; startIdx >= startFloor; startIdx--) {
    const block = currentLines.slice(startIdx, lastChangedIdx + 1).join('\n');
    try {
      new Function(block);
      candidate = block;
      break;
    } catch(e) { /* user is still typing or block is mid-construction */ }
  }

  if (!candidate) return; // nothing parses yet — wait for more input

  // Execute via the same sandbox used by RUN button
  const blockLines = candidate.split('\n');
  const firstLine = blockLines[0];
  const more = blockLines.length > 1 ? `  (+${blockLines.length - 1} more line${blockLines.length > 2 ? 's' : ''})` : '';
  codeLog('info', `// [LIVE] ${firstLine}${more}`);
  const result = executeCode(candidate);
  if (result.ok) {
    // Only commit the snapshot on successful execution. Keeps the diff
    // anchored to the last working state so syntax-error mid-typing doesn't
    // poison subsequent diffs.
    lastFiredSource = current;
    lastFiredLines = currentLines;
  } else {
    // Don't commit — leave the editor's "dirty" state so next valid edit retries
  }
}
