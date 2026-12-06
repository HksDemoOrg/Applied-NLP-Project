// Unit tests for stems routing (generate.js) and chop parsing/rendering (chop.js).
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
vm.runInContext(fs.readFileSync(`${root}/chop.js`, 'utf-8'), ctx);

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

console.log('--- chopRender ---');
// 4 slices of 4 samples each, values = slice index + 1
function mkBuf(nc, len, sr) {
  const ch = Array.from({ length: nc }, () => new Float32Array(len));
  return { numberOfChannels: nc, length: len, sampleRate: sr, getChannelData: c => ch[c] };
}
const orig = mkBuf(1, 16, 1000); // sampleRate 1000 → fade = min(1, 3) = 1 sample
for (let i = 0; i < 16; i++) orig.getChannelData(0)[i] = Math.floor(i / 4) + 1 + (i % 4) / 10;
const r = (order) => Array.from(ctx.chopRender(orig, 4, order, mkBuf).getChannelData(0)).map(v => +v.toFixed(2));
const id = [0, 1, 2, 3].map(i => ({ src: i, rev: false, mute: false }));
eq('identity keeps middle samples', r(id).slice(1, 3), [1.1, 1.2]);
const sw = id.map(o => ({ ...o })); [sw[0], sw[3]] = [sw[3], sw[0]];
eq('swap 1↔4 puts slice 4 first',   r(sw).slice(1, 3), [4.1, 4.2]);
const rv = id.map(o => ({ ...o })); rv[1].rev = true;
eq('reverse slice 2',               r(rv).slice(5, 7), [2.2, 2.1]);
const mu = id.map(o => ({ ...o })); mu[2].mute = true;
eq('mute slice 3 is silent',        r(mu).slice(8, 12), [0, 0, 0, 0]);
eq('edges de-clicked',              r(id)[0], 0);

console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
