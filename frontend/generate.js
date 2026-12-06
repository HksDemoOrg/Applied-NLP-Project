// ─────────────────────────────────────────────
// generate.js — "generate a dark trap beat, 140 bpm" → fal.ai → looping clip
//
// Plain-language request → Flask backend POST /generate (the backend holds
// FAL_KEY and calls fal; the key never reaches the browser) → audio clip →
// trimmed to exactly one transport cycle (8 bars at the requested BPM) →
// loaded onto the GEN_PAD as a waveform clip with one hit at t=0, the same
// mechanism loadSongDrumLoop uses. Because it lives on a normal pad, every
// existing command still works on it ("make the kick punchier", "add reverb
// to it", "drop", "tape stop"), and the other pads can play over it.
//
// If fal is unreachable the backend answers with the closest cached clip
// (source: 'cache'), so a rehearsal on good wifi makes the demo wifi-proof.
// ─────────────────────────────────────────────

const GENERATE_URL = LOGIC_LM_URL.replace(/\/command$/, '/generate');
const GEN_BASE_URL = LOGIC_LM_URL.replace(/\/command$/, '');
const GEN_PAD = 'kick'; // same pad as the song drum loop; label is cosmetic

// Genre → default tempo when the user gives no BPM.
const GENRE_BPM = [
  [/\b(d(rum)?\s*(n|and|&)\s*b(ass)?|dnb|jungle)\b/, 174],
  [/\b(dubstep|riddim)\b/, 140],
  [/\b(trap|drill|phonk)\b/, 140],
  [/\b(techno)\b/, 130],
  [/\b(house|disco|edm)\b/, 124],
  [/\b(afro\s*beats?|amapiano|reggaeton|dancehall)\b/, 105],
  [/\b(boom\s*bap|hip\s*-?\s*hop|rap|funk)\b/, 92],
  [/\b(lo\s*-?\s*fi|chill\s*hop|jazz)\b/, 80],
];

// "generate …", "make me a … beat", "create a house groove", "/gen …"
function isGenerateRequest(cmd) {
  const lower = String(cmd || '').toLowerCase().trim();
  if (/^\/?gen(erate)?\b/.test(lower)) return true;
  // "loop"/"track" are left out on purpose: "make a loop on track 2" is the
  // mic looper (looper.js), not generation. Use "generate … loop" for those.
  return /^(please\s+)?(make|create|compose|produce|cook\s+up|give)\s+(me\s+)?(a|an|some|another|new)\b/.test(lower) &&
         /\b(beat|groove|instrumental|rhythm)s?\b/.test(lower);
}

// Pull a BPM out of the text, else a genre default, else the current tempo.
function parseGenerateBpm(cmd) {
  const lower = String(cmd || '').toLowerCase();
  const m = lower.match(/\b(\d{2,3})\s*-?\s*(bpm|beats per minute)\b/) ||
            lower.match(/\b(?:at|tempo)\s+(\d{2,3})\b/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 60 && n <= 200) return n;
  }
  for (const [re, v] of GENRE_BPM) if (re.test(lower)) return v;
  return (typeof bpm === 'number' && bpm >= 60 && bpm <= 200) ? bpm : 120;
}

// Strip the command verb so fal gets a description, not an instruction.
function generatePromptFromCmd(cmd) {
  return String(cmd || '')
    .replace(/^\s*\/?gen(erate)?\s*:?\s*/i, '')
    .replace(/^\s*(please\s+)?(make|create|compose|produce|cook\s+up|give)\s+(me\s+)?/i, '')
    .replace(/^\s*(a|an|some|another|new)\s+/i, '')
    .trim() || 'hip hop drum loop';
}

// One transport cycle = TIMELINE_S at the reference 120 BPM = 8 bars.
function loopSecondsAt(b) {
  return TIMELINE_S * 120 / b;
}

// Copy the first `seconds` of an AudioBuffer (fade the last 8 ms to avoid a click).
function trimAudioBuffer(buf, seconds) {
  const len = Math.min(buf.length, Math.round(seconds * buf.sampleRate));
  if (len >= buf.length) return buf;
  const out = Tone.context.createBuffer(buf.numberOfChannels, len, buf.sampleRate);
  const fade = Math.min(len, Math.round(0.008 * buf.sampleRate));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c).subarray(0, len);
    const dst = out.getChannelData(c);
    dst.set(src);
    for (let i = 0; i < fade; i++) dst[len - 1 - i] *= i / fade;
  }
  return out;
}

