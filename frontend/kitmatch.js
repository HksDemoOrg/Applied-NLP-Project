// ─────────────────────────────────────────────
// kitmatch.js — "find a snare like this" in YOUR drum kits
//
// 1. INDEX  SAMPLER tab → "📁 MY KITS" → pick your kits folder. Every audio
//           file (≤ 3 MB, so one-shots, not songs) is decoded once, typed by
//           its path (kick / snare / hihat / clap / toms / cymbal / perc) and
//           turned into a sound vector. The vectors (and the files, so a
//           match can be loaded later) are kept in this browser's IndexedDB;
//           nothing is uploaded anywhere.
// 2. QUERY  any sampler pad — a one-shot from "Split drums with AI", a song's
//           snare ("snare like the snare from good morning"), a dropped
//           file — → "≈ FIND SIMILAR", or type "find a snare like this in my
//           kits". Nearest vectors of the same drum type win (cosine). The
//           best match goes on a free pad; the top 5 are buttons in the tab.
//
// The vector is a hand-made timbre fingerprint (49 numbers): the shape of the
// spectrum in the attack (first 150 ms) and in the tail, the loudness
// envelope at 0–500 ms on a log time scale, and the spectral centroid. It is
// loudness-independent. This is the same search pgvector would do (vector +
// Euclidean distance, its <-> operator); the store is a JSON-ish IndexedDB list for now, which is
// plenty for a few thousand samples. A learned embedding (CLAP) is what would
// add hum and text queries — planned, not built.
// Depends on: drumsep.js (dsFFT), sampler.js, Tone.
// ─────────────────────────────────────────────

const KM_SR = 22050, KM_N = 2048, KM_HOP = 256, KM_LEN = 0.5;
const KM_BANDS = 20, KM_FMIN = 30, KM_FMAX = 11000;
const KM_SLOTS = [[0, .01], [.01, .02], [.02, .04], [.04, .08], [.08, .16], [.16, .32], [.32, .5]];
const KM_TYPES = ['kick', 'snare', 'hihat', 'clap', 'toms', 'cymbal', 'perc'];
const KM_AUDIO = /\.(wav|wave|aif|aiff|mp3|ogg|flac|m4a)$/i;
const KM_MAX_BYTES = 3 * 1024 * 1024;
let kmIndex = [];            // [{ path, type, vec: number[], blob }]

// Drum type from a path like "Kits/808/Snares/SD_tight_03.wav".
function kmTypeOf(path) {
  const l = String(path || '').toLowerCase().replace(/\\/g, '/');
  const tests = [
    ['hihat', /hi[-_ ]?hats?|\bhh\b|(^|[^a-z])hh[^a-z]|\bo?hat|hats?\b|open ?hat|closed ?hat/],
    ['cymbal', /crash|ride|cymbal|splash|china/],
    ['clap', /clap|\bclp\b|snap/],
    ['snare', /snare|\bsnr\b|(^|[^a-z])sd[^a-z]|rim/],
    ['kick', /kick|\bkik\b|(^|[^a-z])bd[^a-z]|bass ?drum|\b808\b(?!.*(snare|clap|hat))/],
    ['toms', /\btoms?\b|(^|[^a-z])tom[^a-z]/],
    ['perc', /perc|shaker|conga|bongo|cowbell|tamb|block|clave/],
  ];
  // the file name decides first, then the folders (".../Snares/kick_layer.wav" is a kick)
  const parts = l.split('/');
  for (let i = parts.length - 1; i >= 0; i--)
    for (const [type, re] of tests) if (re.test(parts[i])) return type;
  return 'other';
}

