// Unit test: filterSweep + drop + _secondsToNextDownbeat (api.js) — the live
// "wow" FX. Loads the real api.js in a vm with stubs (same pattern as the other
// suites). Tone Signals are faked to RECORD the scheduled automation so we can
// assert what gets ramped/stripped/restored without a real AudioContext.

const vm = require('vm');
const fs = require('fs');

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const TIMELINE_S = 16;
let bpm = 120; // loop cycle = TIMELINE_S*120/bpm = 16s at 120 BPM
const hitLog = { kick: [], snare: [], hihat: [], clap: [] };
const channelSource = {};
function makeHit(t, v) { return { t, v }; }
function hitT(h) { return h.t; }
function hitV(h) { return h.v; }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// A fake Tone.Signal/Param: records every scheduled event so we can assert.
function FakeSignal(initial) {
  return {
    value: initial,
    events: [],
    cancelScheduledValues(t) { this.events.push(['cancel', t]); },
    setValueAtTime(v, t) { this.events.push(['set', v, t]); this.value = v; },
    exponentialRampToValueAtTime(v, t) { this.events.push(['expRamp', v, t]); this.value = v; },
    linearRampToValueAtTime(v, t) { this.events.push(['linRamp', v, t]); this.value = v; },
  };
}

// Per-channel nodes: a lowpass `filter.frequency` and output `gain.gain`.
const GAINS = { kick: 0.8, snare: 0.6, hihat: 0.4, clap: 0 }; // clap = user-muted
const toneNodes = {};
function resetNodes() {
  TRACKS.forEach(ch => {
    toneNodes[ch] = {
      filter: { frequency: FakeSignal(20000) },
      gain: { gain: FakeSignal(GAINS[ch]) },
    };
  });
}
resetNodes();

let NOW = 100;
const Tone = {
  now: () => NOW,
  Transport: { state: 'started', progress: 0.25 }, // 75% of the loop remains
};

const noop = () => {};
const ctx = {
  console, Math, Number, JSON, Array, Object,
  TRACKS, TIMELINE_S, bpm, hitLog, channelSource, toneNodes, Tone,
  makeHit, hitT, hitV, clamp,
  addLog: noop, codeLog: noop, emitCode: noop, showToast: noop, getProjectState: noop, moveHit: noop,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../api.js`, 'utf-8'), ctx);
const { filterSweep, drop, _secondsToNextDownbeat } = ctx;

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
const has = (sig, kind, val, t) => sig.events.some(e =>
  e[0] === kind && (val == null || e[1] === val) && (t == null || Math.abs(e[2] - t) < 1e-9));

// ── _secondsToNextDownbeat ───────────────────────────────────────────────
near('downbeat: 75% of a 16s loop remains', _secondsToNextDownbeat(), 12);
Tone.Transport.state = 'stopped';
eq('downbeat: 0 when transport stopped', _secondsToNextDownbeat(), 0);
Tone.Transport.state = 'started';

// ── filterSweep ──────────────────────────────────────────────────────────
resetNodes();
eq('filterSweep returns true when it touches a channel', filterSweep('snare', 400, 2), true);
eq('sweep anchors at current freq (20000) at now', has(toneNodes.snare.filter.frequency, 'set', 20000, NOW), true);
eq('sweep ramps snare → 400 Hz at now+dur', has(toneNodes.snare.filter.frequency, 'expRamp', 400, NOW + 2), true);
eq('sweep leaves other channels untouched', toneNodes.kick.filter.frequency.events.length, 0);

resetNodes();
filterSweep('kick', 99999, 1);
eq('sweep target clamped to 20000 (max)', has(toneNodes.kick.filter.frequency, 'expRamp', 20000, NOW + 1), true);
resetNodes();
filterSweep('kick', 10, 1);
eq('sweep target clamped to 60 (min)', has(toneNodes.kick.filter.frequency, 'expRamp', 60, NOW + 1), true);

resetNodes();
filterSweep('', 5000, 1); // non-TRACKS channel → all channels
eq('sweep "all" hits kick', has(toneNodes.kick.filter.frequency, 'expRamp', 5000, NOW + 1), true);
eq('sweep "all" hits clap', has(toneNodes.clap.filter.frequency, 'expRamp', 5000, NOW + 1), true);

// ── drop ─────────────────────────────────────────────────────────────────
resetNodes();
NOW = 100;
const dropAt = 112; // now(100) + 12s build (75% of the 16s loop)
eq('drop returns true', drop('snare'), true);

// anchor (snare) keeps playing: re-anchored at its gain, never stripped to 0
eq('anchor re-anchored at its gain', has(toneNodes.snare.gain.gain, 'set', 0.6, NOW), true);
eq('anchor never set to 0', has(toneNodes.snare.gain.gain, 'set', 0, null), false);

// a stripped lane: 0 now, restored to its snapshot at the downbeat
eq('kick stripped to 0 now', has(toneNodes.kick.gain.gain, 'set', 0, NOW), true);
eq('kick restored to 0.8 at the drop', has(toneNodes.kick.gain.gain, 'set', 0.8, dropAt), true);
eq('hihat restored to 0.4 at the drop', has(toneNodes.hihat.gain.gain, 'set', 0.4, dropAt), true);

// a user-muted lane (clap, gain 0) stays silent through the drop
eq('muted clap restored to 0 (stays muted)', has(toneNodes.clap.gain.gain, 'set', 0, dropAt), true);

// filter riser on the anchor: muffled to 600 now, back to its setting at the drop
eq('anchor filter muffled to 600 now', has(toneNodes.snare.filter.frequency, 'set', 600, NOW), true);
eq('anchor filter rises back to 20000 at the drop', has(toneNodes.snare.filter.frequency, 'expRamp', 20000, dropAt), true);

// re-entry guard: a second drop mid-build is ignored (would snapshot stripped 0s)
eq('second drop mid-build is guarded', drop('snare'), false);

// after the build window passes, a fresh drop works again; default anchor = kick
resetNodes();
NOW = 200;
eq('drop with no arg returns true (defaults to kick)', drop(), true);
eq('default anchor kick never stripped', has(toneNodes.kick.gain.gain, 'set', 0, null), false);
eq('snare stripped under default-kick drop', has(toneNodes.snare.gain.gain, 'set', 0, NOW), true);

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
