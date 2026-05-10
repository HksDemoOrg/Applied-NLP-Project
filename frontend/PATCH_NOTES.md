# Jarvis v0.8.1 — patch notes

Drop-in replacement for 8 files. Focuses on: chain-bug repair, transport
clash, sample retrigger drops, classifier ambiguity, live-mode multi-line,
slider/UI desync. Does NOT touch Bug A (clap masking), Bug C (beatbox
detection), or Bug B BAKE — those remain on the priority list.

## File-by-file

### `audio.js`
- Full FX chain wired at synth init. `synth.chain(eq, filter, compressor,
  distortion, reverb, gain, Tone.Destination)` — no more lazy splicing.
- `connectHeavyFx` and `_heavyConnected` removed.
- Compressor defaults stay at `-24/2` (Option B). To revert to Option A
  (transparent baseline), change the constructor to
  `{ threshold: 0, ratio: 1, ... }` here AND the matching defaults in
  `state.js` (`defaultChannel`) AND `transport.js` (`clearSession` reset).
- `_initSynthsPromise` added so concurrent `initSynths()` calls (main.js
  init racing with a user dropping a sample) serialize instead of
  double-creating synths and leaking the originals.
- `triggerDrum`'s recording-while-playing path now calls `scheduleAllHits()`
  alone — previously did `Tone.Transport.cancel(); scheduleAllHits()` which
  would have killed any active pattern Sequence too.
- Bug C detection block UNCHANGED.

### `api.js`
- Removed all 4 `connectHeavyFx(channel)` calls (function no longer exists).
- `buildApi`: `setBpm`, `toggleMute`, `adjustVol` now wrapped with
  `codeLog('ok', ...)` lines so LLM-issued versions show ✓ in the
  code-output panel like every other API call.
- Comment block added documenting the legacy-setter / plugin-class state
  drift caveat (still not fixed — design call).

### `samples.js`
- `triggerChannel` uses `player.restart(time)` instead of `player.start(time)`,
  with `start()` fallback for older Tone versions. Fixes the "samples drop
  on every retrigger faster than sample length" bug.
- Side effect to be aware of: long samples now choke (cut off) on retrigger
  rather than letting the previous instance ring out. This is the right
  default for sequencer use; the open per-pad one-shot/loop/choke design
  question is unchanged.

### `transport.js`
- `scheduledHitIds` array + `clearScheduledHits()` helper added.
- `scheduleAllHits` now tracks event IDs and self-clears before re-scheduling
  (so triggerDrum's "live record while playing" rescheduling works without
  nuking the pattern).
- `startPlayback` and `stopPlayback` no longer touch Tone.Transport state
  if `patternPlaying` is true — they only manage their own scheduled hits.
- `clearSession` resets BPM, sensitivity, and per-channel volume slider DOM
  values + readout text. Previously slider thumbs would stay stuck where
  the user dragged them while internal state had reset.
- `setVol`, `setBpm`, `setSens` sync slider DOM when called from code paths
  (LLM, live mode, manual editor).
- `clearSession`'s compressor reset still uses `-24/2` (Option B). Revert
  to `0/1` if you flip to Option A.

### `sequencer.js`
- `stopPatternPlayback` now also sets `Tone.Transport.loop = false` when
  hit playback isn't active. Cosmetic consistency with `stopPlayback`.

### `live-code.js`
- Multi-line statement support. Algorithm: find the last changed line, try
  parsing it alone via `new Function(block)`. If it doesn't parse, walk
  backward including earlier lines (up to `LIVE_MAX_LOOKBACK = 15`) until
  it does, then execute the whole block.
- `setEQ('kick', {\n highCut: 5000\n})` across 3 lines now fires when the
  closing brace is the last edit.
- Snapshot only commits on successful execution — syntax errors mid-typing
  no longer poison subsequent diffs.
- Deletion edge case (deleting a line above an unchanged line re-fires the
  shifted line) NOT fixed — same behavior as before.

### `llm.js`
- Removed broken `renderPatternAsHits` (BPM-independent `stepDur =
  TIMELINE_S/16` would have spread 16 steps across 8 bars at 120 BPM).
  Comment placeholder where it lived. Sequencer's pattern playback covers
  this use case correctly. BAKE replacement is still on the Bug B roadmap.
