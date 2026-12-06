// ─────────────────────────────────────────────
// drumsep.js — real (neural) drum separation in the browser
//
// Right-click a drums waveform → "Split drums with AI separation", or type
// "split the drums with ai". A trained mask model splits the loop into
// kick / snare / toms, and hats+cymbals are what is left over. Then each
// isolated stem gives a clean one-shot and its groove:
//   sampler pads 1–4 = kick / snare / hat / tom one-shots (cut from the stem)
//   sampler pads 5–8 = the isolated stem loops, to hear the separation
//   SAMPLER lane     = the transcribed groove
// It replaces the band-pass guess in kit.js when the model loads, and falls
// back to it when it doesn't (no network, old browser).
//
// Model: Timbrica drum-part separator, ONNX fp16, ~20 MB per drum
//   https://huggingface.co/Faridzar/timbrica-drum-separator
//   Weights are CC BY-NC-SA 4.0: fine for coursework and demos, NOT for a
//   commercial product without their licence. LarsNet (CC BY-NC 4.0) is the
//   heavier Python alternative.
// I/O (from the model card): input "mag" float32 [1, 2, 2048, 512] = magnitude
// STFT of a stereo drum mix at 44.1 kHz (n_fft 4096, hop 1024, bins
// DC..Nyquist-1, 512 frames ≈ 11.9 s per chunk) → output "mask" in [0, 1],
// same shape, applied to the mixture STFT (mixture phase kept), then iSTFT.
// The card doesn't name the window; Hann with centred frames (torch.stft
// defaults) is assumed.
// Runtime: onnxruntime-web from the CDN (global `ort`, no build step), WebGPU
// when the browser has it, else WebAssembly. Models are looked up in
// frontend/models/drumsep/ first (offline), then on Hugging Face.
// ─────────────────────────────────────────────

const DRUMSEP_ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const DRUMSEP_MODEL_BASES = ['models/drumsep/', 'https://huggingface.co/Faridzar/timbrica-drum-separator/resolve/main/'];
const DRUMSEP_MODELS = { kick: 'drums-kick-fp16.onnx', snare: 'drums-snare-r2-fp16.onnx', toms: 'drums-toms-fp16.onnx' };
const DS_SR = 44100, DS_NFFT = 4096, DS_HOP = 1024, DS_BINS = 2048, DS_CHUNK = 512;
const DS_KIT = ['kick', 'snare', 'hihat', 'toms'];        // pad order 1–4
const DS_COOLDOWN = { kick: 0.13, snare: 0.11, hihat: 0.065, toms: 0.11 };
const DS_ONESHOT_LEN = { kick: 0.4, snare: 0.3, hihat: 0.12, toms: 0.45 };

