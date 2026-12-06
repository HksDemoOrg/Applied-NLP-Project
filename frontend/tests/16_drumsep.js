// Unit tests for drumsep.js: FFT, STFT → iSTFT reconstruction, mask split, command parsing.
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let failures = 0;
function ok(label, cond, extra) {
  console.log(`${cond ? '✓' : '✗'} ${label}${extra !== undefined ? ': ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
}
const ctx = { console, Math, JSON, String, Array, Object, Number, Float32Array, Float64Array, Uint32Array, Uint8Array,
  TRACKS: ['kick', 'snare', 'hihat', 'clap'], libraryFindSong: () => null, window: {}, self: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${root}/kit.js`, 'utf-8'), ctx);
vm.runInContext(fs.readFileSync(`${root}/drumsep.js`, 'utf-8'), ctx);

console.log('--- FFT ---');
const n = 16, re = new Float64Array(n), im = new Float64Array(n);
for (let i = 0; i < n; i++) re[i] = Math.cos(2 * Math.PI * 3 * i / n);
ctx.dsFFT(re, im, false);
ok('cosine at bin 3 → energy only in bins 3 and 13', Math.abs(re[3] - 8) < 1e-9 && Math.abs(re[13] - 8) < 1e-9 &&
  [...re].every((v, i) => i === 3 || i === 13 || Math.abs(v) < 1e-9));
ctx.dsFFT(re, im, true);
ok('inverse FFT / n restores the signal', [...re].every((v, i) => Math.abs(v / n - Math.cos(2 * Math.PI * 3 * i / n)) < 1e-9));

console.log('--- STFT / iSTFT ---');
const sr = 44100, L = Math.floor(1.5 * sr), x = new Float32Array(L);
for (let i = 0; i < L; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 60 * i / sr) + 0.3 * Math.sin(2 * Math.PI * 5000 * i / sr) + (i % 9000 < 40 ? 0.4 : 0);
const S = ctx.dsSTFT(x);
ok('frame count = 1 + floor(L / hop)', S.T === 1 + Math.floor(L / 1024), S.T);
const y = ctx.dsISTFT(S.re, S.im, S.T, L, null);
let err = 0; for (let i = 0; i < L; i++) err = Math.max(err, Math.abs(y[i] - x[i]));
// only the dropped Nyquist bin (the model has 2048 bins) differs
ok('mask = 1 reconstructs the input (max err < 1e-3)', err < 1e-3, +err.toExponential(2));
// low-pass mask: bins below 200 Hz → keeps the 60 Hz tone, drops 5 kHz
const mask = new Float32Array(S.T * 2048);
const cut = Math.round(200 / (sr / 4096));
for (let t = 0; t < S.T; t++) for (let k = 0; k < cut; k++) mask[t * 2048 + k] = 1;
const lo = ctx.dsISTFT(S.re, S.im, S.T, L, mask);
const corr = f => { let c = 0, s = 0; for (let i = 4096; i < L - 4096; i++) { c += lo[i] * Math.sin(2 * Math.PI * f * i / sr); s++; } return 2 * c / s; };
ok('low mask keeps 60 Hz (~0.5) and removes 5 kHz (~0)', Math.abs(corr(60) - 0.5) < 0.05 && Math.abs(corr(5000)) < 0.01, [+corr(60).toFixed(3), +corr(5000).toFixed(4)]);

console.log('--- ghost hits between stems ---');
const H = { kick: [{ t: 0, r: 1 }, { t: 0.5, r: 0.1 }, { t: 1, r: 0.9 }], snare: [{ t: 0.01, r: 0.2 }, { t: 0.5, r: 1 }, { t: 1.0, r: 0.8 }], toms: [], hihat: [{ t: 0, r: 1 }] };
ctx.dsResolveOverlaps(H, 0.03);
ok('ghosts dropped, strong kick+snare together both kept', JSON.stringify([H.kick.map(h => h.t), H.snare.map(h => h.t), H.hihat.length]) === JSON.stringify([[0, 1], [0.5, 1], 1]), [H.kick.map(h => h.t), H.snare.map(h => h.t)]);

console.log('--- commands ---');
ok('"split the drums with ai" → AI separation', ctx.isDrumSepRequest('split the drums with ai'));
ok('"separate the drums into kick snare hats using the model" → AI', ctx.isDrumSepRequest('separate the drums into kick, snare and hats using the model'));
ok('"split the drums into a kit" → quick band split', !ctx.isDrumSepRequest('split the drums into a kit') && ctx.isKitSplitRequest('split the drums into a kit'));
ok('"split it into stems" is not a drum split', !ctx.isDrumSepRequest('split it into stems with ai'));

console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
