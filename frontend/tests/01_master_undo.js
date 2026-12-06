// Loads the REAL history.js source and exercises _captureMasterFx /
// _applyMasterFx / _captureState / _applyState. We mock just enough of
// the surrounding globals (masterCompressor / masterLimiter / projectState /
// bpm / hitLog / etc.) to drive the functions.

const vm = require('vm');
const fs = require('fs');

// ---- mock globals the script reads ----
function makeParam(initial) { return { value: initial }; }
const masterCompressor = {
  threshold: makeParam(-8),
  ratio:     makeParam(2),
  attack:    makeParam(0.005),
  release:   makeParam(0.1),
  knee:      makeParam(6),
};
const masterLimiter = { threshold: makeParam(-1) };

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const hitLog = { kick: [], snare: [], hihat: [], clap: [] };
const muted = { kick: false, snare: false, hihat: false, clap: false };
let bpm = 120;
let synthsReady = true;
let isPlaying = false;
const toneNodes = {};
const plugins = {};
const projectState = {
  bpm: 120,
  channels: { kick: { volume:80, mute:false, pattern:[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] }, snare:{volume:75,mute:false,pattern:Array(16).fill(0)}, hihat:{volume:65,mute:false,pattern:Array(16).fill(0)}, clap:{volume:70,mute:false,pattern:Array(16).fill(0)} },
  plugins: null,
};
function volumeToGain(v) { return Math.pow(v/100, 1.5); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function renderAllMarkers() {}     // no DOM in node
function renderSequencerRow() {}
function scheduleAllHits() {}
function showToast() {}
const Tone = { Transport: { bpm: makeParam(120) } };

// document.getElementById stubs — we want to verify the slider-sync branch
// of _applyMasterFx writes to the DOM elements when present.
const fakeEls = {};
function makeFakeEl(initial) { return { value: initial, textContent: '' }; }
fakeEls.masterCompThresh    = makeFakeEl(-8);
fakeEls.masterCompThreshVal = makeFakeEl(0);
fakeEls.masterCompRatio     = makeFakeEl(2);
fakeEls.masterCompRatioVal  = makeFakeEl(0);
fakeEls.masterLimThresh     = makeFakeEl(-1);
fakeEls.masterLimThreshVal  = makeFakeEl(0);
const document_ = { getElementById: (id) => fakeEls[id] || null };

// Build context with all the globals history.js expects
const ctx = {
  masterCompressor, masterLimiter,
  TRACKS, hitLog, muted, bpm, synthsReady, isPlaying, toneNodes, plugins,
  projectState, volumeToGain, clamp, renderAllMarkers, renderSequencerRow,
  scheduleAllHits, showToast, Tone,
  document: document_,
  console,
};
vm.createContext(ctx);
const src = fs.readFileSync(`${__dirname}/../history.js`, 'utf-8');
vm.runInContext(src, ctx);

let failures = 0;
function assert(cond, msg) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}

// ---- TEST A: _captureMasterFx reads live nodes ----
const cap = ctx._captureMasterFx();
assert(cap !== null, 'capture returns object when nodes present');
assert(cap.comp.threshold === -8,     `comp.threshold captured (${cap.comp.threshold})`);
assert(cap.comp.ratio === 2,          `comp.ratio captured (${cap.comp.ratio})`);
assert(cap.lim.threshold === -1,      `lim.threshold captured (${cap.lim.threshold})`);

// ---- TEST B: snapshot → mutate → restore round-trips ----
const snapBefore = ctx._captureState();
// Simulate an LLM "tighten the kit" command
masterCompressor.threshold.value = -18;
masterCompressor.ratio.value     = 6;
masterLimiter.threshold.value    = -3;
assert(masterCompressor.threshold.value === -18, 'mutated comp.threshold to -18');

// Now restore the pre-LLM snapshot (ctrl+Z behavior)
ctx._applyState(snapBefore);
assert(masterCompressor.threshold.value === -8, `comp.threshold restored to -8 (got ${masterCompressor.threshold.value})`);
assert(masterCompressor.ratio.value === 2,      `comp.ratio restored to 2 (got ${masterCompressor.ratio.value})`);
assert(masterLimiter.threshold.value === -1,    `lim.threshold restored to -1 (got ${masterLimiter.threshold.value})`);

// ---- TEST C: slider DOM sync ----
assert(fakeEls.masterCompThresh.value === -8,                 `slider DOM synced: thresh value`);
assert(fakeEls.masterCompThreshVal.textContent === '-8 dB',   `slider DOM readout text: "${fakeEls.masterCompThreshVal.textContent}"`);
assert(fakeEls.masterCompRatio.value === 2,                   `slider DOM: ratio value`);
assert(fakeEls.masterCompRatioVal.textContent === '2:1',      `slider DOM: ratio readout`);
assert(fakeEls.masterLimThresh.value === -1,                  `slider DOM: lim thresh value`);
assert(fakeEls.masterLimThreshVal.textContent === '-1 dB',    `slider DOM: lim readout`);

// ---- TEST D: backward compat — snapshot without `master` field ----
const oldSnap = { bpm: 120, hitLog: { kick:[], snare:[], hihat:[], clap:[] }, channels: projectState.channels, plugins: null };
// Set master to something distinctive first
masterCompressor.threshold.value = -22;
masterLimiter.threshold.value    = -5;
ctx._applyState(oldSnap);  // no `master` field
assert(masterCompressor.threshold.value === -22, `OLD snapshot (no .master) leaves comp.threshold alone (got ${masterCompressor.threshold.value})`);
assert(masterLimiter.threshold.value === -5,     `OLD snapshot leaves lim.threshold alone (got ${masterLimiter.threshold.value})`);

// ---- TEST E: partial master snapshot (only comp, no lim) ----
masterCompressor.threshold.value = -10;
masterLimiter.threshold.value    = -7;
ctx._applyState({ bpm: 120, hitLog: {kick:[],snare:[],hihat:[],clap:[]}, channels: projectState.channels, plugins: null, master: { comp: { threshold: -15 } } });
assert(masterCompressor.threshold.value === -15, `partial snap: comp.threshold applied (${masterCompressor.threshold.value})`);
assert(masterLimiter.threshold.value === -7,     `partial snap: lim untouched when not in snap (${masterLimiter.threshold.value})`);

// ---- TEST F: undo / redo stack depth around master changes ----
// Reset
masterCompressor.threshold.value = -8;
masterLimiter.threshold.value    = -1;
// history.js declares the stacks with top-level `let`, which a vm context does
// NOT expose as globalThis properties — `ctx._undoStack = []` would write a
// shadowed global and leave the real stacks untouched. Mutate them in-context.
vm.runInContext('_undoStack.length = 0; _redoStack.length = 0;', ctx);

ctx.pushUndo();                        // snapshot 1: comp=-8
masterCompressor.threshold.value = -16;
ctx.pushUndo();                        // snapshot 2: comp=-16
masterCompressor.threshold.value = -24;

ctx.undo();                            // restore snapshot 2
assert(masterCompressor.threshold.value === -16, `1st undo: comp.threshold → -16 (got ${masterCompressor.threshold.value})`);
ctx.undo();                            // restore snapshot 1
assert(masterCompressor.threshold.value === -8,  `2nd undo: comp.threshold → -8 (got ${masterCompressor.threshold.value})`);
ctx.redo();
assert(masterCompressor.threshold.value === -16, `redo: comp.threshold → -16 (got ${masterCompressor.threshold.value})`);

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures);
