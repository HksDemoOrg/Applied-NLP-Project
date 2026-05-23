// Integration scenario: realistic user flow.
//   1. defaults
//   2. user adds 3 hits (each snapshots, capturing master at defaults)
//   3. LLM "tighten the kit" → moves master comp + limiter (single batched snap)
//   4. user adds another hit (snapshots NEW master state)
//   5. user Ctrl+Z → should rewind hit 4, master unchanged
//   6. user Ctrl+Z → should rewind LLM command, master back to defaults
//   7. user Ctrl+Z → should rewind hit 3, hits down to 2, master still defaults

const vm = require('vm');
const fs = require('fs');

function makeParam(initial) { return { value: initial }; }
const masterCompressor = {
  threshold: makeParam(-8), ratio: makeParam(2),
  attack: makeParam(0.005), release: makeParam(0.1), knee: makeParam(6),
};
const masterLimiter = { threshold: makeParam(-1) };

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const hitLog = { kick:[], snare:[], hihat:[], clap:[] };
const muted = { kick:false, snare:false, hihat:false, clap:false };
let bpm = 120;
let synthsReady = true;
let isPlaying = false;
const toneNodes = {};
const plugins = {};
const projectState = { bpm:120, channels: {
  kick:{volume:80,mute:false,pattern:Array(16).fill(0)},
  snare:{volume:75,mute:false,pattern:Array(16).fill(0)},
  hihat:{volume:65,mute:false,pattern:Array(16).fill(0)},
  clap:{volume:70,mute:false,pattern:Array(16).fill(0)},
}};
function clamp(v,lo,hi){return Math.max(lo,Math.min(hi,v));}
function volumeToGain(v){return Math.pow(v/100,1.5);}
function renderAllMarkers(){} function renderSequencerRow(){} function scheduleAllHits(){}
function showToast(){}
const Tone = { Transport: { bpm: makeParam(120) } };
const document_ = { getElementById: () => null };

const ctx = {
  masterCompressor, masterLimiter, TRACKS, hitLog, muted, bpm, synthsReady,
  isPlaying, toneNodes, plugins, projectState, clamp, volumeToGain,
  renderAllMarkers, renderSequencerRow, scheduleAllHits, showToast, Tone,
  document: document_, JSON, console,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../history.js`, 'utf-8'), ctx);

// hitT/makeHit helpers (would normally come from state.js)
function makeHit(t, v) { return { t, v: v == null ? 1 : v }; }
ctx.makeHit = makeHit;

let failures = 0;
function assert(cond, msg) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}

function summary(label) {
  console.log(`  [${label}] hits=${hitLog.kick.length} comp=${masterCompressor.threshold.value} lim=${masterLimiter.threshold.value} undoStack=${vm.runInContext("_undoStack.length", ctx)} redoStack=${vm.runInContext("_redoStack.length", ctx)}`);
}

// Step 1 — defaults
summary('start');
assert(masterCompressor.threshold.value === -8, 'master starts at default -8');
assert(masterLimiter.threshold.value === -1, 'limiter starts at default -1');
assert(hitLog.kick.length === 0, 'no hits yet');

// Step 2 — add 3 hits (each is its own snapshot)
ctx.pushUndo(); hitLog.kick.push(makeHit(0.0, 1));
ctx.pushUndo(); hitLog.kick.push(makeHit(0.5, 1));
ctx.pushUndo(); hitLog.kick.push(makeHit(1.0, 1));
summary('after 3 hits');
assert(hitLog.kick.length === 3, '3 hits added');
assert(vm.runInContext("_undoStack.length", ctx) === 3, '3 snapshots on stack');

// Step 3 — LLM batched command: tighten the kit
ctx.startBatch();  // takes one snapshot (current = 3 hits, default master)
masterCompressor.threshold.value = -16;
masterCompressor.ratio.value = 4;
masterLimiter.threshold.value = -3;
ctx.endBatch();
summary('after LLM tighten');
assert(masterCompressor.threshold.value === -16, 'master now -16');
assert(vm.runInContext("_undoStack.length", ctx) === 4, '+1 snapshot for the LLM batch');

// Step 4 — user adds another hit
ctx.pushUndo(); hitLog.kick.push(makeHit(1.5, 0.7));
summary('after hit #4');
assert(hitLog.kick.length === 4, '4 hits');
assert(vm.runInContext("_undoStack.length", ctx) === 5, 'snapshot for hit 4 captured CURRENT master');

// Step 5 — Ctrl+Z (undo hit 4)
ctx.undo();
summary('after undo #1');
assert(hitLog.kick.length === 3, 'undo #1: hit 4 gone');
assert(masterCompressor.threshold.value === -16, 'undo #1: master stays at tight (-16)');
assert(masterLimiter.threshold.value === -3, 'undo #1: limiter stays at -3');

// Step 6 — Ctrl+Z (undo LLM tighten)
ctx.undo();
summary('after undo #2');
assert(hitLog.kick.length === 3, 'undo #2: still 3 hits (LLM tighten only touched master)');
assert(masterCompressor.threshold.value === -8, `undo #2: master back to default (got ${masterCompressor.threshold.value})`);
assert(masterLimiter.threshold.value === -1, `undo #2: limiter back to default (got ${masterLimiter.threshold.value})`);

// Step 7 — Ctrl+Z (undo hit 3)
ctx.undo();
summary('after undo #3');
assert(hitLog.kick.length === 2, 'undo #3: 2 hits');
assert(masterCompressor.threshold.value === -8, 'undo #3: master still at default');

// Step 8 — Ctrl+Shift+Z three times (redo all)
ctx.redo();
assert(hitLog.kick.length === 3, 'redo #1: back to 3 hits');
ctx.redo();
assert(masterCompressor.threshold.value === -16, 'redo #2: LLM tighten reapplied');
assert(masterLimiter.threshold.value === -3, 'redo #2: limiter reapplied');
ctx.redo();
assert(hitLog.kick.length === 4, 'redo #3: hit 4 back');
summary('after full redo');

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures);
