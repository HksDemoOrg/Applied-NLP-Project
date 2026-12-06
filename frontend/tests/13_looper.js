// Loads the REAL looper.js source and exercises the pure timing helpers, the
// record-guard paths, and the mute/clear semantics against a fabricated take.
// The browser-only capture path (getUserMedia/AudioWorklet) is NOT driven
// here — that's the ear-test's job — but every branch that can run headless is.
//
// v0.9.1 free-run model under test: recording is press-to-press (starts
// immediately, no transport requirement), the loop length is exactly the
// recorded duration, and lanes are independent of the beat.
//
// vm gotcha (see 01_master_undo.js): top-level `let`/`const` in the loaded
// script are NOT exposed as context properties — only `function` declarations
// are. Mutate/read looperTracks and _looperRecTrack via vm.runInContext.

const vm = require('vm');
const fs = require('fs');
const path = require('path');

let failures = 0;
function assert(cond, msg) {
  if (cond) { console.log(`  ok  ${msg}`); }
  else { console.error(`  FAIL ${msg}`); failures++; }
}

// ---- mock globals the script reads ----
const logs = [];
const toasts = [];
function makeFakePlayer() {
  return {
    stops: 0, starts: 0, disposed: 0, lastStartArgs: null, loop: false,
    stop() { this.stops++; },
    start(t, o) { this.starts++; this.lastStartArgs = [t, o]; },
    dispose() { this.disposed++; },
    connect() { return this; },
  };
}
function FakeGain(v) {
  this.gain = { value: v == null ? 1 : v };
  this.connect = () => this;
  this.toDestination = () => this;
  this.dispose = () => {};
}

const ctx = vm.createContext({
  console,
  setTimeout, clearTimeout, setInterval, clearInterval,
  masterBusIn: {},
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  volumeToGain: (v) => Math.pow(Math.max(0, Math.min(100, v)) / 100, 1.5),
  Tone: {
    now: () => 100,
    start: () => ({ catch: () => {} }), // fire-and-forget, never awaited
    context: { rawContext: { sampleRate: 48000 } },
    Transport: { state: 'stopped' }, // free-run: looper must NOT care
    Gain: FakeGain,
  },
  addLog: (who, msg) => logs.push(msg),
  showToast: (msg) => toasts.push(msg),
  // no `document`, no `navigator`, no `window` — lane rendering no-ops and
  // the mic/capture context is unavailable (that's the headless guard path)
  __mkPlayer: makeFakePlayer,
});

const src = fs.readFileSync(path.join(__dirname, '..', 'looper.js'), 'utf8');
vm.runInContext(src, ctx);

const lastLog = () => logs[logs.length - 1] || '';

