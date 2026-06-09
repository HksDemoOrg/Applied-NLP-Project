// Unit test: command-classifier ROUTING for the live "wow" FX (filter sweep,
// drop, echo, bitcrush, tape-stop, sidechain pump). These are direct functional
// API calls (drop/filterSweep/setEcho/setLoFi/tapeStop/setPump) and are only
// reachable on the FUNCTIONAL path (STE_SYSTEM_PROMPT). They match no
// FUNCTIONAL_KEYWORD, so without isFxGesture they'd misroute to the subjective
// path and Gemini would never see them. Also guards against regressions:
//   - 'drop' was removed from the remove-verb regex → "drop it" is the FX, not removeStem
//   - bare "lo-fi"/"spacious"/"warmer" must STILL route subjective (cascade)
//   - "add reverb"/"remove the bass" must STILL route functional (unchanged)
// Loads the real llm.js in a vm (same pattern as 05_/06_).

const vm = require('vm');
const fs = require('fs');

const ctx = { console, JSON };
ctx.addLog = () => {};
ctx.libraryCatalog = () => []; // no catalog needed for these phrases
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../llm.js`, 'utf-8'), ctx);

let failures = 0;
function route(label, cmd, expected) {
  const actual = ctx.classifyCommand(cmd);
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: "${cmd}" → ${actual}${ok ? '' : ` (expected ${expected})`}`);
  if (!ok) failures++;
}

console.log('--- The drop → functional ---');
route('do a drop',            'do a drop',                 'functional');
route('drop it',              'drop it',                   'functional');
route('the drop',            "let's hit the drop",         'functional');
route('drop the beat',        'drop the beat',             'functional');
route('drop keeping the snare','do a drop but keep the snare','functional');

console.log('\n--- Filter sweep → functional ---');
route('open it up',           'open it up',                'functional');
route('filter sweep',         'filter sweep the whole mix','functional');
route('filter it down',       'filter it down',            'functional');
route('close the filter',     'close the filter',          'functional');

console.log('\n--- Echo / lo-fi / tape-stop / pump → functional ---');
route('add an echo',          'add an echo on the snare',  'functional');
route('throw an echo',        'throw an echo on the clap', 'functional');
route('bitcrush',             'bitcrush the clap',         'functional');
route('make it 8-bit',        'make it 8-bit',             'functional');
route('crush it',             'crush it',                  'functional');
route('tape stop',            'tape stop',                 'functional');
route('stop the tape',        'stop the tape',             'functional');
route('pump it',              'pump it',                   'functional');
route('sidechain pump',       'sidechain pump on the master','functional');

console.log('\n--- Deconfliction: "drop" no longer means removeStem ---');
// "drop a kick on beat 2" is hit-editing (kick/beat keywords) → functional,
// and must NOT be hijacked as the-drop gesture (still functional, but the point
// is it routes via hit-editing so Gemini emits addHit, not drop()).
route('drop a kick on beat 2','drop a kick on beat 2',      'functional');

console.log('\n--- Negative: must NOT misroute (no regression) ---');
route('make it lo-fi (descriptor)', 'make it lo-fi',        'subjective'); // lo-fi stays a cascade descriptor
route('make the snare spacious',    'make the snare spacious','subjective');
route('make the kick warmer',       'make the kick warmer', 'subjective');
route('turn it down (not filter)',  'turn it down',         'subjective'); // bare "down" ≠ filter sweep
route('add reverb to the snare',    'add reverb to the snare','functional'); // unchanged (test 06)
route('remove the bass',            'remove the bass',      'functional');   // remove verb still works
route('take off the synth',         'take off the synth',   'functional');

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
