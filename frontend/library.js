// ─────────────────────────────────────────────
// library.js — song-library client.
//
// Loads library/index.json at startup. Resolves song references (by id,
// title, or alias) to records that point at per-song folders containing
// pre-prepped MP3 stems and a pattern.json (hitLog in reference-120 time).
//
// Public surface
//   loadLibraryIndex()                       — called once from main.js init
//   libraryCatalog()                         — array of {id, title, artist, aliases, bpm}
//   libraryFindSong(idOrAlias)               — returns the song record or null
//   loadSongDrumPattern(songId, options?)    — replaces hitLog + loads per-pad samples
//   loadSongStem(songId, stemType, channel?) — loads one stem as a synced loop onto a pad (channel auto-picks)
//   matchTempo()                             — setBpm to the last-referenced song's BPM
//
// Architecture
//   - library/ is a sibling of index.html, served as static files. No backend.
//   - index.json carries aliases + bpm + path; it's small enough to fit
//     entirely in the LLM prompt context.
//   - Heavy assets (stems, pattern.json) live under library/songs/<id>/ and
//     are fetched only when referenced.
//   - currentSong holds the most-recently-referenced record so follow-up
//     voice commands like "match the tempo" and "pitch it up" have a
//     referent for "it" / "that song".
//   - loadSongDrumPattern reuses loadSampleFromBuffer (samples.js) and
//     setBpm/pushUndo (transport.js/history.js) — no new audio plumbing.
// ─────────────────────────────────────────────

let libraryIndex = null;
let currentSong = null;

async function loadLibraryIndex() {
  try {
    const r = await fetch('library/index.json');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    libraryIndex = await r.json();
    const n = (libraryIndex.songs || []).length;
    addLog('JARVIS', `Library loaded: ${n} song${n === 1 ? '' : 's'} ready.`, null);
    return libraryIndex;
  } catch (e) {
    libraryIndex = { version: 'jarvis-library-v1', songs: [] };
    addLog('JARVIS', `No song library found (${e.message}). Run scripts/prepare_song.py first.`, null);
    return libraryIndex;
  }
}

function libraryCatalog() {
  if (!libraryIndex) return [];
  return (libraryIndex.songs || []).map(s => ({
    id: s.id,
    title: s.title,
    artist: s.artist,
    aliases: s.aliases || [],
    bpm: s.bpm,
  }));
}

// Local lookup with three-tier fuzzy fallback so a speech-recognition mishearing
// or a slight phrasing variant ("good morning" vs "good_morning", "the less I
// know" vs "less_i_know_the_better") doesn't dead-end the voice flow.
//
// Tier 1 — exact match on id / title / alias (unchanged, fast path).
// Tier 2 — token overlap: split q into words, score each song by how many of
//   the query's tokens appear in the song's searchable strings. A score ≥0.5
//   (≥ half the query tokens matched) wins. Handles "less I know the better"
//   matching "The Less I Know The Better" even when the article is dropped.
// Tier 3 — Levenshtein: on the id and each alias directly (not split), for
//   short queries where a single transposition or deletion is the mismatch.
//   Only fires when q.length ≤ 30 to avoid false positives on long phrases.
function _levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n; if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i-1] === b[j-1] ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
  return dp[m][n];
}

function libraryFindSong(idOrAlias) {
  if (!libraryIndex || !libraryIndex.songs) return null;
  const q = String(idOrAlias || '').toLowerCase().trim().replace(/_/g, ' ');
  if (!q) return null;
  const songs = libraryIndex.songs;

  // Tier 1 — exact (normalise underscores → spaces for both sides)
  const exact = songs.find(s => {
    const norm = v => String(v || '').toLowerCase().trim().replace(/_/g, ' ');
    return norm(s.id) === q || norm(s.title) === q ||
      (s.aliases || []).some(a => norm(a) === q);
  });
  if (exact) return exact;

  // Tier 2 — token overlap (≥ 50% of query tokens found in any name string)
  const qTokens = q.split(/\s+/).filter(t => t.length > 1);
  if (qTokens.length >= 2) {
    let best = null, bestScore = 0;
    songs.forEach(s => {
      const haystack = [s.id, s.title, ...(s.aliases || [])]
        .map(v => String(v || '').toLowerCase().replace(/_/g, ' ')).join(' ');
      const matched = qTokens.filter(t => haystack.includes(t)).length;
      const score = matched / qTokens.length;
      if (score > bestScore) { bestScore = score; best = s; }
    });
    if (bestScore >= 0.5) return best;
  }

  // Tier 3 — Levenshtein on id / aliases for short queries
  if (q.length <= 30) {
    let best = null, bestDist = Infinity;
    const maxDist = Math.max(1, Math.floor(q.length / 5)); // ~1 error per 5 chars
    songs.forEach(s => {
      const candidates = [s.id, s.title, ...(s.aliases || [])]
        .map(v => String(v || '').toLowerCase().replace(/_/g, ' '));
      candidates.forEach(c => {
        const d = _levenshtein(q, c);
        if (d < bestDist) { bestDist = d; best = s; }
      });
    });
    if (bestDist <= maxDist) return best;
  }

  return null;
}