// Pure: mono Float32Array at KM_SR, starting at the hit → vector (49 numbers).
function kmEmbed(y) {
  const N = KM_N, len = Math.round(KM_LEN * KM_SR);
  const x = new Float32Array(len); x.set(y.subarray(0, len));
  // envelope: log RMS per time slot, relative to the loudest slot
  const env = KM_SLOTS.map(([a, b]) => {
    let s = 0; const i0 = Math.floor(a * KM_SR), i1 = Math.max(i0 + 1, Math.floor(b * KM_SR));
    for (let i = i0; i < i1; i++) s += x[i] * x[i];
    return 10 * Math.log10(s / (i1 - i0) + 1e-10);
  });
  const emax = Math.max(...env);
  const envF = env.map(e => Math.max(-60, e - emax) / 20);
  // spectra: band power per frame, averaged over attack (< 150 ms) and tail
  const bandOf = new Int16Array(N / 2).fill(-1);
  for (let k = 1; k < N / 2; k++) {
    const f = k * KM_SR / N;
    if (f < KM_FMIN || f >= KM_FMAX) continue;
    bandOf[k] = Math.floor(KM_BANDS * Math.log(f / KM_FMIN) / Math.log(KM_FMAX / KM_FMIN));
  }
  const head = new Float64Array(KM_BANDS), tail = new Float64Array(KM_BANDS);
  let nh = 0, nt = 0, cH = 0, cT = 0, wH = 0, wT = 0;
  const re = new Float64Array(N), im = new Float64Array(N);
  const pad = new Float32Array(len + N); pad.set(x, N / 2);   // centred frames
  for (let o = 0; o + N <= pad.length; o += KM_HOP) {
    for (let i = 0; i < N; i++) { re[i] = pad[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
    dsFFT(re, im, false);
    const isHead = o / KM_SR < 0.15, acc = isHead ? head : tail;
    let num = 0, den = 0;
    for (let k = 1; k < N / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (bandOf[k] >= 0) acc[bandOf[k]] += p;
      num += p * Math.log2(k * KM_SR / N); den += p;
    }
    if (isHead) { nh++; cH += num; wH += den; } else { nt++; cT += num; wT += den; }
  }
  const shape = (v, n) => {
    const l = Array.from(v, p => 10 * Math.log10(p / Math.max(1, n) + 1e-12));
    const m = l.reduce((a, b) => a + b, 0) / l.length;
    return l.map(d => Math.max(-40, Math.min(40, d - m)) / 20);
  };
  const cent = [wH ? cH / wH : 0, wT ? cT / wT : 0].map(c => (c - 10) / 3);    // log2 Hz around 1 kHz
  // Fixed scales, no per-group normalising: how FAST a kick decays and how
  // bright a snare is must stay in the numbers (unit vectors erase that).
  const w = (v, k) => v.map(a => a * k);
  const vec = [...w(shape(head, nh), 1), ...w(shape(tail, nt), 0.5), ...w(envF, 1.5), ...w(cent, 0.7)];
  return vec.map(a => +a.toFixed(5));
}

// Euclidean distance (pgvector's <-> operator) → similarity in (0, 1].
function kmDistance(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); }
function kmScore(d) { return 1 / (1 + d); }

// Pure: nearest entries. Same type first when the library has that type.
function kmSearch(index, vec, type, k) {
  const pool = type && index.some(e => e.type === type) ? index.filter(e => e.type === type) : index;
  return pool.map(e => { const d = kmDistance(vec, e.vec); return { e, d, score: kmScore(d) }; })
    .sort((a, b) => a.d - b.d).slice(0, k || 5);
}

async function _kmMono(ab) {
  const len = Math.max(1, Math.ceil(ab.duration * KM_SR));
  const ctx = new OfflineAudioContext(1, len, KM_SR);
  const src = ctx.createBufferSource(); src.buffer = ab; src.connect(ctx.destination); src.start();
  const y = (await ctx.startRendering()).getChannelData(0);
  let pk = 0; for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
  let s = 0; while (s < y.length && Math.abs(y[s]) < 0.05 * pk) s++;
  s = Math.max(0, s - Math.floor(0.002 * KM_SR));
  return y.subarray(s);
}
async function kmEmbedBuffer(ab) { return kmEmbed(await _kmMono(ab)); }

// ── storage (IndexedDB: survives reloads, stays in this browser) ──────────
function _kmDb() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('no IndexedDB'));
    const r = indexedDB.open('jarvis-kits', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('samples', { keyPath: 'path' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function _kmSave(entries) {
  try {
    const db = await _kmDb();
    await new Promise((res, rej) => {
      const tx = db.transaction('samples', 'readwrite'), st = tx.objectStore('samples');
      st.clear(); entries.forEach(e => st.put(e));
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  } catch (e) { console.warn('kit index not saved:', e.message); }
}
async function _kmLoad() {
  try {
    const db = await _kmDb();
    const saved = await new Promise((res, rej) => {
      const r = db.transaction('samples').objectStore('samples').getAll();
      r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error);
    });
    if (!kmIndex.length) kmIndex = saved;      // never clobber a fresh index
  } catch (e) { /* no saved index */ }
  _kmRenderCount();
}

// files: File[] (from a folder picker) → kmIndex
async function kmIndexFiles(files) {
  const list = Array.from(files).filter(f => KM_AUDIO.test(f.name) && f.size <= KM_MAX_BYTES);
  if (!list.length) { addLog('JARVIS', 'No audio one-shots (wav/aif/mp3/ogg/flac, ≤ 3 MB) in that folder.', null); return 0; }
  addLog('JARVIS', `[KITS] indexing ${list.length} samples…`, null);
  const out = [], t0 = performance.now();
  let failed = 0;
  for (let i = 0; i < list.length; i++) {
    const f = list[i], path = f.webkitRelativePath || f.name;
    try {
      const ab = await Tone.context.decodeAudioData(await f.arrayBuffer());
      out.push({ path, type: kmTypeOf(path), vec: await kmEmbedBuffer(ab), blob: f });
    } catch (e) { failed++; }
    if ((i + 1) % 100 === 0) addLog('JARVIS', `[KITS] ${i + 1}/${list.length}…`, null);
  }
  kmIndex = out;
  await _kmSave(out);
  _kmRenderCount();
  const byType = KM_TYPES.concat('other').map(t => [t, out.filter(e => e.type === t).length]).filter(x => x[1]);
  addLog('JARVIS', `Indexed ${out.length} kit samples in ${((performance.now() - t0) / 1000).toFixed(1)}s ` +
    `(${byType.map(([t, n]) => `${n} ${t}`).join(', ')}${failed ? `; ${failed} unreadable` : ''}). ` +
    `Select a pad in the SAMPLER tab and press ≈ FIND SIMILAR.`, null);
  return out.length;
}

function kmPickFolder() {
  let inp = document.getElementById('kmFolderInput');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file'; inp.id = 'kmFolderInput'; inp.multiple = true; inp.webkitdirectory = true;
    inp.style.display = 'none';
    inp.addEventListener('change', () => { if (inp.files.length) kmIndexFiles(inp.files); inp.value = ''; });
    document.body.appendChild(inp);
  }
  inp.click();
}

// ── query ────────────────────────────────────────────────────────────────
let kmLastResults = [], kmLastTarget = 0, _kmChaining = false;
async function kmFindSimilar(pad, typeHint) {
  const p = samplerPads[pad];
  if (!p || !p.buffer) { addLog('JARVIS', `Pad ${pad + 1} is empty: load a sound on it first.`, null); return false; }
  if (!kmIndex.length) { addLog('JARVIS', 'No kits indexed yet: SAMPLER tab → 📁 MY KITS → pick your drum kits folder.', null); return false; }
  const q = (typeof samplerCroppedBuffer === 'function' && samplerCroppedBuffer(pad)) || p.buffer;
  const type = typeHint || (kmTypeOf(p.name) !== 'other' ? kmTypeOf(p.name) : null);
  const vec = await kmEmbedBuffer(q);
  kmLastResults = kmSearch(kmIndex, vec, type, 5);
  if (!kmLastResults.length) return false;
  _kmRenderResults(pad);
  const target = kmLastTarget = _kmTargetPad(pad);
  await kmLoadResult(0, target, false);
  const list = kmLastResults.map((r, i) => `${i + 1}. ${r.e.path.split('/').pop()}`).join(', ');
  addLog('JARVIS', `Closest ${type || 'sounds'} in your kits to pad ${pad + 1} "${p.name}": ${list}. ` +
    `Best is on pad ${target + 1} (key ${SAMPLER_KEYS[target].toUpperCase()}); the others are buttons in the SAMPLER tab.`, null);
  if (typeof flagSamplerTab === 'function') flagSamplerTab();
  return true;
}
function _kmTargetPad(query) {
  const free = samplerPads.findIndex((x, i) => i !== query && !x.buffer);
  return free >= 0 ? free : (query + 1) % samplerPads.length;
}
async function kmLoadResult(i, pad, play) {
  const r = kmLastResults[i];
  if (!r) return false;
  const ab = await Tone.context.decodeAudioData(await r.e.blob.arrayBuffer());
  await samplerAssign(pad, ab, `${r.e.path.split('/').pop()} (kit #${i + 1})`);
  if (play && typeof samplerTrigger === 'function') samplerTrigger(pad);
  return true;
}

// ── UI (inside the SAMPLER tab) ──────────────────────────────────────────
function _kmRenderCount() {
  const b = document.getElementById('kmKitsBtn');
  if (b) b.textContent = `📁 MY KITS${kmIndex.length ? ` (${kmIndex.length})` : ''}`;
}
function _kmRenderResults(queryPad) {
  const row = document.getElementById('kmResults');
  if (!row) return;
  row.innerHTML = `<span>≈ pad ${queryPad + 1}:</span>` + kmLastResults.map((r, i) =>
    `<button class="smp-btn km-res" data-res="${i}" title="${r.e.path} · distance ${r.d.toFixed(2)}">${i + 1}. ${r.e.path.split('/').pop().slice(0, 22)}</button>`).join('');
  row.querySelectorAll('.km-res').forEach(b => b.addEventListener('click', () => {
    kmLoadResult(+b.dataset.res, kmLastTarget, true);   // swap the match pad, so the key stays the same
    b.blur();
  }));
}
function _kmInstallUI(tries) {
  const ctl = document.querySelector('#tab-sampler .sampler-ctl');
  const mid = document.querySelector('#tab-sampler .smp-row');
  if (!ctl || !mid) { if ((tries || 0) < 40) setTimeout(() => _kmInstallUI((tries || 0) + 1), 250); return; }
  if (document.getElementById('kmKitsBtn')) return;
  ctl.insertAdjacentHTML('beforeend',
    `<button class="smp-btn" id="kmKitsBtn" title="Index a folder of your own drum one-shots (stays in this browser)">📁 MY KITS</button>`);
  mid.insertAdjacentHTML('beforeend',
    `<button class="smp-btn" id="kmFindBtn" title="Find the closest sound in your indexed kits">≈ FIND SIMILAR</button>`);
  mid.insertAdjacentHTML('afterend', `<div class="smp-row" id="kmResults"></div>`);
  document.getElementById('kmKitsBtn').addEventListener('click', e => { kmPickFolder(); e.currentTarget.blur(); });
  document.getElementById('kmFindBtn').addEventListener('click', e => { kmFindSimilar(samplerSel); e.currentTarget.blur(); });
  _kmRenderCount();
}

// ── typed commands + "snare like <song>" chaining ────────────────────────
function isKitMatchRequest(cmd) {
  const l = String(cmd || '').toLowerCase();
  return /\b(my|our)\s+(drum\s*)?kits?\b/.test(l) && /\b(like|similar|closest|match)\b/.test(l);
}
function handleKitMatchCmd(cmd) {
  const l = String(cmd || '').toLowerCase();
  const m = l.match(/\b(kick|snare|hi-?hats?|hats?|clap|toms?|cymbal)s?\b/);
  const type = m ? (/hat/.test(m[1]) ? 'hihat' : /tom/.test(m[1]) ? 'toms' : m[1].replace(/s$/, '')) : null;
  // "a snare like the one in good morning from my kits": the song's snare is the query
  const songPart = l.replace(/\b(from|in|out of)\s+(my|our)\s+(drum\s*)?kits?\b/g, ' ').replace(/\s+/g, ' ').trim();
  const like = typeof parseSoundalike === 'function' ? parseSoundalike(songPart) : null;
  if (like) {   // the loadSoundalike wrapper below runs the kit search when kits are indexed
    loadSoundalike(like.drum, like.song).then(ok => { if (ok && !kmIndex.length) kmFindSimilar(samplerSel, like.drum); });
    return true;
  }
  const pm = l.match(/\bpad\s*(\d)\b/);
  kmFindSimilar(pm ? Math.min(8, Math.max(1, +pm[1])) - 1 : samplerSel, type);
  return true;
}

// Once kits are indexed, "snare like the snare from <song>" also fetches the
// closest snare from your kits (the song's own snare stays on its pad).
if (typeof loadSoundalike === 'function') {
  const _kmOrigSoundalike = loadSoundalike;
  loadSoundalike = async function (drum, song) {
    const ok = await _kmOrigSoundalike(drum, song);
    if (ok && kmIndex.length && !_kmChaining) { _kmChaining = true; try { await kmFindSimilar(samplerSel, drum); } finally { _kmChaining = false; } }
    return ok;
  };
}

if (typeof document !== 'undefined' && document.addEventListener) {
  _kmInstallUI(0);
  _kmLoad();
}
