// ─────────────────────────────────────────────
// kit.js — split a drum loop into a kit of one-shots, and "snare like <song>"
//
// SPLIT  right-click a drums waveform → "Split into kit", or type
//        "split the drums into a kit". In the browser, no network:
//          1. band-pass the loop per drum (same bands as the live beatbox
//             detector and scripts/prepare_song.py: kick 50–160 Hz, snare
//             180–800, clap 900–4000, hihat 7k–18k)
//          2. onsets = peaks of the rise in log band energy (per-band
//             cooldowns), giving the groove per drum
//          3. one-shot per drum = the loudest hit with no other drum within
//             ±30 ms, cut from the ORIGINAL (unfiltered) loop
//        Result: sampler pads 1–4 = kick / snare / hat / clap one-shots, and
//        the transcribed groove in the SAMPLER lane, so muting the source
//        lane lets the kit replay it. This is a heuristic stand-in for real
//        drum separation (LarsNet / DrumSep), planned for V2.
// LIKE   "snare like the snare from good morning" → that song's prepared
//        one-shot from the library (library/songs/<id>/<drum>_sample.mp3)
//        onto a sampler pad, ready to SEND to the SNARE pad.
// ─────────────────────────────────────────────

const KIT_ORDER = ['kick', 'snare', 'hihat', 'clap'];
const KIT_BANDS = { kick: [50, 160], snare: [180, 800], hihat: [7000, 18000], clap: [900, 4000] };
const KIT_COOLDOWN = { kick: 0.13, snare: 0.11, hihat: 0.065, clap: 0.11 };
const KIT_ONESHOT_LEN = { kick: 0.4, snare: 0.3, hihat: 0.12, clap: 0.3 };

async function _bandEnergy(ab, lo, hi, hop) {
  const ctx = new OfflineAudioContext(1, ab.length, ab.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = ab;
  let node = src;
  if (lo > 0) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = lo; node.connect(f); node = f; }
  if (hi < ab.sampleRate / 2) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hi; node.connect(f); node = f; }
  node.connect(ctx.destination);
  src.start();
  const y = (await ctx.startRendering()).getChannelData(0);
  const n = Math.floor(y.length / hop), E = new Float32Array(n);
  for (let f = 0; f < n; f++) { let s = 0; for (let i = f * hop; i < (f + 1) * hop; i++) s += y[i] * y[i]; E[f] = s; }
  return E;
}

// Pure: frame energies → [{ frame, v }]. Exposed for tests.
function kitPickOnsets(E, waitFrames) {
  const n = E.length;
  let maxE = 0; for (let i = 0; i < n; i++) if (E[i] > maxE) maxE = E[i];
  if (maxE <= 0) return [];
  const env = new Float32Array(n);
  for (let i = 1; i < n; i++) env[i] = Math.max(0, Math.log1p(100 * E[i] / maxE) - Math.log1p(100 * E[i - 1] / maxE));
  let mean = 0; for (let i = 0; i < n; i++) mean += env[i]; mean /= n;
  let sd = 0; for (let i = 0; i < n; i++) sd += (env[i] - mean) ** 2; sd = Math.sqrt(sd / n);
  let envMax = 0; for (let i = 0; i < n; i++) if (env[i] > envMax) envMax = env[i];
  const out = [];
  let last = -1e9;
  for (let i = 1; i < n - 1; i++) {
    let isMax = true, avg = 0, cnt = 0;
    for (let k = -3; k <= 3; k++) { const j = i + k; if (j >= 0 && j < n && env[j] > env[i]) { isMax = false; break; } }
    if (!isMax) continue;
    for (let k = -5; k <= 5; k++) { const j = i + k; if (j >= 0 && j < n) { avg += env[j]; cnt++; } }
    if (env[i] < avg / cnt + 1.4 * sd || env[i] < 0.12 * envMax) continue;
    if (i - last < waitFrames) continue;
    // energy gate: the hit itself must reach -13 dB of this band's loudest
    // moment (kills leakage from other drums into the band)
    let e = 0; for (let k = 0; k < 4 && i + k < n; k++) e = Math.max(e, E[i + k]);
    const r = e / maxE;
    if (r < 0.05) continue;
    last = i;
    out.push({ frame: i, v: Math.min(1, Math.max(0.2, Math.sqrt(r))), r: +r.toFixed(4), e });
  }
  return out;
}

