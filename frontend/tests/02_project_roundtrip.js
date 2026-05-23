// End-to-end project save/load round-trip, with master FX in the saved JSON.
// Loads BOTH history.js and project.js in the same context and verifies that
// data saved by saveProject() can be loaded back via _applyState with master
// preserved.

const vm = require('vm');
const fs = require('fs');

function makeParam(initial) { return { value: initial }; }
const masterCompressor = {
  threshold: makeParam(-8), ratio: makeParam(2),
  attack: makeParam(0.005), release: makeParam(0.1), knee: makeParam(6),
};
const masterLimiter = { threshold: makeParam(-1) };

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const hitLog = {
  kick:  [{ t: 0,    v: 1 }, { t: 0.5,  v: 0.6 }, { t: 1.0, v: 0.3 }],
  snare: [{ t: 0.25, v: 1 }],
  hihat: [], clap: [],
};
const muted = { kick:false, snare:false, hihat:false, clap:false };
let bpm = 144;
let synthsReady = true;
let isPlaying = false;
const toneNodes = {};
const plugins = {};
const projectState = {
  bpm: 144,
  channels: {
    kick:  { volume:90, mute:false, pattern:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0] },
    snare: { volume:75, mute:false, pattern:[0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0] },
    hihat: { volume:65, mute:true,  pattern:Array(16).fill(0) },
    clap:  { volume:70, mute:false, pattern:Array(16).fill(0) },
  },
  plugins: null,
};
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function volumeToGain(v) { return Math.pow(v/100, 1.5); }
function renderAllMarkers() {}
function renderSequencerRow() {}
function scheduleAllHits() {}
function showToast() {}
function addLog() {}
function emitCode() {}
const Tone = { Transport: { bpm: makeParam(144) } };

// Capture the blob URL + filename instead of triggering a download
let capturedBlob = null, capturedFilename = null;
const fakeEls = {};
fakeEls.masterCompThresh    = { value: -8, textContent: '' };
fakeEls.masterCompThreshVal = { value: 0,  textContent: '' };
fakeEls.masterCompRatio     = { value: 2,  textContent: '' };
fakeEls.masterCompRatioVal  = { value: 0,  textContent: '' };
fakeEls.masterLimThresh     = { value: -1, textContent: '' };
fakeEls.masterLimThreshVal  = { value: 0,  textContent: '' };
fakeEls.bpmDisplay          = { value: 0,  textContent: '' };
fakeEls.bpmVal              = { value: 0,  textContent: '' };
fakeEls.bpmSlider           = { value: 0,  textContent: '' };
function newEl() {
  const el = { style:{}, click:()=>{}, value:0, textContent:'',
               appendChild:()=>{}, querySelector:()=>null,
               classList:{add:()=>{},remove:()=>{},toggle:()=>{}} };
  return el;
}
const document_ = {
  getElementById: (id) => fakeEls[id] || null,
  createElement: () => newEl(),
  body: { appendChild: ()=>{}, removeChild: ()=>{} },
};
const URL_ = {
  createObjectURL: (blob) => { capturedBlob = blob; return 'blob:fake'; },
  revokeObjectURL: () => {},
};
class FakeBlob {
  constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; }
  text() { return Promise.resolve(this.parts.join('')); }
}

const ctx = {
  masterCompressor, masterLimiter,
  TRACKS, hitLog, muted, bpm, synthsReady, isPlaying, toneNodes, plugins,
  projectState, clamp, volumeToGain, renderAllMarkers, renderSequencerRow,
  scheduleAllHits, showToast, addLog, emitCode, Tone,
  document: document_, URL: URL_, Blob: FakeBlob,
  JSON, setTimeout: () => {}, console,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../history.js`, 'utf-8'), ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../project.js`, 'utf-8'), ctx);

let failures = 0;
function assert(cond, msg) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}

// ---- SAVE PATH ----
// LLM moves the master comp aggressively, then we save
masterCompressor.threshold.value = -14;
masterCompressor.ratio.value     = 5;
masterLimiter.threshold.value    = -2.5;

ctx.saveProject();
assert(capturedBlob !== null, 'saveProject created a Blob');

// Parse the saved JSON
const savedText = capturedBlob.parts.join('');
const savedData = JSON.parse(savedText);

assert(savedData.version === 'jarvis-v0.8.17',     `schema version (got ${savedData.version})`);
assert(savedData.bpm === 144,                       `bpm saved (got ${savedData.bpm})`);
assert(savedData.master !== null && savedData.master !== undefined, 'master field present in saved JSON');
assert(savedData.master.comp.threshold === -14,     `master comp.threshold in JSON (got ${savedData.master.comp.threshold})`);
assert(savedData.master.comp.ratio === 5,           `master comp.ratio in JSON (got ${savedData.master.comp.ratio})`);
assert(savedData.master.lim.threshold === -2.5,     `master lim.threshold in JSON (got ${savedData.master.lim.threshold})`);
assert(savedData.hitLog.kick.length === 3,          `hitLog.kick has 3 entries`);
assert(savedData.hitLog.kick[1].t === 0.5,          `hit[1].t roundtrip`);
assert(savedData.hitLog.kick[1].v === 0.6,          `hit[1].v roundtrip (got ${savedData.hitLog.kick[1].v})`);
assert(savedData.channels.kick.pattern[0] === 1,    `pattern[0]`);
assert(savedData.channels.hihat.mute === true,      `hihat.mute saved`);

// ---- LOAD PATH ----
// Reset the live state to defaults, then load
masterCompressor.threshold.value = -8;
masterCompressor.ratio.value     = 2;
masterLimiter.threshold.value    = -1;
hitLog.kick = []; hitLog.snare = []; hitLog.hihat = []; hitLog.clap = [];
projectState.channels.hihat.mute = false;

const fakeFile = { text: () => Promise.resolve(savedText), name: 'test.json' };
(async () => {
  await ctx.loadProjectFromFile(fakeFile);

  assert(masterCompressor.threshold.value === -14, `LOAD: master comp.threshold restored (got ${masterCompressor.threshold.value})`);
  assert(masterCompressor.ratio.value === 5,        `LOAD: master comp.ratio restored (got ${masterCompressor.ratio.value})`);
  assert(masterLimiter.threshold.value === -2.5,    `LOAD: master lim.threshold restored (got ${masterLimiter.threshold.value})`);

  assert(hitLog.kick.length === 3,                   `LOAD: hitLog.kick restored (length ${hitLog.kick.length})`);
  assert(hitLog.kick[1].t === 0.5,                   `LOAD: hit[1].t = ${hitLog.kick[1].t}`);
  assert(hitLog.kick[1].v === 0.6,                   `LOAD: hit[1].v = ${hitLog.kick[1].v}`);
  assert(projectState.channels.hihat.mute === true,  `LOAD: hihat.mute restored`);

  // ---- LOAD BACKWARD-COMPAT: an old v0.8.14 file with no master field ----
  masterCompressor.threshold.value = -10;
  const oldData = {
    version: 'jarvis-v0.8.14',
    savedAt: '2026-04-01',
    bpm: 120,
    hitLog: { kick:[], snare:[], hihat:[], clap:[] },
    channels: projectState.channels,
    plugins: null,
    // intentionally no `master`
  };
  const oldFile = { text: () => Promise.resolve(JSON.stringify(oldData)), name: 'old.json' };
  await ctx.loadProjectFromFile(oldFile);
  assert(masterCompressor.threshold.value === -10, `LOAD old file (no master) → master.threshold UNCHANGED (got ${masterCompressor.threshold.value})`);

  console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
  process.exit(failures);
})();