let _generating = false;
let lastGenerated = null; // { url, bpm, prompt } of the clip now on GEN_PAD

// Start a just-loaded clip at the transport's current loop position, so a
// new or edited clip is heard right away instead of at the next loop top.
function syncClipNow(ch) {
  const src = channelSource[ch];
  if (!src || !src.player || typeof isPlaying === 'undefined' || !isPlaying) return;
  if (Tone.Transport.state !== 'started') return;
  // transport position and clip start, both in reference-120 seconds
  const posRef = Tone.Transport.progress * TIMELINE_S;
  const startT = (hitLog[ch] && hitLog[ch].length) ? hitT(hitLog[ch][0]) : 0;
  const off = (posRef - startT) * 120 / bpm;
  const dur = src.buffer && src.buffer.duration;
  if (off < 0) return;
  if (!dur || off >= dur - 0.05) return;
  try { src.player.stop(); src.player.start(Tone.now() + 0.02, off + 0.02); } catch (e) {}
}

async function generateBeat(cmd) {
  if (_generating) { showToast('Still generating…'); return false; }
  _generating = true;
  const targetBpm = parseGenerateBpm(cmd);
  const prompt = generatePromptFromCmd(cmd);
  const seconds = loopSecondsAt(targetBpm);
  addLog('JARVIS', `[GENERATE] → fal.ai: "${prompt}" @ ${targetBpm} BPM (${seconds.toFixed(1)}s loop)…`, null);
  showToast('Generating beat…');

  try {
    if (!synthsReady && typeof initSynths === 'function') await initSynths();

    const r = await fetch(GENERATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, bpm: targetBpm, seconds }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.status !== 'ok') {
      addLog('JARVIS', `Generation failed: ${data.message || data.fal_error || `HTTP ${r.status}`}`, null);
      showToast('Generation failed');
      return false;
    }

    const clipBpm = data.bpm || targetBpm;
    const raw = await _fetchAudioBuffer(GEN_BASE_URL + data.url);
    const buf = trimAudioBuffer(raw, loopSecondsAt(clipBpm));

    if (typeof pushUndo === 'function') pushUndo();
    if (stemsActive) { // a fresh beat replaces the old stems on the other pads
      ['snare', 'hihat'].forEach(ch => {
        if (typeof resetChannelToSynth === 'function') resetChannelToSynth(ch);
        if (hitLog[ch]) hitLog[ch].length = 0;
        if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
      });
    }
    stemsActive = false;
    lastGenerated = { url: data.url, bpm: clipBpm, prompt: data.prompt || prompt };
    loadSampleFromBuffer(GEN_PAD, buf, `AI: ${prompt.slice(0, 28)}`);
    if (channelSource[GEN_PAD]) channelSource[GEN_PAD].isClip = true;
    if (hitLog[GEN_PAD]) hitLog[GEN_PAD].length = 0;
    hitLog[GEN_PAD].push(makeHit(0, 1));
    setBpm(clipBpm);
    if (typeof lastChannel !== 'undefined') lastChannel = GEN_PAD; // "make it punchier" → this clip
    if (typeof clearSongContext === 'function') clearSongContext();
    if (typeof renderAllMarkers === 'function') renderAllMarkers(GEN_PAD);

    if (data.source === 'cache') {
      addLog('JARVIS', `fal unreachable (${data.fal_error || 'offline'}) — playing cached clip "${data.prompt}".`, null);
    } else {
      const cost = data.approx_cost_usd != null ? `, ~$${data.approx_cost_usd}` : '';
      addLog('JARVIS', `Generated in ${data.elapsed}s with ${data.model}${cost}. Loaded on ${GEN_PAD.toUpperCase()} pad.`, null);
    }
    emitCode(`generateBeat(${JSON.stringify(cmd)})`);

    if (typeof isPlaying !== 'undefined' && isPlaying) scheduleAllHits();
    else startPlayback();
    return true;
  } catch (e) {
    addLog('JARVIS', `Generation failed: ${e.message}. Is the backend running (START-BACKEND.bat)?`, null);
    showToast('Generation failed');
    return false;
  } finally {
    _generating = false;
  }
}

// ─────────────────────────────────────────────
// STEMS — "split it into stems": Demucs on fal splits the generated clip into
// drums / bass / other(melody); each lands on its own pad so volume, FX, mute
// and chopping work per instrument. Stems are cached by the backend.
// ─────────────────────────────────────────────
const STEM_PADS = { drums: 'kick', bass: 'snare', other: 'hihat' };
const STEM_LABELS = { drums: 'AI drums', bass: 'AI bass', other: 'AI melody' };
const SEPARATE_URL = LOGIC_LM_URL.replace(/\/command$/, '/separate');
let stemsActive = false;