// Pure: the bands overlap, so one hit often shows up in two of them (a kick's
// body in the snare band, a snare in the kick band, a snare as a "clap").
// Kick vs snare firing together: a snare is noisy, a kick isn't — if the
// 0.9–4 kHz band also jumps at that moment it's a snare, otherwise a kick
// (falls back to "more absolute energy wins" without that band). Claps that
// sit on snares are dropped (see below). hits: {drum: [{t, v, r, e}]}.
function kitResolveOverlaps(hits, win) {
  const near = (a, b) => Math.abs(a.t - b.t) < win;
  const noise = (hits.clap || []).slice();
  if (noise.length) {
    const K = hits.kick || [], S = hits.snare || [], dropK = new Set(), dropS = new Set();
    K.forEach(k => S.forEach(s => {
      if (!near(k, s)) return;
      if (noise.some(c => near(c, s) && c.r >= 0.3)) dropK.add(k); else dropS.add(s);
    }));
    hits.kick = K.filter(x => !dropK.has(x));
    hits.snare = S.filter(x => !dropS.has(x));
  }
  else {
    const K = hits.kick || [], S = hits.snare || [], dropK = new Set(), dropS = new Set();
    K.forEach(k => S.forEach(s => {
      if (!near(k, s) || k.e == null || s.e == null) return;
      if (k.e < s.e) dropK.add(k); else dropS.add(s);
    }));
    hits.kick = K.filter(x => !dropK.has(x));
    hits.snare = S.filter(x => !dropS.has(x));
  }
  // A "clap" on top of a snare is the snare's noise. Keep only claps away from
  // snares, and drop the row if that's under 40% of them (it was all snare).
  const cl = hits.clap || [], sn = hits.snare || [];
  const own = cl.filter(c => !sn.some(s => near(c, s)));
  hits.clap = own.length >= 0.4 * cl.length ? own : [];
  return hits;
}

// Pure: choose each drum's one-shot time — loudest hit isolated by ±iso s.
function kitChooseOneShots(hits, iso) {
  const chosen = {};
  KIT_ORDER.forEach(d => {
    const mine = (hits[d] || []).slice().sort((a, b) => b.v - a.v);
    if (!mine.length) return;
    const isolated = mine.find(h => KIT_ORDER.every(o => o === d ||
      !(hits[o] || []).some(x => Math.abs(x.t - h.t) < iso)));
    chosen[d] = (isolated || mine[0]).t;
  });
  return chosen;
}

// ab = drum loop AudioBuffer. → { hits: {drum: [{t (s in ab), v}]}, shots: {drum: AudioBuffer} }
async function analyzeDrumLoop(ab) {
  const hop = 256, sr = ab.sampleRate;
  const hits = {};
  await Promise.all(KIT_ORDER.map(async d => {
    const [lo, hi] = KIT_BANDS[d];
    const E = await _bandEnergy(ab, lo, Math.min(hi, sr / 2 - 100), hop);
    hits[d] = kitPickOnsets(E, Math.max(1, Math.round(KIT_COOLDOWN[d] * sr / hop)))
      .map(o => ({ t: o.frame * hop / sr, v: +o.v.toFixed(3), r: o.r }));
  }));
  kitResolveOverlaps(hits, 0.03);
  const at = kitChooseOneShots(hits, 0.03);
  const shots = {};
  Object.entries(at).forEach(([d, t]) => {
    const s0 = Math.max(0, Math.floor((t - 0.005) * sr));
    const s1 = Math.min(ab.length, s0 + Math.floor(KIT_ONESHOT_LEN[d] * sr));
    const out = Tone.context.createBuffer(ab.numberOfChannels, s1 - s0, sr);
    const fadeIn = Math.floor(0.002 * sr), fadeOut = Math.min(Math.floor(0.012 * sr), Math.floor((s1 - s0) / 4));
    for (let c = 0; c < ab.numberOfChannels; c++) {
      const seg = ab.getChannelData(c).slice(s0, s1);
      for (let i = 0; i < fadeIn; i++) seg[i] *= i / fadeIn;
      for (let i = 0; i < fadeOut; i++) seg[seg.length - 1 - i] *= i / fadeOut;
      out.getChannelData(c).set(seg);
    }
    shots[d] = out;
  });
  return { hits, shots };
}

