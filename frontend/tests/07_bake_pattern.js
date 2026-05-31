// Unit test: bakePatternToTimeline (sequencer.js) — materializes the 16-step
// sequencer pattern onto the main timeline as hitLog entries. Verifies the
// reference-120 timing math (the v0.8.1 BPM bug fix): step = 0.125s, bar = 2s,
// repeated across 8 bars (TIMELINE_S=16). Loads the real sequencer.js in a vm
// with stubs (same pattern as the other suites).

const vm = require('vm');
const fs = require('fs');

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const TIMELINE_S = 16;
const hitLog = { kick: [], snare: [], hihat: [], clap: [] };
const projectState = { channels: {
  kick:  { pattern: [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0] }, // 4-on-the-floor (steps 0,4,8,12)
  snare: { pattern: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0] }, // backbeat (steps 4,12)
  hihat: { pattern: new Array(16).fill(0) },                // empty → should be skipped
  clap:  { pattern: new Array(16).fill(0) },
}};
const channelSource = { kick:{isClip:false}, snare:{isClip:false}, hihat:{isClip:false}, clap:{isClip:false} };
let isPlaying = false;
function makeHit(t, v) { return { t, v }; }
function hitT(h) { return h.t; }
function hitV(h) { return h.v; }
const noop = () => {};

const ctx = {
  console, Math, Array,
  TRACKS, TIMELINE_S, hitLog, projectState, channelSource, isPlaying,
  makeHit, hitT, hitV,
  pushUndo: noop, startBatch: noop, endBatch: noop,
  renderAllMarkers: noop, scheduleAllHits: noop, addLog: noop, emitCode: noop, showToast: noop,
  // sequencer.js also defines these at load; harmless in the vm:
  bpm: 120, muted: { kick:false, snare:false, hihat:false, clap:false }, COLORS: {},
  document: { getElementById: () => null, querySelectorAll: () => [] },
  Tone: { Transport: {}, Sequence: function(){}, getDraw: () => ({ schedule: noop }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../sequencer.js`, 'utf-8'), ctx);

let failures = 0;
function eq(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` — expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}

const ret = ctx.bakePatternToTimeline();
eq('returns true (something baked)', ret, true);

// kick: 4 hits/bar × 8 bars = 32
eq('kick hit count (4/bar × 8 bars)', hitLog.kick.length, 32);
// snare: 2 hits/bar × 8 bars = 16
eq('snare hit count (2/bar × 8 bars)', hitLog.snare.length, 16);
// empty patterns untouched
eq('hihat untouched (empty pattern)', hitLog.hihat.length, 0);
eq('clap untouched (empty pattern)', hitLog.clap.length, 0);

// Timing: bar 0 kick hits at steps 0,4,8,12 → 0, 0.5, 1.0, 1.5 (ref-120)
eq('kick[0].t', hitLog.kick[0].t, 0);
eq('kick[1].t (step 4 = 0.5s)', hitLog.kick[1].t, 0.5);
eq('kick[2].t (step 8 = 1.0s)', hitLog.kick[2].t, 1.0);
eq('kick[3].t (step 12 = 1.5s)', hitLog.kick[3].t, 1.5);
// bar 1 starts at 2.0s (step 0 of bar 1)
eq('kick[4].t (bar 1, step 0 = 2.0s)', hitLog.kick[4].t, 2.0);
// last kick hit: bar 7, step 12 = 7*2.0 + 1.5 = 15.5 (< TIMELINE_S=16)
eq('last kick hit t (bar 7 step 12)', hitLog.kick[hitLog.kick.length - 1].t, 15.5);
eq('all kick hits within timeline', hitLog.kick.every(h => h.t < TIMELINE_S), true);
eq('all kick hits velocity 1', hitLog.kick.every(h => h.v === 1), true);

// Loop-stem guard: a clip channel must NOT be baked over.
hitLog.kick.length = 0; hitLog.snare.length = 0;
channelSource.kick.isClip = true; // pretend a loop is loaded on kick
ctx.bakePatternToTimeline();
eq('kick skipped when isClip (loop loaded)', hitLog.kick.length, 0);
eq('snare still baked alongside', hitLog.snare.length, 16);

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