function isSeparateRequest(cmd) {
  const lower = String(cmd || '').toLowerCase();
  if (/\bfrom\b/.test(lower)) return false; // "the bass from thriller" = song library
  if (/\b(remove|unload|delete|clear|get\s+rid|take\s+off|mute|solo)\b/.test(lower)) return false; // stem library cmds
  if (/\bstems\b/.test(lower)) return true;
  return /\b(split|separate)\s+(it|the\s+(beat|loop|track)|this)\b/.test(lower) ||
         /\bbreak\s+(it|the\s+(beat|loop))\s+(up|apart|down)\b/.test(lower);
}

let _separating = false;
async function separateStems() {
  if (!lastGenerated) {
    addLog('JARVIS', 'Generate a beat first, then say "split it into stems".', null);
    return false;
  }
  if (_separating) { showToast('Still splitting…'); return false; }
  _separating = true;
  addLog('JARVIS', '[STEMS] → fal.ai Demucs: splitting into drums / bass / melody…', null);
  showToast('Splitting stems…');
  try {
    const r = await fetch(SEPARATE_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: lastGenerated.url }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.status !== 'ok') {
      addLog('JARVIS', `Stem split failed: ${data.message || data.fal_error || `HTTP ${r.status}`}`, null);
      showToast('Stem split failed');
      return false;
    }
    const loopLen = loopSecondsAt(lastGenerated.bpm);
    const bufs = await Promise.all(Object.keys(STEM_PADS).map(async k =>
      [k, trimAudioBuffer(await _fetchAudioBuffer(GEN_BASE_URL + data.stems[k]), loopLen)]));
    if (typeof pushUndo === 'function') pushUndo();
    for (const [k, buf] of bufs) {
      const ch = STEM_PADS[k];
      loadSampleFromBuffer(ch, buf, STEM_LABELS[k]);
      channelSource[ch].isClip = true;
      hitLog[ch].length = 0;
      hitLog[ch].push(makeHit(0, 1));
      if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
    }
    stemsActive = true;
    if (typeof isPlaying !== 'undefined' && isPlaying) {
      scheduleAllHits();
      Object.values(STEM_PADS).forEach(syncClipNow);
    } else {
      startPlayback();
    }
    addLog('JARVIS', `Stems ${data.source === 'cache' ? '(cached) ' : ''}loaded: KICK = drums, SNARE = bass, HIHAT = melody. ` +
      'Say "mute the bass", "make the drums punchier", "chop the drums into 16"…', null);
    emitCode('separateStems()');
    return true;
  } catch (e) {
    addLog('JARVIS', `Stem split failed: ${e.message}. Is the backend running?`, null);
    return false;
  } finally {
    _separating = false;
  }
}

// After a split, let people say "drums / bass / melody" instead of pad names.
const STEM_ALIAS_RE = [
  [/\b(the\s+)?(drums?|drum\s+stem|percussion)\b/gi, 'the kick'],
  [/\b(the\s+)?(bass(line)?|808s?|sub)\b/gi, 'the snare'],
  [/\b(the\s+)?(melody|melodies|synths?|keys|chords|lead|instrumental)\b/gi, 'the hihat'],
];
function rewriteStemAliases(cmd) {
  if (!stemsActive) return cmd;
  const lower = String(cmd).toLowerCase();
  if (/\bfrom\b/.test(lower) || isGenerateRequest(cmd) || isSeparateRequest(cmd)) return cmd;
  let out = cmd;
  STEM_ALIAS_RE.forEach(([re, rep]) => { out = out.replace(re, rep); });
  if (out !== cmd) addLog('JARVIS', `(stems: "${cmd}" → "${out}")`, null);
  return out;
}

// Single entry point used by routeCmd (llm.js). Returns true when handled.
function handleGenCmd(cmd) {
  if (isGenerateRequest(cmd)) { generateBeat(cmd); return true; }
  if (typeof isKitCommand === 'function' && isKitCommand(cmd)) { handleKitCmd(cmd); return true; }
  if (isSeparateRequest(cmd)) { separateStems(); return true; }
  if (typeof isChopRequest === 'function' && isChopRequest(cmd)) { handleChopCmd(cmd); return true; }
  return false;
}
