// Unit tests for kit.js: onset picking, one-shot choice, command parsing.
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let failures = 0;
function eq(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected), ok = a === e;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${a}${ok ? '' : ` — expected ${e}`}`);
  if (!ok) failures++;
}
const songs = [{ id: 'good_morning', title: 'Good Morning', artist: 'Kanye West', aliases: ['good morning'] }];
const ctx = { console, Math, JSON, String, Array, Object, Number, Float32Array, TRACKS: ['kick', 'snare', 'hihat', 'clap'],
  libraryFindSong: q => songs.find(s => q.includes('good morning') || q === s.id) || null };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${root}/kit.js`, 'utf-8'), ctx);

console.log('--- onset picking ---');
// 400 frames of low noise with energy bursts at 50, 150, 160 (too close: cooldown 20), 300
const E = new Float32Array(400).fill(0.001);
[[50, 1], [150, 0.8], [160, 0.9], [300, 0.5]].forEach(([f, a]) => { for (let k = 0; k < 8; k++) E[f + k] = a * Math.exp(-k / 3); });
const on = ctx.kitPickOnsets(E, 20).map(o => o.frame);
eq('finds bursts, cooldown drops the 2nd of a close pair', on, [50, 150, 300]);
eq('silence → no onsets', ctx.kitPickOnsets(new Float32Array(100), 5), []);

console.log('--- one-shot choice ---');
const hits = { kick: [{ t: 0, v: 1 }, { t: 1, v: 0.9 }], snare: [{ t: 0.5, v: 0.7 }, { t: 1.01, v: 1 }], hihat: [{ t: 0, v: 0.3 }, { t: 0.25, v: 0.4 }], clap: [] };
const ch = ctx.kitChooseOneShots(hits, 0.03);
eq('kick: loudest isolated (t=0 has a hat on it → t=1? no, snare at 1.01) → falls back to loudest', ch.kick, 0);
eq('snare: isolated 0.5 beats louder-but-masked 1.01', ch.snare, 0.5);
eq('hihat: isolated 0.25', ch.hihat, 0.25);
eq('clap: none', ch.clap, undefined);

console.log('--- overlap resolution ---');
{
  // kick at 0 and 3 (its body leaks into the snare band at 3.01, no noise);
  // snares at 1 and 2 (noise band fires; the one at 1 also leaks into the kick band)
  const h = { kick: [{ t: 0, r: 1, e: 5 }, { t: 1, r: 0.2, e: 9 }, { t: 3, r: 0.9, e: 4 }], snare: [{ t: 1.01, r: 0.9, e: 1 }, { t: 2, r: 0.8, e: 1 }, { t: 3.01, r: 0.9, e: 1.5 }], hihat: [{ t: 0, r: 0.5 }],
              clap: [{ t: 1.0, r: 1 }, { t: 2.01, r: 0.9 }] };
  ctx.kitResolveOverlaps(h, 0.03);
  eq('snare leaking into the kick band dropped (noise band fired)', h.kick.map(x => x.t), [0, 3]);
  eq('kick body in the snare band dropped (no noise)', h.snare.map(x => x.t), [1.01, 2]);
  eq('kick + hat together are both kept', h.hihat.length, 1);
  eq('claps that are all snares are dropped', h.clap, []);
  const h2 = { kick: [], snare: [{ t: 1, r: 1 }], clap: [{ t: 3, r: 1 }, { t: 5, r: 1 }], hihat: [] };
  ctx.kitResolveOverlaps(h2, 0.03);
  eq('real claps (not on snares) are kept', h2.clap.length, 2);
}

console.log('--- commands ---');
['split the drums into a kit', 'split the kick into kick, snare and hihat', 'separate the drums into one shots', 'break the beat into individual drums']
  .forEach(c => eq(`kit split: "${c}"`, ctx.isKitSplitRequest(c), true));
['split it into stems', 'reverse slice 3 on the snare', 'swap slice 2 and 5', 'make the snare punchier']
  .forEach(c => eq(`not kit split: "${c}"`, ctx.isKitSplitRequest(c), false));
eq('snare like good morning', JSON.parse(JSON.stringify(ctx.parseSoundalike('give me a snare like the snare from good morning'))),
  { drum: 'snare', song: songs[0] });
eq('hats like … → hihat', (ctx.parseSoundalike('hi-hats that sound like the ones in good morning') || {}).drum, 'hihat');
eq('no "like" → not handled (existing "use the snare from X" path)', ctx.parseSoundalike('use the snare from good morning'), null);
eq('unknown song → null', ctx.parseSoundalike('a snare like the one from some unknown song'), null);
console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