// ── FFT (radix-2, in place) ──────────────────────────────────────────────
const _dsPlans = {};
function _dsPlan(n) {
  if (_dsPlans[n]) return _dsPlans[n];
  const bits = Math.log2(n), rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  return (_dsPlans[n] = { n, rev, cos, sin });
}
// inverse=true computes the unscaled inverse (caller divides by n).
function dsFFT(re, im, inverse) {
  const { n, rev, cos, sin } = _dsPlan(re.length);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const sgn = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let s = 0; s < n; s += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sgn * sin[k * step];
        const a = s + k, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

let _dsWin = null;
function _dsWindow() {
  if (_dsWin) return _dsWin;
  _dsWin = new Float64Array(DS_NFFT);
  for (let i = 0; i < DS_NFFT; i++) _dsWin[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / DS_NFFT);   // periodic Hann
  return _dsWin;
}

// x → { re, im, T } with re/im[t * DS_BINS + k], k < 2048 (Nyquist dropped).
// Centred frames: reflect-pad n_fft/2 on both sides, T = 1 + floor(L / hop).
function dsSTFT(x) {
  const N = DS_NFFT, P = N / 2, L = x.length, w = _dsWindow();
  const T = 1 + Math.floor(L / DS_HOP);
  const re = new Float32Array(T * DS_BINS), im = new Float32Array(T * DS_BINS);
  const fr = new Float64Array(N), fi = new Float64Array(N);
  const at = i => {                                  // reflect padding
    let j = i - P;
    if (L < 2) return j === 0 ? (x[0] || 0) : 0;
    while (j < 0 || j >= L) j = j < 0 ? -j : 2 * (L - 1) - j;
    return x[j];
  };
  for (let t = 0; t < T; t++) {
    const o = t * DS_HOP;
    for (let i = 0; i < N; i++) { fr[i] = at(o + i) * w[i]; fi[i] = 0; }
    dsFFT(fr, fi, false);
    re.set(fr.subarray(0, DS_BINS), t * DS_BINS);
    im.set(fi.subarray(0, DS_BINS), t * DS_BINS);
  }
  return { re, im, T };
}

// Masked spectrum → signal of length L (window-sum normalised overlap-add).
function dsISTFT(re, im, T, L, mask) {
  const N = DS_NFFT, P = N / 2, w = _dsWindow();
  const y = new Float64Array((T - 1) * DS_HOP + N), ws = new Float64Array(y.length);
  const fr = new Float64Array(N), fi = new Float64Array(N);
  for (let t = 0; t < T; t++) {
    const b = t * DS_BINS;
    fr.fill(0); fi.fill(0);
    for (let k = 0; k < DS_BINS; k++) {
      const m = mask ? mask[b + k] : 1;
      fr[k] = re[b + k] * m; fi[k] = im[b + k] * m;
    }
    fi[0] = 0;
    for (let k = 1; k < DS_BINS; k++) { fr[N - k] = fr[k]; fi[N - k] = -fi[k]; }   // bin N/2 stays 0
    dsFFT(fr, fi, true);
    const o = t * DS_HOP;
    for (let i = 0; i < N; i++) { y[o + i] += fr[i] / N * w[i]; ws[o + i] += w[i] * w[i]; }
  }
  const out = new Float32Array(L);
  for (let i = 0; i < L; i++) { const s = ws[i + P]; out[i] = s > 1e-8 ? y[i + P] / s : 0; }
  return out;
}

// ── runtime + models ─────────────────────────────────────────────────────
let _ortPromise = null;
function _dsLoadOrt() {
  if (window.ort && ort.InferenceSession) return Promise.resolve(window.ort);
  if (_ortPromise) return _ortPromise;
  _ortPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = DRUMSEP_ORT_BASE + 'ort.webgpu.min.js';
    s.onload = () => {
      ort.env.wasm.wasmPaths = DRUMSEP_ORT_BASE;
      // threads need cross-origin isolation, which a plain static server lacks
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
      resolve(window.ort);
    };
    s.onerror = () => { _ortPromise = null; reject(new Error('could not load onnxruntime-web (offline?)')); };
    document.head.appendChild(s);
  });
  return _ortPromise;
}

const _dsSessions = {};
async function _dsSession(stem) {
  if (_dsSessions[stem]) return _dsSessions[stem];
  const o = await _dsLoadOrt();
  let bytes = null, lastErr = null;
  // Cache API copy first, so after one download it works with no network
  const cache = (self.caches && await caches.open('jarvis-drumsep').catch(() => null)) || null;
  for (const base of DRUMSEP_MODEL_BASES) {
    const url = new URL(base + DRUMSEP_MODELS[stem], location.href).href;
    try {
      let r = cache && await cache.match(url);
      if (!r) {
        r = await fetch(url);
        if (r.ok && cache) await cache.put(url, r.clone()).catch(() => {});
      }
      if (r.ok) { bytes = new Uint8Array(await r.arrayBuffer()); break; }
      lastErr = new Error(`HTTP ${r.status}`);
    } catch (e) { lastErr = e; }
  }
  if (!bytes) throw new Error(`model ${DRUMSEP_MODELS[stem]} unavailable (${lastErr && lastErr.message})`);
  const eps = (navigator.gpu ? ['webgpu'] : []).concat(['wasm']);
  let sess = null;
  for (const ep of eps) {
    try { sess = await o.InferenceSession.create(bytes, { executionProviders: [ep], graphOptimizationLevel: 'basic' }); sess._ep = ep; break; }
    catch (e) { lastErr = e; }
  }
  if (!sess) throw lastErr;
  return (_dsSessions[stem] = sess);
}

async function _dsTo44k(ab) {
  if (ab.sampleRate === DS_SR) return ab;
  const len = Math.max(1, Math.round(ab.duration * DS_SR));
  const ctx = new OfflineAudioContext(ab.numberOfChannels, len, DS_SR);
  const src = ctx.createBufferSource(); src.buffer = ab; src.connect(ctx.destination); src.start();
  return ctx.startRendering();
}