- `AMBIGUOUS_KEYWORDS = ['wet', 'dry']` added. Classifier now filters these
  out of the "is this subjective?" check, so `set kick reverb wet to 25`
  routes functional (1 LLM call, STE path) instead of subjective (also 1
  LLM call but via a heavier prompt with full state). `make it wet` still
  routes subjective.
- System prompts (STE_SYSTEM_PROMPT, JARVIS_SYSTEM_PROMPT) preserved
  verbatim.

### `index.html`
- Version label `V0.8` → `V0.8.1`. Title `v0.8` → `v0.8.1`.
- Code editor placeholder text updated from `// Jarvis v0.6` to
  `// Jarvis v0.8.1` and a pluginSetParam example block added.
- Slider IDs added: `bpmSlider`, `sensSlider`, `volKickSlider`,
  `volSnareSlider`, `volHihatSlider`, `volClapSlider`. **Critical** for the
  transport.js patches above to actually do anything — without these IDs
  the slider-sync code silently no-ops via null check.
- Static `<div id="playheadLine">` removed from `tracksContainer`. It was
  always being nuked by `buildTimeline()`'s `innerHTML=''`; the dynamically
  recreated one is the live one.

## What this patch deliberately does NOT fix

- **Bug A** (clap masking by snare/kick) — needs the spectral-masking work
  documented in handoff_2 (kick lockout window, snare/clap sequential
  pattern requirement, residual-energy gating). Separate effort.
- **Bug C** (beatbox detection across the board) — the AGC constraints,
  closure-local `prevOverallEnergy` lift, recalibrated `getOverallEnergy`,
  `BANDS` retuning, and the per-band level meter UI. Largest open work
  item; full plan in handoff_2.
- **Bug B BAKE** — the "freeze pattern playback into hitLog so timeline
  shows it and EQ-of-bus / mixdown work" feature is still pending. The
  removal of the broken `renderPatternAsHits` is housekeeping; BAKE is
  still to-be-built.
- **State drift between legacy setters and plugin classes** —
  `setEQ('kick', { highCut })` writes to `node.filter.frequency` and
  AbletonEQ8's `Band8_Frequency` writes to the same place. Both also write
  to disjoint `projectState` fields. Mixing the two will silently diverge.
  The LLM is told to use `pluginSetParam` exclusively; legacy setters are
  reachable from the manual editor / sliders. Long-term fix: deprecate the
  legacy setters or have them route through the plugin path. Marked as
  comment in `api.js`.
- **Live-code deletion edge case** — see live-code.js notes.
- **Speech recognition number-word normalization** — "set bpm to one
  twenty" still doesn't parse. Defer until detection lands.
- **Sample save/persistence across reloads** — known gap.
- **Per-pad one-shot/loop/choke option** — design question still open.

## How to test

See the test plan in the chat reply that accompanies this patch. The
priority items are:

1. Chain bug verification (the headline) — `set kick reverb mix to 50`
   must now actually be audible.
2. Transport clash — start pattern, start hit playback, stop hits, pattern
   keeps playing.
3. Sample retrigger — long sample on every 16th step at 120 BPM, every
   step fires.

## Compressor default decision (Option B, `-24/2`)

Tradeoff:
- **Option B** (chosen): all four channels have light always-on compression
  (~6 ms lookahead latency uniformly applied, ratio 2:1 on transients above
  -24 dBFS). Single-param compressor commands like `set kick comp threshold
  to -30` audibly do something. Closer to v0.7-post-first-comp-command
  baseline.
- **Option A** (one-line revert): comp at `0/1` neutral. Untouched baseline,
  but single-param threshold/ratio commands appear silent until both are
  set. Cleaner conceptually.

If you want Option A, change three places:
1. `audio.js` `createFxChain`: `new Tone.Compressor({ threshold: 0, ratio: 1, ...})`
2. `state.js` `defaultChannel.compressor`: `{ attack: 10, release: 100, ratio: 1, threshold: 0 }`
3. `transport.js` `clearSession`'s compressor reset block: matching values.
