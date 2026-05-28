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
//   loadSongStem(songId, stemType, channel)  — loads one stem onto one pad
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

// Local lookup. The LLM does the heavy fuzzy-matching ("aint no love" →
// canonical id) and passes us the resolved id. We tolerate id/title/alias
// here as a safety net for code-path calls.
function libraryFindSong(idOrAlias) {
  if (!libraryIndex || !libraryIndex.songs) return null;
  const q = String(idOrAlias || '').toLowerCase().trim();
  if (!q) return null;
  return libraryIndex.songs.find(s =>
    s.id === q ||
    (s.title || '').toLowerCase() === q ||
    (s.aliases || []).some(a => String(a).toLowerCase() === q)
  ) || null;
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

// Load one stem (drums/bass/other/vocals) onto one pad. Useful for the
// compose-from-parts demo: "put the synth from Stronger on the clap pad".
async function loadSongStem(songId, stemType, channel) {
  const song = libraryFindSong(songId);
  if (!song) { addLog('JARVIS', `No song in library: "${songId}"`, null); return false; }
  if (!TRACKS.includes(channel)) {
    addLog('JARVIS', `Unknown channel: ${channel}`, null); return false;
  }
  const VALID_STEMS = ['drums', 'bass', 'other', 'vocals'];
  if (!VALID_STEMS.includes(stemType)) {
    addLog('JARVIS', `Unknown stem: ${stemType}. Try: ${VALID_STEMS.join(', ')}`, null);
    return false;
  }

  const base = `library/${song.path || `songs/${song.id}/`}`;
  try {
    const buf = await _fetchAudioBuffer(`${base}${stemType}.mp3`);
    loadSampleFromBuffer(channel, buf, `${song.title} — ${stemType}`);
    currentSong = song;
    addLog('JARVIS', `${channel.toUpperCase()} ← ${stemType} from "${song.title}"`, null);
    emitCode(`loadSongStem('${song.id}', '${stemType}', '${channel}')`);
    showToast(`${channel} ← ${stemType}`);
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

// Called from main.js init — kept as a separate function so init order is
// explicit in main.js rather than relying on a top-level fetch racing the
// rest of init.
function initLibrary() {
  loadLibraryIndex();
}
