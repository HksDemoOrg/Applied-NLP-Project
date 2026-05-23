// Loads the real api.js and exercises the standalone setter vs. the buildApi
// wrapper, counting calls to addLog / emitCode / codeLog. This is the
// concrete behavior check on fix #2: slider drags (which call the standalone
// directly) must produce zero log entries; LLM/code-editor calls (via
// buildApi) must produce visible entries.

const vm = require('vm');
const fs = require('fs');

function makeParam(initial) { return { value: initial }; }
const masterCompressor = {
  threshold: makeParam(-8), ratio: makeParam(2),
  attack: makeParam(0.005), release: makeParam(0.1), knee: makeParam(6),
};
const masterLimiter = { threshold: makeParam(-1) };

// log-counting harness
let addLogCount = 0, emitCodeCount = 0, codeLogCount = 0;
function addLog()    { addLogCount++; }
function emitCode()  { emitCodeCount++; }
function codeLog()   { codeLogCount++; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function showToast() {}

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const projectState = { bpm: 120, channels: {
  kick:{volume:80,mute:false,solo:false,pattern:Array(16).fill(0),eq:{},compressor:{},reverb:{},distortion:{},saturation:{},noise:{},velocity:0.8,swing:0},
  snare:{volume:75,mute:false,solo:false,pattern:Array(16).fill(0),eq:{},compressor:{},reverb:{},distortion:{},saturation:{},noise:{},velocity:0.8,swing:0},
  hihat:{volume:65,mute:false,solo:false,pattern:Array(16).fill(0),eq:{},compressor:{},reverb:{},distortion:{},saturation:{},noise:{},velocity:0.8,swing:0},
  clap:{volume:70,mute:false,solo:false,pattern:Array(16).fill(0),eq:{},compressor:{},reverb:{},distortion:{},saturation:{},noise:{},velocity:0.8,swing:0},
}};
let bpm = 120;
let synthsReady = true;
const toneNodes = {};
const plugins = {};
const hitLog = { kick:[], snare:[], hihat:[], clap:[] };
const muted = { kick:false, snare:false, hihat:false, clap:false };

// Stubs for the other API functions api.js references
function setBpm() {} function setVol() {} function toggleMute() {} function clearSession() {}
function setFocus() {} function pluginSetParam() {} function pluginGetParams() {}
function addHit() {} function removeHit() {} function moveHit() {} function setHitVelocity() {}
function exportLoopWav() {} function saveProject() {} function triggerLoadProjectDialog() {}
function quantizeHits() {} function quantizeAllHits() {}
function startBatch() {} function endBatch() {}
function getProjectState() { return projectState; }
const Tone = { Transport: { bpm: makeParam(120), swing: 0 } };

const ctx = {
  masterCompressor, masterLimiter, addLog, emitCode, codeLog, clamp,
  showToast, TRACKS, projectState, bpm, synthsReady, toneNodes, plugins,
  hitLog, muted, setBpm, setVol, toggleMute, clearSession, setFocus,
  pluginSetParam, pluginGetParams, addHit, removeHit, moveHit, setHitVelocity,
  exportLoopWav, saveProject, triggerLoadProjectDialog, quantizeHits,
  quantizeAllHits, startBatch, endBatch, getProjectState,
  Tone, JSON, console,
  document: { getElementById: () => ({ value: 0, textContent: '' }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../api.js`, 'utf-8'), ctx);

let failures = 0;
function assert(cond, msg) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}

// ---- TEST A: 30 standalone calls (simulating a slider drag) ----
addLogCount = 0; emitCodeCount = 0; codeLogCount = 0;
for (let i = 0; i < 30; i++) {
  ctx.setMasterCompressor({ threshold: -8 - i * 0.5 });
}
assert(addLogCount === 0,    `30 standalone calls produced ${addLogCount} addLog (want 0)`);
assert(emitCodeCount === 0,  `30 standalone calls produced ${emitCodeCount} emitCode (want 0)`);
assert(codeLogCount === 0,   `30 standalone calls produced ${codeLogCount} codeLog (want 0)`);
assert(masterCompressor.threshold.value === -8 - 29 * 0.5, `state still got mutated (final threshold ${masterCompressor.threshold.value})`);

// ---- TEST B: 30 standalone setMasterLimiter calls ----
addLogCount = 0; emitCodeCount = 0; codeLogCount = 0;
for (let i = 0; i < 30; i++) {
  ctx.setMasterLimiter({ threshold: -1 - i * 0.2 });
}
assert(addLogCount === 0,    `30 limiter standalone calls: addLog=${addLogCount}`);
assert(emitCodeCount === 0,  `30 limiter standalone calls: emitCode=${emitCodeCount}`);

// ---- TEST C: buildApi wrapper DOES emit per call (LLM path) ----
const api = ctx.buildApi();
addLogCount = 0; emitCodeCount = 0; codeLogCount = 0;
api.setMasterCompressor({ threshold: -12, ratio: 4 });
assert(emitCodeCount === 1,  `1 buildApi call: emitCode=${emitCodeCount} (want 1)`);
assert(codeLogCount === 1,   `1 buildApi call: codeLog=${codeLogCount} (want 1)`);
assert(addLogCount === 0,    `1 buildApi call: addLog=${addLogCount} (want 0 — addLog removed from this path)`);

api.setMasterLimiter({ threshold: -2 });
assert(emitCodeCount === 2,  `2 buildApi calls total: emitCode=${emitCodeCount}`);
assert(codeLogCount === 2,   `2 buildApi calls total: codeLog=${codeLogCount}`);

// ---- TEST D: pre-init guard (nodes null) returns silently ----
const ctx2 = { ...ctx };
ctx2.masterCompressor = null;
ctx2.masterLimiter = null;
vm.createContext(ctx2);
vm.runInContext(fs.readFileSync(`${__dirname}/../api.js`, 'utf-8'), ctx2);
let preInitLogs = 0;
ctx2.addLog = () => preInitLogs++;
ctx2.emitCode = () => preInitLogs++;
ctx2.setMasterCompressor({ threshold: -10 });
ctx2.setMasterLimiter({ threshold: -3 });
assert(preInitLogs === 0, `pre-init slider drag: zero log entries (got ${preInitLogs}) — old behavior would have spammed "Master bus not ready"`);

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures);
