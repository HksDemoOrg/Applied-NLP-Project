// Unit tests for kitmatch.js: drum type from paths, sound vectors, search, commands.
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let failures = 0;
function ok(label, cond, extra) {
  console.log(`${cond ? '✓' : '✗'} ${label}${extra !== undefined ? ': ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
}
const ctx = { console, Math, JSON, String, Array, Object, Number, Float32Array, Float64Array, Uint32Array, Int16Array, Uint8Array,
  TRACKS: ['kick', 'snare', 'hihat', 'clap'], libraryFindSong: () => null, window: {}, self: {} };
vm.createContext(ctx);
['kit.js', 'drumsep.js', 'kitmatch.js'].forEach(f => vm.runInContext(fs.readFileSync(`${root}/${f}`, 'utf-8'), ctx));

console.log('--- drum type from path ---');
const cases = {
  'Kits/808/Snares/SD_tight_03.wav': 'snare', 'Kits/808/Kicks/BD 01.wav': 'kick', 'Trap Kit/Hi Hats/closed hat 2.wav': 'hihat',
  'Kit/HH_open.wav': 'hihat', 'Kit/clap_big.wav': 'clap', 'Kit/Rimshot 1.aif': 'snare', 'Kit/Crash 18.wav': 'cymbal',
  'Kit/Snares/kick_layer.wav': 'kick', 'Kit/Tom Lo.wav': 'toms', 'Kit/shaker.wav': 'perc', 'Kit/fx/riser.wav': 'other',
};
Object.entries(cases).forEach(([p, t]) => ok(`${p} → ${t}`, ctx.kmTypeOf(p) === t, ctx.kmTypeOf(p)));

console.log('--- sound vectors ---');
const SR = 22050;
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const kick = (f0, dec) => Float32Array.from({ length: SR }, (_, i) => { const t = i / SR; return Math.sin(2 * Math.PI * (f0 + 100 * Math.exp(-t * 30)) * t) * Math.exp(-t * dec); });
const snare = (tone, noise, dec) => Float32Array.from({ length: SR }, (_, i) => { const t = i / SR; return (noise * rnd() + (1 - noise) * Math.sin(2 * Math.PI * tone * t)) * Math.exp(-t * dec); });
let prev = 0;
const hat = dec => Float32Array.from({ length: SR }, (_, i) => { const w = rnd(), v = w - prev; prev = w; return 0.5 * v * Math.exp(-i / SR * dec); });
const lib = [
  ['kick_deep.wav', kick(45, 6)], ['kick_short.wav', kick(60, 25)], ['kick_high.wav', kick(90, 12)],
  ['snare_bright.wav', snare(330, 0.8, 25)], ['snare_fat.wav', snare(180, 0.4, 12)], ['snare_tight.wav', snare(240, 0.6, 45)],
  ['hat_closed.wav', hat(80)], ['hat_open.wav', hat(8)],
].map(([p, y]) => ({ path: p, type: ctx.kmTypeOf(p), vec: ctx.kmEmbed(y) }));
ok('vector is 49 numbers', lib[0].vec.length === 49 && lib[0].vec.every(Number.isFinite));
// queries: same sounds at another level and slightly detuned
const scale = (y, g) => y.map(v => v * g);
const q = [
  ['snare_fat.wav', scale(snare(190, 0.4, 13), 0.3)], ['snare_tight.wav', snare(250, 0.6, 42)], ['snare_bright.wav', snare(320, 0.8, 27)],
  ['kick_short.wav', scale(kick(62, 24), 2)], ['kick_deep.wav', kick(47, 7)], ['kick_high.wav', kick(85, 13)], ['hat_open.wav', hat(9)], ['hat_closed.wav', hat(70)],
];
q.forEach(([want, y]) => {
  const top = ctx.kmSearch(lib, ctx.kmEmbed(y), null, 3).map(r => [r.e.path, +r.score.toFixed(3)]);
  ok(`query like ${want} (other level / detuned) → ${want} first`, top[0][0] === want, top);
});
const typed = ctx.kmSearch(lib, ctx.kmEmbed(kick(60, 25)), 'snare', 3);
ok('type filter: asking for a snare returns only snares', typed.every(r => r.e.type === 'snare'));
ok('unknown type falls back to the whole library', ctx.kmSearch(lib, lib[0].vec, 'toms', 8).length === 8);

console.log('--- commands ---');
ok('"find a snare like this in my kits"', ctx.isKitMatchRequest('find a snare like this in my kits'));
ok('"closest kick to pad 3 from my drum kits"', ctx.isKitMatchRequest('closest kick to pad 3 from my drum kits'));
ok('"snare like the snare from good morning" alone is not a kit search', !ctx.isKitMatchRequest('give me a snare like the snare from good morning'));

console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
