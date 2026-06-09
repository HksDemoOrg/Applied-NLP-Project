// Unit test: Stage-2 FX graph logic — setEcho / setLoFi / setPump / tapeStop
// (api.js). The real audio can only be judged by ear; what we CAN verify is the
// graph surgery: enable creates + wires a node, and disable disposes it and
// RESTORES the original wiring (so a toggle can never strand the signal path).
// Tone node classes are faked to record connect/disconnect/dispose.

const vm = require('vm');
const fs = require('fs');

const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const TIMELINE_S = 16;
let bpm = 120;
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

const DEST = { name: 'Destination' };
function FakeNode(name) {
  const n = {
    name, conns: [], disposed: false,
    connect(dest) { n.conns.push(dest); return dest; },
    disconnect(dest) { n.conns = (dest === undefined) ? [] : n.conns.filter(c => c !== dest); },
    dispose() { n.disposed = true; },
    toDestination() { n.conns.push(DEST); return n; },
  };
  return n;
}
function FakeGain(v) { const n = FakeNode('gain'); n.gain = { value: v }; return n; }
function FakeFeedbackDelay(opts) { const n = FakeNode('echo'); n.opts = opts; n.feedback = { rampTo() {} }; return n; }
function FakeBitCrusher(bits) { const n = FakeNode('crusher'); n.bits = { value: bits }; return n; }
function FakeLFO(opts) {
  const n = FakeNode('lfo');
  n.frequency = { value: opts.frequency }; n.min = opts.min; n.max = opts.max;
  n.started = false; n.start = () => { n.started = true; return n; }; n.stop = () => { n.started = false; return n; };
  return n;
}

let NOW = 100;
const Tone = {
  now: () => NOW,
  Transport: { state: 'started', progress: 0.25, bpm: { value: 120, rampTo() {}, cancelScheduledValues() {} } },
  FeedbackDelay: FakeFeedbackDelay, BitCrusher: FakeBitCrusher, LFO: FakeLFO, Gain: FakeGain,
};

const toneNodes = {};
TRACKS.forEach(ch => { toneNodes[ch] = { gain: FakeGain(0.8), filter: { frequency: { value: 20000, cancelScheduledValues() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {} } } }; });
const channelSource = { kick: { player: { playbackRate: 1 } } };
const masterBusIn = FakeNode('masterBusIn');
const masterLimiter = FakeNode('masterLimiter');

const noop = () => {};
const ctx = {
  console, Math, Number, JSON, Array, Object,
  TRACKS, TIMELINE_S, bpm, clamp, toneNodes, channelSource, masterBusIn, masterLimiter, Tone,
  addLog: noop, codeLog: noop, emitCode: noop, showToast: noop, getProjectState: noop, makeHit: () => ({}), hitT: () => 0, hitV: () => 1, moveHit: noop,
  // run scheduled cleanup synchronously; don't auto-run intervals (tape-stop loop)
  setTimeout: (fn) => { fn(); return 0; }, setInterval: () => 1, clearInterval: noop,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../api.js`, 'utf-8'), ctx);
const { setEcho, setLoFi, setPump, tapeStop } = ctx;

let failures = 0;
function eq(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` — expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}
const has = (n, dest) => n.conns.includes(dest);

// ── Echo: enable wires a send, disable tears it out ──────────────────────
eq('echo unknown channel → false', setEcho('bogus', true), false);
eq('echo on → true', setEcho('snare', true), true);
const echoNode = toneNodes.snare.echo;
eq('echo node created', !!echoNode, true);
eq('gain feeds the echo send', has(toneNodes.snare.gain, echoNode), true);
eq('echo feeds the master bus', has(echoNode, masterBusIn), true);
eq('echo off → true', setEcho('snare', false), true);
eq('echo ref cleared', toneNodes.snare.echo, null);
eq('echo node disposed on disable', echoNode.disposed, true);
eq('gain no longer feeds the dead echo', has(toneNodes.snare.gain, echoNode), false);

// ── Lo-fi: insert reroutes the dry path, disable restores it ─────────────
toneNodes.clap.gain.connect(masterBusIn); // app wires gain→master at init
eq('lofi on → true', setLoFi('clap', 4), true);
const crush = toneNodes.clap.crusher;
eq('crusher created', !!crush, true);
eq('dry path rerouted off master', has(toneNodes.clap.gain, masterBusIn), false);
eq('gain → crusher', has(toneNodes.clap.gain, crush), true);
eq('crusher → master', has(crush, masterBusIn), true);
eq('lofi off → true', setLoFi('clap', 0), true);
eq('crusher disposed', crush.disposed, true);
eq('crusher ref cleared', toneNodes.clap.crusher, null);
eq('dry path restored to master', has(toneNodes.clap.gain, masterBusIn), true);

// ── Sidechain pump: splice master, disable restores limiter→Destination ──
masterLimiter.toDestination(); // app wires limiter→Destination at init
eq('pump on → true', setPump(true, 0.6), true);
const pg = masterLimiter.conns.find(c => c !== DEST); // the spliced-in pump gain
eq('pump gain spliced in after the limiter', !!pg, true);
eq('limiter no longer straight to Destination', has(masterLimiter, DEST), false);
eq('pump gain → Destination', pg ? has(pg, DEST) : false, true);
eq('pump off → true', setPump(false), true);
eq('pump gain disposed on disable', pg ? pg.disposed : false, true);
eq('limiter restored straight to Destination', has(masterLimiter, DEST), true);

// ── Tape-stop: needs playback + is guarded against overlap ───────────────
Tone.Transport.state = 'stopped';
eq('tape-stop when stopped → false', tapeStop(), false);
Tone.Transport.state = 'started';
eq('tape-stop when playing → true', tapeStop(0.5), true);
eq('tape-stop while already running → guarded false', tapeStop(0.5), false);

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
