// Unit tests: (A) libraryFindSong fuzzy resolution, (B) pitchRates snapshot
// round-trip in _captureState/_applyState, (C) nudge-gesture routing.

const vm   = require('vm');
const fs   = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failures = 0;
function eq(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` — expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}

// ── A: libraryFindSong fuzzy resolution ───────────────────────────────────
console.log('--- A: libraryFindSong fuzzy resolution ---');
{
  const catalog = [
    { id: 'good_morning', title: 'Good Morning', artist: 'Kanye West', aliases: ['good morning', 'graduation'], bpm: 91 },
    { id: 'less_i_know_the_better', title: 'The Less I Know The Better', artist: 'Tame Impala', aliases: [], bpm: 117 },
    { id: 'love_lockdown', title: 'Love Lockdown', artist: 'Kanye West', aliases: ['love lockdown', 'lockdown'], bpm: 117 },
    { id: 'sunshine_of_your_love', title: 'Sunshine of Your Love', artist: 'Cream', aliases: ['sunshine'], bpm: 116 },
  ];
  const ctx = { console, Math, JSON, Array, Object, Number, String, addLog: () => {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(`${root}/library.js`, 'utf-8'), ctx);
  // Assign to the module's own binding (no re-declaration — it's a `let`).
  vm.runInContext('libraryIndex = __catalog;', Object.assign(ctx, { __catalog: { songs: catalog } }));
  const find = q => ctx.libraryFindSong(q) && ctx.libraryFindSong(q).id;

  // Tier 1 — exact
  eq('exact id',                     find('good_morning'),                     'good_morning');
  eq('exact title',                  find('Good Morning'),                     'good_morning');
  eq('exact alias',                  find('graduation'),                       'good_morning');
  eq('id with underscores',          find('less_i_know_the_better'),           'less_i_know_the_better');
  eq('title (spaces for underscores)',find('less i know the better'),          'less_i_know_the_better');

  // Tier 2 — token overlap
  eq('partial title "less I know"',  find('less I know'),                      'less_i_know_the_better');
  eq('full title with "the"',        find('the less i know the better'),       'less_i_know_the_better');
  eq('"love lockdown" alias',        find('love lockdown'),                    'love_lockdown');
  eq('"sunshine of your love"',      find('sunshine of your love'),            'sunshine_of_your_love');

  // Tier 3 — Levenshtein (single char error)
  eq('1-char typo "lockdow"',        find('lockdow'),                          'love_lockdown');
  eq('1-char "sunshin"',             find('sunshin'),                          'sunshine_of_your_love');
  eq('short alias "sunshine"',       find('sunshine'),                         'sunshine_of_your_love');

  // Edge cases
  eq('empty string → null',          ctx.libraryFindSong(''),                  null);
  eq('no match → null',              ctx.libraryFindSong('zzz_no_such_song'),  null);
}

// ── B: pitchRates snapshot round-trip ────────────────────────────────────
console.log('\n--- B: pitchRates in _captureState / _applyState ---');
{
  const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
  const hitLog = { kick: [], snare: [], hihat: [], clap: [] };
  const projectState = {
    channels: { kick: { volume: 80, mute: false }, snare: { volume: 80, mute: false }, hihat: { volume: 80, mute: false }, clap: { volume: 80, mute: false } },
    plugins: null,
  };
  const muted = { kick: false, snare: false, hihat: false, clap: false };
  const toneNodes = {};
  TRACKS.forEach(ch => { toneNodes[ch] = { gain: { gain: { value: 1 } } }; });
  const channelSource = {
    kick:  { player: { playbackRate: 1.122 } }, // +2 semitones
    snare: { player: { playbackRate: 1.0   } },
    hihat: null,
    clap:  null,
  };
  const masterCompressor = { threshold:{value:-8}, ratio:{value:2}, attack:{value:0.005}, release:{value:0.1}, knee:{value:6} };
  const masterLimiter    = { threshold:{value:-1} };
  const noop = () => {};
  const ctx2 = {
    console, Math, JSON, Array, Object, Number, String,
    TRACKS, hitLog, projectState, muted, toneNodes, channelSource,
    masterCompressor, masterLimiter, bpm: 120,
    volumeToGain: v => v / 100, synthsReady: true,
    renderAllMarkers: noop, renderSequencerRow: noop, scheduleAllHits: noop,
    document: { getElementById: () => null },
    isPlaying: false, plugins: undefined,
    Tone: { Transport: { bpm: { value: 120 } } },
    showToast: noop, _updateUndoButtons: noop, pushUndo: noop,
  };
  vm.createContext(ctx2);
  vm.runInContext(fs.readFileSync(`${root}/history.js`, 'utf-8'), ctx2);

  const snap = ctx2._captureState();
  eq('pitchRates.kick captured', Math.abs(snap.pitchRates.kick - 1.122) < 1e-9, true);
  eq('pitchRates.hihat absent',  !snap.pitchRates.hihat,                         true);

  // Mutate, then restore
  channelSource.kick.player.playbackRate = 1.0;
  ctx2._applyState(snap);
  eq('_applyState restores kick rate', Math.abs(channelSource.kick.player.playbackRate - 1.122) < 1e-9, true);

  // Older snapshot (no pitchRates) → no crash, rates untouched
  channelSource.kick.player.playbackRate = 0.9;
  ctx2._applyState({ bpm: 120, hitLog, channels: projectState.channels });
  eq('old snapshot — no crash, rate untouched', channelSource.kick.player.playbackRate, 0.9);
}

// ── C: nudge-gesture routing → functional ─────────────────────────────────
console.log('\n--- C: nudge-gesture routing ---');
{
  const ctx3 = { console, JSON, addLog: () => {}, libraryCatalog: () => [] };
  vm.createContext(ctx3);
  vm.runInContext(fs.readFileSync(`${root}/llm.js`, 'utf-8'), ctx3);
  function route(label, cmd, expected) {
    const actual = ctx3.classifyCommand(cmd);
    const ok = actual === expected;
    console.log(`${ok ? '✓' : '✗'} ${label}: "${cmd}" → ${actual}${ok ? '' : ` (expected ${expected})`}`);
    if (!ok) failures++;
  }
  route('nudge the synth later',       'nudge the synth later',            'functional');
  route('nudge it earlier',            'nudge it earlier',                 'functional');
  route('shift the bass clip back',    'shift the bass clip back',         'functional');
  route('push the loop forward',       'push the loop forward',            'functional');
  route('move kick to beat 2 (hit)',   'move the kick to beat 2',          'functional'); // still functional via hit-editing keywords
  route('punchier snare (subjective)', 'make the snare punchier',          'subjective');
}

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