// ab (any rate, mono/stereo) → { kick, snare, toms, hihat } AudioBuffers (44.1 kHz).
// hihat = mix − (kick + snare + toms): hats, cymbals and anything else left.
const _dsCache = new WeakMap();
async function separateDrumParts(ab, onProgress) {
  if (_dsCache.has(ab)) return _dsCache.get(ab);
  const say = onProgress || (() => {});
  const a = await _dsTo44k(ab);
  const L = a.length;
  const chans = [a.getChannelData(0), a.getChannelData(a.numberOfChannels > 1 ? 1 : 0)];
  say('spectrogram');
  const specs = chans.map(dsSTFT);
  const T = specs[0].T, nChunks = Math.ceil(T / DS_CHUNK);
  const plane = DS_BINS * DS_CHUNK;
  const out = {};
  for (const stem of Object.keys(DRUMSEP_MODELS)) {
    say(`loading ${stem} model`);
    const sess = await _dsSession(stem);
    const masks = [new Float32Array(T * DS_BINS), new Float32Array(T * DS_BINS)];
    for (let c0 = 0; c0 < nChunks; c0++) {
      say(`${stem} ${c0 + 1}/${nChunks} (${sess._ep})`);
      const input = new Float32Array(2 * plane);
      const t0 = c0 * DS_CHUNK, n = Math.min(DS_CHUNK, T - t0);
      for (let c = 0; c < 2; c++) {
        const { re, im } = specs[c];
        for (let f = 0; f < n; f++) {
          const b = (t0 + f) * DS_BINS;
          for (let k = 0; k < DS_BINS; k++) input[c * plane + k * DS_CHUNK + f] = Math.hypot(re[b + k], im[b + k]);
        }
      }
      const feeds = { [sess.inputNames[0]]: new ort.Tensor('float32', input, [1, 2, DS_BINS, DS_CHUNK]) };
      const res = await sess.run(feeds);
      const m = res[sess.outputNames[0]].data;
      for (let c = 0; c < 2; c++)
        for (let f = 0; f < n; f++) {
          const b = (t0 + f) * DS_BINS;
          for (let k = 0; k < DS_BINS; k++) masks[c][b + k] = Math.min(1, Math.max(0, m[c * plane + k * DS_CHUNK + f]));
        }
    }
    say(`${stem} → audio`);
    const buf = Tone.context.createBuffer(2, L, DS_SR);
    for (let c = 0; c < 2; c++) buf.getChannelData(c).set(dsISTFT(specs[c].re, specs[c].im, T, L, masks[c]));
    out[stem] = buf;
  }
  const rest = Tone.context.createBuffer(2, L, DS_SR);
  for (let c = 0; c < 2; c++) {
    const r = rest.getChannelData(c), x = chans[c];
    const k = out.kick.getChannelData(c), s = out.snare.getChannelData(c), t = out.toms.getChannelData(c);
    for (let i = 0; i < L; i++) r[i] = x[i] - k[i] - s[i] - t[i];
  }
  out.hihat = rest;
  _dsCache.set(ab, out);
  return out;
}

function _dsRms(buf) {
  let s = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i += 4) { s += d[i] * d[i]; n++; } }
  return Math.sqrt(s / Math.max(1, n));
}

function _dsCut(buf, t, len) {
  const sr = buf.sampleRate;
  const s0 = Math.max(0, Math.floor((t - 0.005) * sr));
  const s1 = Math.min(buf.length, s0 + Math.floor(len * sr));
  const out = Tone.context.createBuffer(buf.numberOfChannels, Math.max(1, s1 - s0), sr);
  const fadeIn = Math.floor(0.002 * sr), fadeOut = Math.min(Math.floor(0.012 * sr), Math.floor((s1 - s0) / 4));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const seg = buf.getChannelData(c).slice(s0, s1);
    for (let i = 0; i < fadeIn; i++) seg[i] *= i / fadeIn;
    for (let i = 0; i < fadeOut; i++) seg[seg.length - 1 - i] *= i / fadeOut;
    out.getChannelData(c).set(seg);
  }
  return out;
}

// Separated stems → groove + one-shot per drum. A stem quieter than 4% of the
// mix (e.g. no toms in the beat) is treated as empty.
async function analyzeSeparatedStems(stems, mixRms) {
  const hop = 256, hits = {}, shots = {};
  for (const d of DS_KIT) {
    const buf = stems[d];
    if (!buf || _dsRms(buf) < 0.04 * mixRms) { hits[d] = []; continue; }
    const sr = buf.sampleRate;
    // the leftover "hats" stem also holds anything else: listen above 5 kHz
    const E = await _bandEnergy(buf, d === 'hihat' ? 5000 : 0, sr / 2, hop);
    hits[d] = kitPickOnsets(E, Math.max(1, Math.round(DS_COOLDOWN[d] * sr / hop)))
      .map(o => ({ t: o.frame * hop / sr, v: +o.v.toFixed(3), r: o.r }));
  }
  dsResolveOverlaps(hits, 0.03);
  for (const d of DS_KIT) {
    const best = (hits[d] || []).slice().sort((a, b) => b.v - a.v)[0];
    if (best) shots[d] = _dsCut(stems[d], best.t, DS_ONESHOT_LEN[d]);
  }
  return { hits, shots };
}