let _kitBusy = false;
async function splitDrumKit(ch) {
  const info = (typeof clipInfo === 'function') ? clipInfo(ch) : null;
  if (!info) { addLog('JARVIS', `No drum loop on ${String(ch).toUpperCase()} to split.`, null); return false; }
  if (_kitBusy) return false;
  _kitBusy = true;
  try {
    // Use the selection on this lane if there is one, else the whole clip.
    let ab = info.ab, offRef = info.startT;
    const s = (typeof _selSamples === 'function') ? _selSamples(ch) : null;
    if (s) { ab = _segment(info.ab, s.s0, s.s1); offRef = info.startT + s.s0 / info.ab.sampleRate * bpm / 120; }
    addLog('JARVIS', `[KIT] analysing ${ch.toUpperCase()} (${ab.duration.toFixed(1)}s) for kick / snare / hat / clap…`, null);
    const { hits, shots } = await analyzeDrumLoop(ab);
    const found = KIT_ORDER.filter(d => shots[d]);
    if (!found.length) { addLog('JARVIS', 'No drum hits found in that audio.', null); return false; }
    if (typeof synthsReady !== 'undefined' && !synthsReady && typeof initSynths === 'function') await initSynths();

    if (typeof pushUndo === 'function') pushUndo();
    const src = channelSource[ch].sampleName || ch;
    const newHits = [];
    KIT_ORDER.forEach((d, pad) => {
      if (!shots[d]) return;
      _assignSync(pad, shots[d], `${d} ← ${src}`);
      hits[d].forEach(h => {
        const t = offRef + h.t * bpm / 120;
        if (t < TIMELINE_S) newHits.push({ t: +t.toFixed(4), pad, v: h.v });
      });
    });
    samplerSetHits(newHits);
    samplerSelect(1, false);
    renderSamplerPads(); renderPadEditor();
    if (typeof flagSamplerTab === 'function') flagSamplerTab();
    const counts = found.map(d => `${d} ${hits[d].length}`).join(', ');
    addLog('JARVIS', `Kit from ${src}: pads 1–4 = ${found.join(' / ')} one-shots; groove in the SAMPLER lane (${counts} hits). ` +
      `Open the SAMPLER tab below to tweak pads. Mute the ${ch.toUpperCase()} lane (M) to hear the kit replay the groove.`, null);
    if (typeof emitCode === 'function') emitCode(`splitDrumKit('${ch}')`);
    return true;
  } catch (e) {
    addLog('JARVIS', `Kit split failed: ${e.message}`, null);
    return false;
  } finally {
    _kitBusy = false;
  }
}

// ── typed commands ────────────────────────────────────────────────────────
const _DRUM_WORD = /\b(kick|snare|hi-?hats?|hats?|clap)s?\b/;
function _drumOf(word) { return /hat/.test(word) ? 'hihat' : word.replace(/s$/, ''); }

function isKitSplitRequest(cmd) {
  const l = String(cmd || '').toLowerCase();
  return /\b(split|separate|break)\b/.test(l) &&
         /\b(kit|one[-\s]?shots?|kick|snare|hi-?hats?|hats|drum\s+parts|individual\s+drums)\b/.test(l) &&
         !/\bstems\b/.test(l);
}
// The lane holding the drums: a clip named like drums, else the generated pad.
function _drumSourceLane() {
  const named = TRACKS.find(t => clipInfo(t) && /drum/i.test(channelSource[t].sampleName || ''));
  if (named) return named;
  if (typeof GEN_PAD !== 'undefined' && clipInfo(GEN_PAD)) return GEN_PAD;
  return TRACKS.find(t => clipInfo(t)) || null;
}

// "snare like the snare from good morning" → { drum, song }
function parseSoundalike(cmd) {
  const l = String(cmd || '').toLowerCase();
  const m = l.match(_DRUM_WORD);
  if (!m || !/\b(like|similar\s+to|sounds?\s+like)\b/.test(l)) return null;
  const tail = l.split(/\b(?:from|in|on|of)\b/).pop().replace(/\b(the|song|track|one|please)\b/g, ' ').trim();
  if (!tail || typeof libraryFindSong !== 'function') return null;
  const song = libraryFindSong(tail);
  return song ? { drum: _drumOf(m[1]), song } : null;
}
async function loadSoundalike(drum, song) {
  const base = `library/${song.path || `songs/${song.id}/`}`;
  try {
    const ab = await _fetchAudioBuffer(`${base}${drum}_sample.mp3`);
    const pad = samplerFreePad();
    await samplerAssign(pad, ab, `${drum} ← ${song.title}`);
    if (typeof flagSamplerTab === 'function') flagSamplerTab();
    addLog('JARVIS', `${drum} from "${song.title}" (${song.artist}) is on sampler pad ${pad + 1} (key ${SAMPLER_KEYS[pad].toUpperCase()}). ` +
      `In the SAMPLER tab, press SEND → ${drum.toUpperCase()} to program it on the ${drum} pad.`, null);
    return true;
  } catch (e) {
    addLog('JARVIS', `No prepared ${drum} one-shot for "${song.title}" (${e.message}).`, null);
    return false;
  }
}

function isKitCommand(cmd) {
  return isKitSplitRequest(cmd) || !!parseSoundalike(cmd) || (typeof isDrumSepRequest === 'function' && isDrumSepRequest(cmd)) ||
    (typeof isKitMatchRequest === 'function' && isKitMatchRequest(cmd));
}
function handleKitCmd(cmd) {
  if (typeof isKitMatchRequest === 'function' && isKitMatchRequest(cmd)) return handleKitMatchCmd(cmd);
  const like = parseSoundalike(cmd);
  if (like) { loadSoundalike(like.drum, like.song); return true; }
  const ch = _drumSourceLane();
  if (!ch) { addLog('JARVIS', 'Generate a beat (or load drums) first, then split it into a kit.', null); return true; }
  if (typeof isDrumSepRequest === 'function' && isDrumSepRequest(cmd)) splitDrumKitML(ch);
  else splitDrumKit(ch);
  return true;
}