async function _fetchAudioBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fetch ${url}: HTTP ${r.status}`);
  const arr = await r.arrayBuffer();
  return await Tone.context.decodeAudioData(arr);
}

// Load the full drum pattern from a song into hitLog + (by default) load
// per-pad sample slices so the kit sounds like that song's kit.
//
// options.merge:      true → add to hitLog, false (default) → replace
// options.channels:   ['kick','snare',...] → only these (default: all 4)
// options.loadSamples: false → keep current samples; default true loads them
// options.matchBpm:    false → keep current BPM; default true sets to song's BPM
async function loadSongDrumPattern(songId, options = {}) {
  const song = libraryFindSong(songId);
  if (!song) {
    addLog('JARVIS', `No song in library: "${songId}"`, null);
    return false;
  }

  // One snapshot per "use the drums from X" — undoable as a whole.
  if (typeof pushUndo === 'function') pushUndo();

  const base = `library/${song.path || `songs/${song.id}/`}`;
  try {
    const pr = await fetch(base + 'pattern.json');
    if (!pr.ok) throw new Error(`pattern.json: HTTP ${pr.status}`);
    const pattern = await pr.json();

    const merge = !!options.merge;
    const wanted = Array.isArray(options.channels) ? options.channels : TRACKS;
    const matchBpm = options.matchBpm !== false;
    const loadSamples = options.loadSamples !== false;

    if (!merge) wanted.forEach(t => { if (hitLog[t]) hitLog[t].length = 0; });
    wanted.forEach(t => {
      if (!hitLog[t]) return;
      (pattern.hitLog[t] || []).forEach(h => hitLog[t].push(makeHit(h.t, h.v)));
      hitLog[t].sort((a, b) => hitT(a) - hitT(b));
    });

    if (matchBpm && typeof pattern.bpm === 'number') {
      setBpm(Math.round(pattern.bpm));
    }

    if (loadSamples) {
      // Fire all sample fetches in parallel; tolerate per-channel misses
      // (not every song has all four). loadSampleFromBuffer handles the
      // Tone.Player wiring + UI badge update.
      await Promise.all(wanted.map(async ch => {
        try {
          const buf = await _fetchAudioBuffer(`${base}${ch}_sample.mp3`);
          loadSampleFromBuffer(ch, buf, `${song.title} — ${ch}`);
        } catch (e) {
          // Missing sample for this channel — leave it as synth/previous sample
        }
      }));
    }

    wanted.forEach(t => { if (typeof renderAllMarkers === 'function') renderAllMarkers(t); });
    if (typeof isPlaying !== 'undefined' && isPlaying &&
        typeof scheduleAllHits === 'function') {
      scheduleAllHits();
    }

    currentSong = song;
    const hitCount = wanted.reduce((a, t) => a + ((hitLog[t] || []).length), 0);
    addLog('JARVIS',
      `Loaded ${hitCount} hits from "${song.title}" — ${song.artist} (${Math.round(song.bpm)} BPM).`,
      null);
    emitCode(`loadSongDrumPattern('${song.id}'${options.channels ? `, {channels: ${JSON.stringify(options.channels)}}` : ''})`);
    showToast(`← ${song.title}`);
    return true;
  } catch (e) {
    addLog('JARVIS', `Could not load "${song.title}": ${e.message}`, null);
    return false;
  }
}

// What the user/LLM might call a stem -> the actual Demucs stem file.
// "synth"/"melody"/"keys"/"lead" all live in the 'other' stem.
const STEM_ALIASES = {
  synth: 'other', synths: 'other', keys: 'other', key: 'other',
  melody: 'other', lead: 'other', instrumental: 'other', instrument: 'other',
  other: 'other', bass: 'bass', drum: 'drums', drums: 'drums',
  vocal: 'vocals', vocals: 'vocals', voice: 'vocals', acapella: 'vocals',
  full: 'full', whole: 'full', song: 'full', fullsong: 'full',
};

// Pick a pad for a stem loop that won't stomp an already-loaded clip, and
// never the drum-loop pad (kick) — so "the synth from X" layers OVER the drums.
function _pickStemPad() {
  for (const ch of ['snare', 'clap', 'hihat']) {
    if (channelSource[ch] && !channelSource[ch].isClip) return ch;
  }
  return 'snare'; // all non-kick pads already hold clips — reuse the first
}

// Load ONE stem (synth='other'/bass/vocals/drums) as a synced LOOP onto a pad,
// mirroring loadSongDrumLoop: isClip + a single hit at t=0 + BPM match. The
// 8-bar stem fills exactly one transport cycle, so the t=0 trigger retriggers
// it each loop. This is the compose-from-parts path: "use the synth from X".
//   channel optional — omitted, a free non-kick pad is auto-picked so the
//     layer sits on top of the drum loop rather than overwriting it.
//   Stays in sync only while playback BPM == the stem's native BPM (no
//     time-stretch), so only layer songs that share a BPM.
async function loadSongStem(songId, stemType, channel) {
  const song = libraryFindSong(songId);
  if (!song) { addLog('JARVIS', `No song in library: "${songId}"`, null); return false; }

  const stem = STEM_ALIASES[String(stemType || '').toLowerCase().trim()] || stemType;
  const VALID_STEMS = ['drums', 'bass', 'other', 'vocals', 'full'];
  if (!VALID_STEMS.includes(stem)) {
    addLog('JARVIS', `Unknown stem: ${stemType}. Try: synth, bass, vocals, drums.`, null);
    return false;
  }

  // Honour an explicit valid channel; otherwise auto-pick a free non-kick pad.
  const ch = TRACKS.includes(channel) ? channel : _pickStemPad();

  if (typeof pushUndo === 'function') pushUndo();

  const base = `library/${song.path || `songs/${song.id}/`}`;
  try {
    const buf = await _fetchAudioBuffer(`${base}${stem}.mp3`);
    loadSampleFromBuffer(ch, buf, `${song.title} — ${stem}`);
    if (channelSource[ch]) channelSource[ch].isClip = true; // render as waveform clip

    // One trigger at the top of the loop; the 8-bar stem fills one cycle.
    if (hitLog[ch]) hitLog[ch].length = 0;
    hitLog[ch].push(makeHit(0, 1));

    // Same-BPM constraint (no time-stretch): a no-op when a 91 BPM loop is
    // already loaded; a different-BPM song would drift the others.
    if (typeof song.bpm === 'number') setBpm(Math.round(song.bpm));

    if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
    if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') {
      scheduleAllHits();
    }

    currentSong = song;
    addLog('JARVIS',
      `${ch.toUpperCase()} ← ${stem} loop from "${song.title}" — ${song.artist} (${Math.round(song.bpm)} BPM). Press ▶ to hear it.`,
      null);
    emitCode(`loadSongStem('${song.id}', '${stem}', '${ch}')`);
    showToast(`${ch} ← ${song.title} ${stem}`);
    return true;
  } catch (e) {
    addLog('JARVIS', `Stem load failed: ${e.message}`, null);
    return false;
  }
}

// Pad that the full drum loop is loaded onto. It's the whole kit, so the
// pad label ("kick") is cosmetic — the badge shows the song name.
const DRUM_LOOP_PAD = 'kick';

// DEMO PATH for "use the drums from X": load the song's full drum stem as a
// single looping clip, NOT the transcribed per-pad pattern (loadSongDrumPattern).
// No per-pad samples, no transcription — just the real drum recording, looped.
//
// Mechanism (reuses existing transport machinery, zero new audio plumbing):
//   - load drums.mp3 as a normal sample on DRUM_LOOP_PAD
//   - place ONE hit at t=0 on that pad
//   - set project BPM to the song's BPM
// The transport always loops every 8 bars (TIMELINE_S), and an 8-bar stem at
// its native BPM fills exactly one cycle, so the single t=0 trigger retriggers
// the stem each loop via triggerChannel's choke-restart — seamless. The loop
// only stays in sync while playback BPM == the stem's native BPM (we don't
// time-stretch), so layering loops from songs at different tempos will drift.
async function loadSongDrumLoop(songId) {
  const song = libraryFindSong(songId);
  if (!song) { addLog('JARVIS', `No song in library: "${songId}"`, null); return false; }

  if (typeof pushUndo === 'function') pushUndo();

  const base = `library/${song.path || `songs/${song.id}/`}`;
  try {
    const buf = await _fetchAudioBuffer(`${base}drums.mp3`);
    loadSampleFromBuffer(DRUM_LOOP_PAD, buf, `${song.title} — drums`);
    if (channelSource[DRUM_LOOP_PAD]) channelSource[DRUM_LOOP_PAD].isClip = true; // render as waveform clip

    // One trigger at the top of the loop; the 8-bar stem fills one cycle.
    if (hitLog[DRUM_LOOP_PAD]) hitLog[DRUM_LOOP_PAD].length = 0;
    hitLog[DRUM_LOOP_PAD].push(makeHit(0, 1));

    if (typeof song.bpm === 'number') setBpm(Math.round(song.bpm));

    if (typeof renderAllMarkers === 'function') renderAllMarkers(DRUM_LOOP_PAD);
    if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') {
      scheduleAllHits();
    }

    currentSong = song;
    addLog('JARVIS',
      `Drum loop from "${song.title}" — ${song.artist} (${Math.round(song.bpm)} BPM). Press ▶ to hear it.`,
      null);
    emitCode(`loadSongDrumLoop('${song.id}')`);
    showToast(`← ${song.title} drums`);
    return true;
  } catch (e) {
    addLog('JARVIS', `Could not load drums from "${song.title}": ${e.message}`, null);
    return false;
  }
}

// Convenience helper for the LLM prompt. "use the drums from X" → the loop path.
async function useDrumsFrom(idOrAlias) {
  return loadSongDrumLoop(idOrAlias);
}

// "Match the tempo" / "put it in the tempo of the song" → BPM of currentSong.
function matchTempo() {
  if (!currentSong || typeof currentSong.bpm !== 'number') {
    addLog('JARVIS', 'No song referenced yet — say "use the drums from <song>" first.', null);
    return;
  }
  const targetBpm = Math.round(currentSong.bpm);
  setBpm(targetBpm);
  addLog('JARVIS', `Tempo → ${targetBpm} BPM (matching "${currentSong.title}").`, null);
  emitCode(`matchTempo() // → ${targetBpm} BPM`);
}