// Pure: separation is never perfect, so a loud kick leaves a quieter ghost in
// the snare stem (and the other way round). When kick / snare / toms fire
// within `win` s, the one that is quiet *relative to its own stem* (r < 0.35
// of that stem's loudest moment) is the ghost and is dropped; two strong
// hits (a real kick + snare together) both stay. Hats aren't touched.
function dsResolveOverlaps(hits, win) {
  const drums = ['kick', 'snare', 'toms'], drop = new Set();
  drums.forEach((a, i) => drums.slice(i + 1).forEach(b => {
    (hits[a] || []).forEach(x => (hits[b] || []).forEach(y => {
      if (Math.abs(x.t - y.t) >= win || x.r == null || y.r == null) return;
      if (Math.min(x.r, y.r) >= 0.35) return;
      drop.add(x.r < y.r ? x : y);
    }));
  }));
  drums.forEach(d => { if (hits[d]) hits[d] = hits[d].filter(h => !drop.has(h)); });
  return hits;
}

let _dsBusy = false;
async function splitDrumKitML(ch) {
  const info = (typeof clipInfo === 'function') ? clipInfo(ch) : null;
  if (!info) { addLog('JARVIS', `No drum loop on ${String(ch).toUpperCase()} to split.`, null); return false; }
  if (_dsBusy) return false;
  _dsBusy = true;
  const started = performance.now();
  let lastMsg = 0;
  const progress = m => {
    const now = performance.now();
    if (now - lastMsg > 1500) { lastMsg = now; addLog('JARVIS', `[DRUMSEP] ${m}…`, null); }
  };
  try {
    let ab = info.ab, offRef = info.startT;
    const s = (typeof _selSamples === 'function') ? _selSamples(ch) : null;
    if (s) { ab = _segment(info.ab, s.s0, s.s1); offRef = info.startT + s.s0 / info.ab.sampleRate * bpm / 120; }
    addLog('JARVIS', `[DRUMSEP] separating ${ch.toUpperCase()} (${ab.duration.toFixed(1)}s) into kick / snare / toms / hats with the neural model…`, null);
    const stems = await separateDrumParts(ab, progress);
    const { hits, shots } = await analyzeSeparatedStems(stems, _dsRms(ab));
    const found = DS_KIT.filter(d => shots[d]);
    if (!found.length) { addLog('JARVIS', 'The separator found no drum hits in that audio.', null); return false; }
    if (typeof synthsReady !== 'undefined' && !synthsReady && typeof initSynths === 'function') await initSynths();

    if (typeof pushUndo === 'function') pushUndo();
    const src = channelSource[ch].sampleName || ch;
    const newHits = [];
    DS_KIT.forEach((d, pad) => {
      if (!shots[d]) return;
      _assignSync(pad, shots[d], `${d} ← ${src} (AI)`);
      hits[d].forEach(h => {
        const t = offRef + h.t * bpm / 120;
        if (t < TIMELINE_S) newHits.push({ t: +t.toFixed(4), pad, v: h.v });
      });
    });
    // pads 5–8: the isolated stems themselves, to audition the separation
    DS_KIT.forEach((d, i) => { if (hits[d].length) _assignSync(4 + i, stems[d], `${d} stem (loop)`); });
    samplerSetHits(newHits);
    samplerSelect(1, false);
    renderSamplerPads(); renderPadEditor();
    if (typeof flagSamplerTab === 'function') flagSamplerTab();
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    const counts = found.map(d => `${d} ${hits[d].length}`).join(', ');
    addLog('JARVIS', `AI kit from ${src} in ${secs}s: pads 1–4 = ${found.join(' / ')} one-shots cut from the separated stems, ` +
      `pads 5–8 = the isolated stem loops; groove in the SAMPLER lane (${counts} hits). Mute ${ch.toUpperCase()} (M) to hear the kit replay it.`, null);
    if (typeof emitCode === 'function') emitCode(`splitDrumKitML('${ch}')`);
    return true;
  } catch (e) {
    addLog('JARVIS', `AI separation unavailable (${e.message}). Using the quick band split instead.`, null);
    _dsBusy = false;
    return (typeof splitDrumKit === 'function') ? splitDrumKit(ch) : false;
  } finally {
    _dsBusy = false;
  }
}

function isDrumSepRequest(cmd) {
  const l = String(cmd || '').toLowerCase();
  if (!/\b(ai|ml|neural|model|real)\b/.test(l) || /\bstems\b/.test(l)) return false;
  return (typeof isKitSplitRequest === 'function' && isKitSplitRequest(cmd)) ||
         (/\b(split|separate|break)\b/.test(l) && /\bdrums?\b/.test(l));
}
