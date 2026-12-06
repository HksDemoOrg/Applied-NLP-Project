// Unit tests for stems routing (generate.js) and chop parsing + buffer ops (editor.js).
const vm   = require('vm');
const fs   = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failures = 0;
function eq(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  const ok = a === e;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${a}${ok ? '' : ` — expected ${e}`}`);
  if (!ok) failures++;
}

const ctx = { console, Math, JSON, String, Array, Number, parseInt, RegExp,
  LOGIC_LM_URL: 'http://localhost:5000/command', TIMELINE_S: 16, bpm: 120,
  TRACKS: ['kick', 'snare', 'hihat', 'clap'], addLog: () => {}, logs: [] };
ctx.addLog = (_w, m) => ctx.logs.push(m);
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${root}/generate.js`, 'utf-8'), ctx);
vm.runInContext(fs.readFileSync(`${root}/editor.js`, 'utf-8'), ctx);

console.log('--- stem split routing ---');
['split it into stems', 'separate the stems', 'split the beat', 'give me the stems', 'break it apart', 'stem it out into stems']
  .forEach(c => eq(`split: "${c}"`, ctx.isSeparateRequest(c), true));
['use the bass from thriller', 'make the drums punchier', 'split the difference on the snare reverb', 'remove all the stems']
  .forEach(c => eq(`not split: "${c}"`, ctx.isSeparateRequest(c), false));

console.log('--- stem aliases (only after a split) ---');
eq('inactive → unchanged', ctx.rewriteStemAliases('mute the bass'), 'mute the bass');
vm.runInContext('stemsActive = true', ctx);
eq('bass → snare',          ctx.rewriteStemAliases('mute the bass'), 'mute the snare');
eq('drums → kick',          ctx.rewriteStemAliases('make the drums punchier'), 'make the kick punchier');
eq('melody → hihat',        ctx.rewriteStemAliases('add reverb to the melody'), 'add reverb to the hihat');
eq('chop the drums',        ctx.rewriteStemAliases('chop the drums into 16'), 'chop the kick into 16');
eq('"from" left alone',     ctx.rewriteStemAliases('use the bass from thriller'), 'use the bass from thriller');
vm.runInContext('stemsActive = false', ctx);

console.log('--- chop routing ---');
['chop the kick into 8', 'chop it', 'swap slice 2 and 5', 'reverse slice 3', 'unchop', 'shuffle the slices']
  .forEach(c => eq(`chop: "${c}"`, ctx.isChopRequest(c), true));
['make the drums punchier', 'mute the snare', 'add reverb to the kick']
  .forEach(c => eq(`not chop: "${c}"`, ctx.isChopRequest(c), false));

console.log('--- chop parsing (0-based slots) ---');
const P = c => { const p = ctx.parseChopCmd(c, 'kick'); return p && JSON.parse(JSON.stringify(p)); };
eq('chop the snare into 16',        P('chop the snare into 16'), { op: 'chop', ch: 'snare', n: 16 });
eq('chop it (default 8)',           P('chop it'), { op: 'chop', ch: 'kick', n: 8 });
eq('chop into four (word)',         P('chop the hihat into four'), { op: 'chop', ch: 'hihat', n: 4 });
eq('swap slice 2 and 5',            P('swap slice 2 and 5'), { op: 'swap', ch: 'kick', a: 1, b: 4 });
eq('swap slices 1 with 8',          P('swap slices 1 with 8'), { op: 'swap', ch: 'kick', a: 0, b: 7 });
eq('move slice 3 to 1',             P('move slice 3 to 1'), { op: 'move', ch: 'kick', a: 2, b: 0 });
eq('replace slice 4 with slice 1',  P('replace slice 4 with slice 1'), { op: 'replace', ch: 'kick', a: 3, b: 0 });
eq('repeat slice 2',                P('repeat slice 2'), { op: 'repeat', ch: 'kick', a: 1 });
eq('reverse the third slice? no →', P('reverse slice three'), { op: 'reverse', ch: 'kick', a: 2 });
eq('mute slice 6 on the snare',     P('mute slice 6 on the snare'), { op: 'mute', ch: 'snare', a: 5 });
eq('unmute slice 6',                P('unmute slice 6'), { op: 'unmute', ch: 'kick', a: 5 });
eq('shuffle the chops',             P('shuffle the chops'), { op: 'shuffle', ch: 'kick' });
eq('reset the chops',               P('reset the chops'), { op: 'reset', ch: 'kick' });

console.log('--- buffer ops (editor.js) ---');
function mkBuf(nc, len, sr) {
  const ch = Array.from({ length: nc }, () => new Float32Array(len));
  return { numberOfChannels: nc, length: len, sampleRate: sr, getChannelData: c => ch[c] };
}
vm.runInContext('_mkBuf = __mk', Object.assign(ctx, { __mk: mkBuf }));
// 1000 samples, value = index; declick touches ≤ 64 samples around each seam,
// so compare points well away from seams.
const ab = mkBuf(1, 10000, 1000);
for (let i = 0; i < 10000; i++) ab.getChannelData(0)[i] = i;
const at = (b, i) => b.getChannelData(0)[i];
const rev = ctx.opReverse(ab, 2000, 6000);
eq('reverse: 3000 → 4999', at(rev, 3000), 4999);
eq('reverse: outside untouched', at(rev, 1000), 1000);
eq('reverse: original untouched (immutable)', at(ab, 3000), 3000);
const sil = ctx.opSilence(ab, 2000, 6000);
eq('silence: inside is 0', at(sil, 4000), 0);
eq('silence: outside kept', at(sil, 8000), 8000);
const seg = ctx._segment(ab, 1000, 2000);
eq('segment length', seg.length, 1000);
const pst = ctx.opPaste(ab, seg, 7000);
eq('paste overwrites at 7000', at(pst, 7500), 1500);
eq('paste clipped at end keeps length', ctx.opPaste(ab, seg, 9500).length, 10000);
// move [1000,3000) to start at 6000: rest = [0..999, 3000..9999]; result[6000..7999] = 1000..2999
const mv = ctx.opMove(ab, 1000, 3000, 6000);
eq('move: segment lands at 6000', at(mv, 7000), 2000);
eq('move: gap closed (1500 → 3500)', at(mv, 1500), 3500);
eq('move: after insert continues', at(mv, 9000), 9000);
const sw = ctx.opSwap(ab, 0, 5000, 2500);
eq('swap: 1000 ↔ 6000', [at(sw, 1000), at(sw, 6000)], [6000, 1000]);
const ro = ctx.opReorder(ab, 0, 2500, [3, 2, 1, 0]);
eq('reorder: slice 4 first', at(ro, 1250), 8750);

console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