(async () => {
  // ---- TEST A: pure helpers ----
  assert(ctx._looperClampTakeDur(0.1) === null, `clampTakeDur: 0.1s misclick → null`);
  assert(ctx._looperClampTakeDur(0.24) === null, `clampTakeDur: just under min → null`);
  assert(ctx._looperClampTakeDur(1.5) === 1.5, `clampTakeDur: normal take passes through`);
  assert(ctx._looperClampTakeDur(120) === 60, `clampTakeDur: clamps to the 60s cap`);
  assert(ctx._looperClampTakeDur(NaN) === null, `clampTakeDur: NaN → null`);

  assert(ctx._looperSliceIndex(10, 10.5, 0.05, 48000) === Math.round(0.55 * 48000),
    `sliceIndex = (press+comp-capStart)*sr`);
  assert(ctx._looperSliceIndex(10, 9.0, 0, 48000) === 0, `sliceIndex clamps negative → 0`);

  assert(Math.abs(ctx._looperCompSec() - 0.03) < 1e-9, `comp default = 30ms input-lag guess`);
  ctx.setLooperLatencyMs(60);
  assert(Math.abs(ctx._looperCompSec() - 0.06) < 1e-9, `comp override 60ms wins`);
  ctx.setLooperLatencyMs(null);
  assert(Math.abs(ctx._looperCompSec() - 0.03) < 1e-9, `comp override cleared → auto again`);

  // ---- TEST B: record guards (free-run — transport must NOT matter) ----
  // B1: headless (no getUserMedia) → start rolls back clean; and the failure
  // is about the MIC, not about the transport ("press ▶" is the old model).
  let r = await ctx.looperToggleRecord(0);
  assert(r === false, `record fails without a mic`);
  assert(vm.runInContext('looperTracks[0].state', ctx) === 'empty', `track 0 rolled back to empty`);
  assert(vm.runInContext('_looperRecTrack', ctx) === -1, `recording slot released after mic failure`);
  assert(logs.some(l => /getUserMedia|mic/i.test(l)) && !logs.some(l => /press ▶/.test(l)),
    `failure is mic-related, never transport-related (free-run)`);

  // B2: single recording slot — a second lane can't start while one is claimed.
  vm.runInContext('_looperRecTrack = 1', ctx);
  r = await ctx.looperToggleRecord(0);
  assert(r === false, `second record refused while lane 2 holds the slot`);
  assert(/Already recording/.test(lastLog()), `log names the busy lane`);
  vm.runInContext('_looperRecTrack = -1', ctx);

  // B3: out-of-range voice calls.
  assert(ctx.recordLoop(9) === false && /1-4/.test(lastLog()), `recordLoop(9) rejected with range hint`);
  assert(ctx.clearLoop(0) === false, `clearLoop(0) rejected (tracks are 1-based)`);
  assert(ctx.stopLoopRecording() === false && /No loop track is recording/.test(lastLog()),
    `stopLoopRecording with nothing recording → friendly no-op`);

  // B4: stop on a lane that isn't recording → false, state untouched.
  assert(ctx._looperStopTake(1) === false, `stopTake on an idle lane → false`);
  assert(vm.runInContext('looperTracks[1].state', ctx) === 'empty', `idle lane stays empty`);

  // ---- TEST C: press-to-press take math via _looperStopTake ----
  // Fabricate an in-flight recording and drive the stop path: durSec must be
  // exactly stop-press minus record-press (Tone.now()=100 in this fake).
  vm.runInContext(`
    looperTracks[1].state = 'recording';
    looperTracks[1]._recStart = 97.5;
    _looperRecTrack = 1;
  `, ctx);
  r = ctx._looperStopTake(1);
  assert(r === true, `stopTake accepts a 2.5s take`);
  assert(Math.abs(vm.runInContext('looperTracks[1].durSec', ctx) - 2.5) < 1e-9,
    `take length = press-to-press (2.5s, got ${vm.runInContext('looperTracks[1].durSec', ctx)})`);
  assert(vm.runInContext('looperTracks[1].state', ctx) === 'closing', `state → closing`);
  // Cancel the pending finalize (its capture chunks don't exist headless).
  vm.runInContext(`looperTracks[1]._timers.forEach(t => clearTimeout(t)); looperTracks[1]._timers = [];
    looperTracks[1].state = 'empty'; _looperRecTrack = -1;`, ctx);

  // C2: a too-short press-to-press is discarded.
  vm.runInContext(`
    looperTracks[1].state = 'recording';
    looperTracks[1]._recStart = 99.9;
    _looperRecTrack = 1;
  `, ctx);
  r = ctx._looperStopTake(1);
  assert(r === false, `0.1s take rejected as a misclick`);
  assert(vm.runInContext('looperTracks[1].state', ctx) === 'empty', `misclick lane back to empty`);
  assert(/too short/.test(lastLog()), `misclick logged`);
  assert(vm.runInContext('_looperRecTrack', ctx) === -1, `slot released after misclick`);

  // ---- TEST D: fader / mute / clear semantics on a fabricated take ----
  vm.runInContext(`
    looperTracks[2].player = __mkPlayer();
    looperTracks[2].gain = new Tone.Gain(1);
    looperTracks[2].state = 'playing';
    looperTracks[2].durSec = 3.2;
  `, ctx);
  const p2 = vm.runInContext('looperTracks[2].player', ctx);
  const vg = (v) => Math.pow(v / 100, 1.5); // mirror of volumeToGain

  // Fader follows the drum channels' volume curve.
  assert(ctx.looperSetVol(2, 50) === true, `fader accepts a value`);
  assert(Math.abs(vm.runInContext('looperTracks[2].gain.gain.value', ctx) - vg(50)) < 1e-9,
    `fader 50 → volumeToGain(50) on the live gain`);
  assert(ctx.looperSetVol(2, 250) === true &&
    Math.abs(vm.runInContext('looperTracks[2].gain.gain.value', ctx) - vg(100)) < 1e-9,
    `fader clamps to 100`);
  ctx.looperSetVol(2, 50);

  assert(ctx.looperSetMuted(2, true) === true, `mute succeeds on a take`);
  assert(vm.runInContext('looperTracks[2].gain.gain.value', ctx) === 0, `mute = gain 0`);
  assert(vm.runInContext('looperTracks[2].state', ctx) === 'muted', `state → muted`);
  assert(p2.stops === 0, `mute does NOT stop the player (keeps its place)`);

  // Fader moves while muted don't unmute — they apply on unmute.
  ctx.looperSetVol(2, 80);
  assert(vm.runInContext('looperTracks[2].gain.gain.value', ctx) === 0, `fader while muted stays silent`);
  assert(ctx.muteLoop(3, false) === true, `muteLoop(3,false) hits index 2 (1-based wrapper)`);
  assert(Math.abs(vm.runInContext('looperTracks[2].gain.gain.value', ctx) - vg(80)) < 1e-9,
    `unmute restores the fader value (80), not full gain`);
  assert(vm.runInContext('looperTracks[2].state', ctx) === 'playing', `state → playing`);

  assert(ctx.looperSetMuted(0, true) === false, `mute on empty lane → false`);
  assert(ctx.looperSetVol(9, 50) === false, `fader on a nonexistent lane → false`);

  // ---- TEST E: clear + clearSession ----
  assert(ctx.clearLoop(3) === true, `clearLoop(3) clears the take`);
  assert(p2.stops === 1 && p2.disposed === 1, `clear stops + disposes the player`);
  assert(vm.runInContext('looperTracks[2].state', ctx) === 'empty', `state → empty`);
  assert(vm.runInContext('looperTracks[2].player', ctx) === null, `player reference dropped`);
  assert(vm.runInContext('looperTracks[2].durSec', ctx) === 0, `durSec reset`);

  vm.runInContext(`
    looperTracks[0].player = __mkPlayer(); looperTracks[0].gain = new Tone.Gain(1); looperTracks[0].state = 'playing';
    looperTracks[3].player = __mkPlayer(); looperTracks[3].gain = new Tone.Gain(0); looperTracks[3].state = 'muted';
  `, ctx);
  ctx.looperOnClearSession();
  assert(vm.runInContext("looperTracks.every(t => t.state === 'empty' && !t.player)", ctx),
    `clearSession empties all four lanes`);

  console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
  process.exit(failures);
})().catch(err => { console.error(err); process.exit(1); });
