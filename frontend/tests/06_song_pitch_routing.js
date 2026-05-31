// Unit test: command-classifier ROUTING for the three voice-driven features
// that were code-complete but live-untested at the 2026-05-29 handoff:
//   1. pitch-by-voice      ("pitch it up")          -> functional (STE + librarySection)
//   2. song-reference       ("use the drums from X") -> functional
//   3. plugins / STE        ("add reverb to snare")  -> functional
//
// Routing is the SILENT killer: setPitchShift / useDrumsFrom / loadSongStem /
// pluginSetParam are only reachable on the FUNCTIONAL path (it ships the song
// catalog + library fns + plugin memory in its prompt). If a phrase misroutes
// to the subjective path it goes to the Flask backend, which knows none of
// those fns -> the command silently does nothing useful mid-demo. Gemini can't
// be exercised here, but classifyCommand/isSongReference are PURE functions, so
// the routing half is fully testable offline.
//
// Loads the real llm.js in a vm (same pattern as 05_*). libraryCatalog lives in
// library.js, which we don't load, so we stub it with the real index.json
// catalog so the catalog-match branch of isSongReference is exercised.

const vm = require('vm');
const fs = require('fs');

const ctx = { console, JSON };
ctx.addLog = () => {};            // resolvePronouns logs through this
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../llm.js`, 'utf-8'), ctx);

// Real catalog from frontend/library/index.json. Title/alias substring match
// (len > 2) is how a bare song name routes when there's no "from"/"use the".
ctx.libraryCatalog = () => [
  { id: 'good_morning', title: 'Good Morning', artist: 'Kanye West',
    aliases: ['good morning', 'graduation'], bpm: 91.0 },
];

let failures = 0;
function route(label, cmd, expected) {
  const actual = ctx.classifyCommand(cmd);
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: "${cmd}" → ${actual}${ok ? '' : ` (expected ${expected})`}`);
  if (!ok) failures++;
}

console.log('--- 1. Pitch by voice → functional ---');
route('pitch it up',                       'pitch it up',                       'functional');
route('pitch it down',                     'pitch it down',                     'functional');
route('pitch the kick up',                 'pitch the kick up',                 'functional');
route('pitch up the snare',                'pitch up the snare',                'functional');
route('pitch the synth down 2 semitones',  'pitch the synth down 2 semitones',  'functional');

console.log('\n--- 2. Song reference by voice → functional ---');
route('use the drums from good morning',   'use the drums from good morning',   'functional');
route('use the synth from good morning',   'use the synth from good morning',   'functional');
route('add the bass from good morning',    'add the bass from good morning',    'functional');
route('load the melody from good morning', 'load the melody from good morning', 'functional');
route('play the drums from graduation',    'play the drums from graduation',    'functional');
route('match the tempo (via tempo kw)',    'match the tempo',                   'functional');
// Bare title, no "from"/"use the" phrasing → routes ONLY via the catalog match,
// so this asserts the catalog branch (and that the library must be loaded).
route('bare title "use good morning"',     'use good morning',                  'functional');

console.log('\n--- 3. Plugins / STE by voice → functional ---');
route('add reverb to the snare',           'add reverb to the snare',           'functional');
route('compress the kick',                 'compress the kick',                 'functional');
route('saturate the snare',                'saturate the snare',                'functional');
route('add a compressor to the master',    'add a compressor to the master',    'functional');
route('set the kick reverb wet to 25',     'set the kick reverb wet to 25',     'functional');
route('more drive on the snare',           'more drive on the snare',           'functional');

console.log('\n--- Negative: pure descriptors → subjective (must NOT misroute) ---');
route('make the snare punchier',           'make the snare punchier',           'subjective');
route('make the kick warmer',              'make the kick warmer',              'subjective');
route('warmer kick',                       'warmer kick',                       'subjective');
route('make the snare spacious',           'make the snare spacious',           'subjective');

console.log('\n--- Remove/unload a loaded loop → functional (removeStem) ---');
route('remove the synth',                  'remove the synth',                  'functional');
route('remove the drums',                  'remove the drums',                  'functional');
route('take off the bass',                 'take off the bass',                 'functional');
route('unload the vocals',                 'unload the vocals',                 'functional');
route('get rid of the synth loop',         'get rid of the synth loop',         'functional');
route('remove everything',                 'remove everything',                 'functional');
// Must NOT steal a pure descriptor that happens to lack a remove verb:
route('make the snare muddy (not remove)', 'make the snare muddy',              'subjective');

console.log('\n--- 808 / bassy kick → functional (make808) ---');
route('make it more like an 808',          'make it more like an 808',          'functional');
route('make the kick an 808',              'make the kick an 808',              'functional');
route('make the kick bassy',               'make the kick bassy',               'functional');
route('bassier kick',                      'bassier kick',                      'functional');
route('normal kick (undo 808)',            'turn the 808 off',                  'functional');

console.log('\n--- Bake sequencer pattern → timeline → functional ---');
route('bake the pattern',                  'bake the pattern',                  'functional');
route('bring the pattern into the playlist','bring the pattern into the playlist','functional');
route('put the pattern on the timeline',   'put the pattern on the timeline',   'functional');

console.log('\n--- Coreference + pitch combo (resolvePronouns → classify) ---');
// "pitch it up" after naming the kick should resolve "it" → "the kick" and
// still route functional — the on-stage coreference + pitch-by-voice beat.
ctx.resolvePronouns('mute the kick');                 // sets lastChannel = 'kick'
const resolved = ctx.resolvePronouns('pitch it up');  // → "pitch the kick up"
const rok = resolved === 'pitch the kick up';
console.log(`${rok ? '✓' : '✗'} resolve "pitch it up" → "${resolved}"${rok ? '' : ' (expected "pitch the kick up")'}`);
if (!rok) failures++;
route('resolved "pitch the kick up"',      resolved,                            'functional');

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
