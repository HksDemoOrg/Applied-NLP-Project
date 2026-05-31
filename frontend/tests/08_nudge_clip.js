// Unit test: nudgeClip (api.js) — shifts a loaded clip's single trigger hit
// earlier/later in the loop so overlapping song stems can be aligned by ear.
// Loads the real api.js in a vm with stubs (same pattern as the other suites).
// moveHit is stubbed to mimic the real clamp+mutate so we can assert end-state;
// the real moveHit (transport.js) is already covered by drag/move behavior.

const vm = require('vm');
const fs = require('fs');

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const TIMELINE_S = 16;
const hitLog = { kick: [], snare: [], hihat: [], clap: [] };
const channelSource = {};
function makeHit(t, v) { return { t, v }; }
function hitT(h) { return h.t; }
function hitV(h) { return h.v; }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

let moveHitCalls = [];
let addLogCalls = 0;
// Stub moveHit: record + perform the same clamp/mutate the real one does so we
// can assert the clip's hit actually moved.
function moveHit(type, fromT, toT) {
  toT = clamp(toT, 0, TIMELINE_S);
  moveHitCalls.push({ type, fromT, toT });
  hitLog[type][0] = makeHit(toT, hitV(hitLog[type][0]));
}

const noop = () => {};
const ctx = {
  console, Math, Number, JSON, Array, Object,
  TRACKS, TIMELINE_S, hitLog, channelSource,
  makeHit, hitT, hitV, clamp, moveHit,
  addLog: () => { addLogCalls++; },
  codeLog: noop, emitCode: noop, showToast: noop, getProjectState: noop,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../api.js`, 'utf-8'), ctx);
const { nudgeClip } = ctx;

let failures = 0;
function eq(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` — expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}
function near(label, actual, expected, tol = 1e-9) {
  const ok = Math.abs(actual - expected) <= tol;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${actual}${ok ? '' : ` — expected ~${expected}`}`);
  if (!ok) failures++;
}

// --- A loaded clip on snare, sitting at t=0 ---
channelSource.snare = { mode: 'sample', isClip: true, player: {} };
hitLog.snare = [makeHit(0, 1)];

moveHitCalls = [];
eq('nudge later returns true', nudgeClip('snare', 0.05), true);
eq('moveHit called once', moveHitCalls.length, 1);
near('clip moved to 0.05', hitLog.snare[0].t, 0.05);
eq('velocity preserved', hitLog.snare[0].v, 1);

near('nudge later again → 0.10', (nudgeClip('snare', 0.05), hitLog.snare[0].t), 0.10);
near('nudge earlier → 0.05', (nudgeClip('snare', -0.05), hitLog.snare[0].t), 0.05);

// --- Clamp at the low edge, and no-op when already pinned ---
hitLog.snare = [makeHit(0.02, 1)];
moveHitCalls = [];
eq('nudge below 0 clamps (returns true, it did move)', nudgeClip('snare', -0.05), true);
near('clamped to 0', hitLog.snare[0].t, 0);
eq('moveHit called for the clamping move', moveHitCalls.length, 1);
eq('already at 0 → no-op returns false', nudgeClip('snare', -0.05), false);
eq('moveHit NOT called on no-op', moveHitCalls.length, 1);

// --- Clamp at the high edge ---
hitLog.snare = [makeHit(15.99, 1)];
eq('nudge past end clamps (returns true)', nudgeClip('snare', 0.05), true);
near('clamped to TIMELINE_S', hitLog.snare[0].t, 16);
eq('at end → no-op returns false', nudgeClip('snare', 0.05), false);

// --- Guard: non-clip channel is left alone ---
channelSource.kick = { mode: 'synth', isClip: false };
hitLog.kick = [makeHit(0, 1)];
moveHitCalls = [];
addLogCalls = 0;
eq('non-clip pad returns false', nudgeClip('kick', 0.05), false);
eq('non-clip: moveHit not called', moveHitCalls.length, 0);
eq('non-clip: warned via addLog', addLogCalls, 1);
near('non-clip hit untouched', hitLog.kick[0].t, 0);

// --- Guard: clip flag but empty hitLog ---
channelSource.clap = { mode: 'sample', isClip: true };
hitLog.clap = [];
eq('empty hitLog returns false', nudgeClip('clap', 0.05), false);

// --- Guard: no source loaded at all ---
eq('missing channelSource returns false', nudgeClip('hihat', 0.05), false);

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