// Optional: clear "currentSong" so "match the tempo" stops referring to a
// stale anchor. Not wired to any UI yet.
function clearSongContext() { currentSong = null; }

// Unload a loaded loop/sample and revert that pad to its synth — the inverse of
// useDrumsFrom / loadSongStem (and drag-drop). Reuses resetChannelToSynth
// (samples.js), which is also what right-clicking a pad does.
//   target: a stem type/alias ('drums'/'synth'/'bass'/'vocals'/'melody'/…),
//           a channel ('kick'/'snare'/'hihat'/'clap'), or 'all'/'everything'.
// Returns true if anything was removed.
function _unloadChannel(ch) {
  const src = channelSource[ch];
  if (!src || src.mode !== 'sample') return false;
  // A loop-stem rides a single t=0 trigger in hitLog; clear it so the pad goes
  // fully silent. A drag-dropped drum-voice (isClip=false) may carry a real
  // hand-made pattern — leave that hitLog alone, just revert the source.
  if (src.isClip && hitLog[ch]) hitLog[ch].length = 0;
  resetChannelToSynth(ch); // stops/disposes the player, re-renders markers
  return true;
}

function removeStem(target) {
  const t = String(target || '').toLowerCase().trim();

  if (!t || t === 'all' || t === 'everything') {
    let n = 0;
    for (const ch of TRACKS) if (_unloadChannel(ch)) n++;
    addLog('JARVIS', n ? `Removed ${n} loaded loop${n === 1 ? '' : 's'}.` : 'Nothing loaded to remove.', null);
    emitCode(`removeStem('all')`);
    return n > 0;
  }

  // Explicit channel (incl. hi-hat aliases).
  let ch = TRACKS.includes(t) ? t : (/^hi[-\s]?hats?$/.test(t) || t === 'hat' || t === 'hats' ? 'hihat' : null);
  if (ch) {
    const ok = _unloadChannel(ch);
    addLog('JARVIS', ok ? `Removed the ${ch} loop.` : `Nothing loaded on ${ch}.`, null);
    if (ok) emitCode(`removeStem('${ch}')`);
    return ok;
  }

  // Stem type / alias → canonical stem → find the pad whose clip is that stem.
  const canonical = STEM_ALIASES[t] || t; // synth→other, drum→drums, etc.
  if (['drums', 'bass', 'other', 'vocals', 'full'].includes(canonical)) {
    const suffix = `— ${canonical}`;
    for (const c of TRACKS) {
      const src = channelSource[c];
      if (src && src.mode === 'sample' && typeof src.sampleName === 'string' &&
          src.sampleName.toLowerCase().endsWith(suffix)) {
        _unloadChannel(c);
        addLog('JARVIS', `Removed the ${target} loop (was on ${c}).`, null);
        emitCode(`removeStem('${canonical}')`);
        return true;
      }
    }
    addLog('JARVIS', `No ${target} loop is currently loaded.`, null);
    return false;
  }

  addLog('JARVIS', `Don't know what "${target}" is — try "remove the synth", "remove the drums", a channel name, or "remove all".`, null);
  return false;
}

// Called from main.js init — kept as a separate function so init order is
// explicit in main.js rather than relying on a top-level fetch racing the
// rest of init.
function initLibrary() {
  loadLibraryIndex();
}
