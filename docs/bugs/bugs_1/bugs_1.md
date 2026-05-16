# Jarvis — Bug Log

## Test Results (v0.8.16)

| # | Feature | How | Result |
|---|---|---|---|
| 1 | Basic playback | Press R, beatbox hits, press R again, then ▶ | ✓ Pass |
| 2 | Metronome dot | Green dot pulses every beat during playback | ✓ Pass |
| 3 | Undo/redo | Add a hit, Ctrl+Z — disappears. Ctrl+Shift+Z — comes back | ✓ Pass |
| 4 | Drag hit horizontally | Click-drag a marker left/right — it moves | ✓ Pass |
| 5 | Drag hit vertically | Click-drag a marker up/down — grows/shrinks, louder/softer | ✓ Pass |
| 6 | Snap to grid | Beatbox sloppily, click ⌗ SNAP HITS with 1/16 — hits jump to grid | ✓ Pass |
| 7 | Tap tempo | Click TAP 4–5 times at a steady pace — BPM updates | ✓ Pass |
| 8 | Shift+click select | Shift+click two markers — white outline. Delete — both gone. Ctrl+Z to undo | ✓ Pass |
| 9 | Master FX panel | Click MASTER — popover opens with 3 sliders. Click outside — closes | ✓ Pass |
| 10 | Save/load | Press SAVE (downloads .json). Reload. Press LOAD, pick file — everything restores | ✓ Pass |
| 11 | WAV export | Press ⬇ WAV — .wav downloads. Open in audio player | ✗ Fail — see BUG-003 |

---

## BUG-001: Hit detection misclassifies all sounds in ALL mode

**Status:** Open  
**File:** `audio.js` — `startDetection()` setInterval block

**Symptom:** Clapping continuously produces snare + hihat + clap markers instead of only clap markers. Most claps register as hihat.

**Cause:** Four frequency bands are checked independently every 16ms. A hand clap is broadband (energy from 200–15,000 Hz), so snare, clap, and hihat bands all spike simultaneously. The hihat band (7,000–18,000 Hz) captures the dominant clap energy most often, so the clap channel is also frequently missed entirely.

**Proposed fix:** Two-stage pipeline — detect onset first (overall energy spike), then classify using spectral centroid into exactly one channel. Centroid thresholds: kick <250 Hz, snare 250–900 Hz, clap 900–5,000 Hz, hihat >5,000 Hz. Changes ~30 lines in `audio.js` ALL mode block only; focused mode unaffected.

![BUG-001 screenshot](Screenshot%20from%202026-05-16%2017-18-33.png)

---

## BUG-002: New recording markers appear ahead of the green playhead line

**Status:** Open — root cause unconfirmed  
**File:** `transport.js` — `toggleRecord`, `startPlayhead`; `audio.js` — `triggerDrum`

**Reproduction:** BEATBOX → PLAY → STOP → BEATBOX × 2 → record hits. New hit markers appear ahead of the green playhead line.

**Suspected cause (unconfirmed):** Two possibilities —  
1. The previous session's markers remain on the timeline and appear ahead of the new green line which resets to 0. The new hits land correctly at the line but the old markers create a visual illusion of being ahead.  
2. A stale `recordStart` reference — after `stopPlayback()` re-anchors `recordStart` to a past time, the second `toggleRecord` call may not reset it correctly before the playhead RAF reads it.

**To confirm:** Check whether a freshly tapped pad marker in the new session appears ahead of the line, or whether it's only the old session's markers that appear ahead.

**Proposed fix option A:** Make BEATBOX and PLAY mutually exclusive — pressing PLAY while recording stops recording first (and vice versa), so the mixed BEATBOX+PLAY state that triggers this bug never occurs. Simple gating in `toggleRecord` and `togglePlay`.

**Proposed fix option B:** Fully reset the timeline (clear existing markers) when a new recording session starts, so old session markers don't persist and cause visual confusion.

---

## BUG-003: WAV export crashes — "Export failed"

**Status:** Open  
**File:** `export.js` — `_renderLoopOffline()`, `buildChain()`

**Symptom:** Pressing ⬇ WAV shows "Export failed" toast. Console error: `DOMException: The user aborted a request` originating from `Freeverb.ts → FeedbackCombFilter.ts → ToneAudioWorklet.ts`.

**Cause:** `Tone.Freeverb` (used in the offline `buildChain`) internally uses `ToneAudioWorklet`. AudioWorklets cannot be instantiated inside a `Tone.Offline` callback — the worklet module load is aborted by the browser, crashing the entire render.

**Proposed fix:** Remove `Tone.Freeverb` from the offline chain. Replace with a direct `dist → gain` connection, storing `reverb: null` in `offNodes`. Guard the reverb param replay block with `if (n.reverb)`. Reverb wet defaults to 0 so most exports are unaffected. A proper reverb-in-export would require pre-generating a `Tone.Reverb` IR buffer outside the offline callback and injecting it in — a future improvement.

---
