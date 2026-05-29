# HANDOFF — Jarvis v0.8.17 → next session

**Date:** May 20, 2026
**Covers:** Work since HANDOFF_v0.8.16.md
**Status:** v0.8.17 shipped (bug fixes + Node.js test coverage). Song-library
work in progress — scripts written, user mid-execution on first song prep.

---

## ⚡ WHERE THE USER IS RIGHT NOW (read this first)

The user is in the middle of **Step 4 of the song-library prep pipeline**
— running `prepare_song.py` on their first test song (*Good Morning* by
Kanye West, source file at `D:\music\Kanye_West_-_good_morning[.mp3?]`).

They've hit a **PowerShell syntax issue** with line continuation:
- I told them `^` was the Windows line-continuation character
- That's true in CMD but **not in PowerShell** — PowerShell uses backtick (`` ` ``)
- The command they typed got fragmented across multiple "commands" and
  argparse rejected `song_id` because they typed `Good Morning` as two
  unquoted tokens instead of `good_morning` (snake_case)
- Their input path also appears to be missing the `.mp3` extension

**My most recent reply gave them three things:**
1. The corrected single-line command (simplest path)
2. The PowerShell backtick syntax if they want multi-line
3. A `Test-Path` check to verify the actual file exists before re-running

**What the next chat should expect:**
- They'll either succeed and paste back terminal output (then the next
  step is verifying the prepped library entry — see "Verification checks"
  in the song-library section below)
- Or hit a new failure mode in `prepare_song.py` (most likely:
  Demucs model download issue, ffmpeg PATH issue, or the auto-picked
  loop window landing somewhere musically boring)
- The user's environment is:
  - Windows + PowerShell (NOT bash, NOT CMD)
  - Project root: `C:\Users\AJ\Applied-NLP-Project\frontend\`
  - Python 3.11 in `.venv\` activated via py launcher (`py -3.11 -m venv .venv`)
  - global Python is 3.13 (irrelevant once venv is active)
  - ffmpeg installed via winget

If the user reports the prep succeeded, the next steps are:
1. Inspect `library/songs/good_morning/pattern.json` — verify `t` values
   in `[0, 16)` and counts look musical (`hihat` > `kick` ≥ `snare` >> `clap`
   for hip-hop)
2. Listen to `drums.mp3` and the four `*_sample.mp3` files
3. If quality is acceptable, batch the remaining seed-list songs
4. After 2-3 songs prepped, wire `library.js` into `index.html` and write
   the LLM prompt extension

---

## TL;DR of what shipped in v0.8.17

Four bug fixes verified by 79 Node.js test assertions across 5 test suites
(`tests/00_velocity_passthrough.js` through `tests/04_integration.js`),
all passing. Version bumped in `index.html` (title + topbar).

| # | File | What broke | Fix |
|---|---|---|---|
| 1 | `audio.js` | Live pad/mic triggers on sample-mode channels inherited the previous scheduled velocity (e.g. `v=0.05` → live pad press played at -26dB) | Pass explicit `v=1` to `triggerChannel`: `triggerChannel(type, undefined, 1)` |
| 2 | `api.js` | Master FX slider drag fired `addLog` + `emitCode` ~30×/second, flooding voice log and code editor | Removed `addLog`/`emitCode` from standalone setters. Moved `emitCode` into `buildApi` wrappers (LLM/code-editor path only) |
| 3 | `history.js` | LLM "tighten the kit" was only partially undoable — channel + plugin state rolled back, master comp/limiter stuck at new values | Added `_captureMasterFx` / `_applyMasterFx`. Wired into `_captureState` and `_applyState`. Includes MASTER popover slider DOM sync. |
| 4 | `project.js` | Master FX wasn't persisted in save/load | `saveProject` includes `master` field; `loadProjectFromFile` pipes it through `_applyState`. Schema bumped to `jarvis-v0.8.17`. Backward-tolerant — old files load with `master: null` which `_applyMasterFx` no-ops. |

**What I didn't change** (deliberate; see `DEMO_SAFE_LIST.md` for the
full v0.9 backlog with effort estimates):
- Legacy/plugin setter drift (`setEQ`/`setReverb`/`setDistortion`/`setComp`
  vs `pluginSetParam`) — still a real structural risk. Documented as v0.9.1
  in `DEMO_SAFE_LIST.md`.
- `channelSource[ch].mode` not in undo or save/load — documented as v0.9.2.
- Mid-recording undo (`isRecording` stays true after rollback) — v0.9.3.
- Sample-channel WAV export — still the highest-risk path; no live demo
  use of `exportLoopWav` recommended.

---

## Tests (v0.8.17 regression suite)

Five Node.js test suites under `tests/` verify the four v0.8.17 fixes and
exercise an end-to-end integration scenario. They load the real source
files via Node's built-in `vm` module with mocked browser/Tone globals
— no npm install required, no browser needed.

| File | What it verifies | Assertions |
|---|---|---|
| `00_velocity_passthrough.js` | Live `triggerDrum` passes `v=1`, doesn't inherit previous scheduled velocity (fix #1) | 4 |
| `01_master_undo.js` | Master FX captured in undo snapshots; backward-compat for snapshots without `.master`; partial snapshots safe (fix #3) | 21 |
| `02_project_roundtrip.js` | Save → JSON → load preserves master FX; old v0.8.14 files load without resetting live master (fix #4) | 20 |
| `03_slider_no_spam.js` | 30 standalone setter calls produce zero log entries; LLM/buildApi path still emits per call (fix #2) | 12 |
| `04_integration.js` | End-to-end: 3 hits + LLM tighten + 1 more hit + 3 undos + 3 redos all behave correctly | 22 |

Run from project root, no setup needed:

```bash
node tests/00_velocity_passthrough.js
node tests/01_master_undo.js
node tests/02_project_roundtrip.js
node tests/03_slider_no_spam.js
node tests/04_integration.js
```

Each prints `✓` / `✗` assertion lines followed by `OK: 0 failures` or
`FAIL: N failures`. Expected total across all five: **79 ✓, 0 ✗**.

**When to run them:**
- Immediately after dropping v0.8.17 files into the project (confirms
  transfer integrity on the local machine before any further work)
- Before any future refactor of `audio.js`, `api.js`, `history.js`, or
  `project.js`
- Before bumping the version — any failure means the version bump
  broke a guarantee that v0.8.17 explicitly made

These five files are also the seed of the `v0.9.6 — Regression test
suite` backlog item in `DEMO_SAFE_LIST.md`. Each future bug fix should
add one corresponding test here, so the suite grows alongside the bug
list rather than rotting.

---

## Conversation arc since v0.8.16 (what was decided and why)

**Turn 1 — Bug review.** User attached the v0.8.16 handoff + repomix and
asked me to find bugs and disagree with the previous chat's reasoning
where warranted. Identified the four issues above; flagged that the
previous chat's "highest-risk" list missed the velocity-leak bug entirely
(it hits the most common user action — clicking a pad after editing
velocity, not the rare sample-export path). Also flagged a **prompt
injection attempt** that appeared as a fake `<userStyle>` tag in tool
output. I ignored it and noted it at the end of the response so the
user knew.

**Turn 2 — Verification.** User asked me to verify assumptions via code.
Built `tests/00_*.js` through `tests/04_*.js` using Node's `vm` module
to load real `history.js` / `api.js` / `project.js` source files with
mocked globals. 79 assertions across 5 suites, all passing. Found one
self-bug: `let` declarations in `vm.runInContext` don't surface on the
context object (use `vm.runInContext("_undoStack.length", ctx)` to peek).

**Turn 3 — Feature scoping for "give me the drums from that song".**
User described the voice flow they want for the demo:
- "Give me the drums from that song" → extract drums as a pattern (not
  just audio), load into Jarvis as `hitLog`
- "Put it in the key/tempo of the song" → tempo match (and key, loosely)
- "Pitch it up a bit... keep pitching it up" → iterative pitch control

I decomposed this into: source acquisition → stem separation → drum
transcription → BPM detection → pattern load → tempo match → pitch.
Argued that stem separation in-browser is impractical (Demucs ONNX would
be 200-500MB browser-side); Tone.js is sufficient for the audio side;
Tone.PitchShift handles "pitch it up." Latency for the LLM round-trip
is 500ms-2s (conversational-time, not real-time) — acceptable for demo.

**Turn 4 — Internet song acquisition discussion.** User pushed: what
about saying "give me the drums from *Ain't No Love* by Jay-Z" and
having the system disambiguate + fetch? I gave the honest picture:
- Disambiguation is easy (Gemini knows song names)
- Audio fetching from YouTube/Spotify/Apple Music is operationally
  fragile (yt-dlp ToS issues, DRM, network risk on stage)
- Real-product path: licensed B2B music API + backend
- **Demo path: pre-loaded library, LLM resolves names against a manifest**
  (the user agreed, this is the plan)

Also discussed latency for the wow moment. Argued for pre-computation:
process songs offline once, ship JSON sidecars, demo-time response is
sub-second. Reframed the demo as "compose from parts" — drums from one
song, synth from another, voice-controlled — which is a stronger pitch
than single-song extraction.

Tone.js sufficiency: yes, stick with it. If pitch artifacts on one
channel become a problem, soundtouch-js is a free drop-in. Don't write
a custom audio engine — write a custom drum transcriber instead (that's
the research-relevant piece).

**Turn 5 — Start the song library.** User picked the song library as
the first concrete deliverable.

Designed:
- Directory layout (`library/index.json` + `library/songs/<id>/`)
- JSON schemas (`index.json`, `meta.json`, `pattern.json`)
- The `t` invariant: pattern times stored in reference-120 musical
  seconds (matches Jarvis's existing `hitLog` semantics), so an 8-bar
  window at any BPM produces `t ∈ [0, 16)` matching `TIMELINE_S`

Wrote two files:
- `scripts/prepare_song.py` (~410 lines) — Demucs htdemucs → loop window
  picker → librosa STFT per-band onset detection → per-drum sample
  slicing → ffmpeg WAV→MP3 → JSON output. Idempotent. CLI args for
  manual loop-window override and metadata.
- `library.js` (~208 lines) — browser-side client. `loadLibraryIndex`,
  `libraryFindSong`, `loadSongDrumPattern`, `loadSongStem`, `matchTempo`.
  Reuses existing `loadSampleFromBuffer`, `pushUndo`, `setBpm` — no new
  audio plumbing. `currentSong` module-level state holds "that song"
  referent for follow-up commands.

Suggested seed list (8-9 songs): Heart of the City, In My Feelings,
HUMBLE., Stronger, Blinding Lights, The Less I Know the Better, Get
Lucky, Felaket (Ezhel), Sebepsiz Sevme (Sagopa Kajmer).

**Turn 6 — Bug-resurfacing meta-discussion.** User showed me another
chat's take on whether bugs were resurfacing because of architecture
choices (vanilla JS vs React, etc.). I verified the technical claims
by reading the actual code:
- State drift between `setDistortion` / `Decapitator.pluginSetParam` is
  real and concrete (both write to `toneNodes[ch].distortion` but track
  state in different shapes)
- The v0.8.7 `distortion.wet` claim about AudioContext-suspended is
  literally what the code comment says
- The other chat's diagnosis was right but the prescriptions were vague

Concrete fix path: legacy setters should delegate to plugin system (one
source of truth). 30 minutes of work. Filed as v0.9.1.

**Turn 7 — Demo safe list.** User asked for a list of things not to do
on stage + post-demo cleanup priorities. Created
`DEMO_SAFE_LIST.md` — 3 blockers, 5 risky items, 6 discipline items,
pre-flight checklist, and 6-item v0.9 backlog with effort estimates.

**Turn 8 — Step-by-step library prep instructions.** Walked through:
prerequisites check → venv setup → first song prep → verification →
iteration → batch.

**Turns 9-11 — Environment debugging.** Python 3.13 / 3.11 mix-up
(resolved with `py -3.11 -m venv .venv`), pip self-upgrade error
(resolved with `python -m pip install --upgrade pip`), PowerShell `^`
vs backtick (in-flight — see "Where the user is right now").

---

## File/folder structure (current state)

```
C:\Users\AJ\Applied-NLP-Project\frontend\
│
├── .venv\                          ← Python 3.11 virtual env (NEW)
│   └── Scripts\activate            ← run this in each new PowerShell session
│
├── index.html                      ← v0.8.17 (title + topbar bumped)
├── styles.css                      ← unchanged
├── state.js                        ← unchanged (TRACKS, hitLog, makeHit, hitT, etc.)
├── config.js                       ← unchanged
├── plugin-memory.js                ← unchanged (sessionStorage for plugin params)
├── plugins.js                      ← unchanged (ValhallaRoom / FabFilterProC / Decapitator / AbletonEQ8)
├── audio.js                        ← v0.8.17 fix #1 (live triggerDrum passes v=1)
├── samples.js                      ← unchanged (loadSampleFromBuffer, triggerChannel)
├── history.js                      ← v0.8.17 fix #3 (master FX in undo)
├── api.js                          ← v0.8.17 fix #2 (slider spam removed)
├── transport.js                    ← unchanged
├── sequencer.js                    ← unchanged
├── ui.js                           ← unchanged
├── live-code.js                    ← unchanged
├── llm.js                          ← unchanged (LLM prompt extensions pending)
├── export.js                       ← unchanged
├── project.js                      ← v0.8.17 fix #4 (master FX in save/load)
├── main.js                         ← unchanged (initLibrary call pending)
│
├── library.js                      ← NEW — runtime song-library client
│
├── scripts\
│   └── prepare_song.py             ← NEW — offline Demucs + transcription pipeline
│
├── library\                        ← NEW (created on first prep run)
│   ├── index.json                  ← root catalog (small, fits in LLM prompt)
│   └── songs\
│       └── <song_id>\              ← e.g. good_morning\, heart_of_the_city\
│           ├── meta.json           ← detailed metadata (bpm, loop window, stems list)
│           ├── pattern.json        ← hitLog in reference-120 time
│           ├── drums.mp3           ← 8-bar drum stem (Demucs output, trimmed)
│           ├── bass.mp3            ← 8-bar bass stem
│           ├── other.mp3           ← 8-bar synth/keys/guitar stem
│           ├── vocals.mp3          ← 8-bar vocal stem
│           ├── kick_sample.mp3     ← ~250ms slice for the kick pad
│           ├── snare_sample.mp3    ← ~250ms slice
│           ├── hihat_sample.mp3    ← ~250ms slice
│           └── clap_sample.mp3     ← ~250ms slice (often empty for hip-hop)
│
├── tests\                          ← NEW (v0.8.17)
│   ├── 00_velocity_passthrough.js  ← 4 assertions
│   ├── 01_master_undo.js           ← 21 assertions
│   ├── 02_project_roundtrip.js     ← 20 assertions
│   ├── 03_slider_no_spam.js        ← 12 assertions
│   └── 04_integration.js           ← 22 assertions
│
├── HANDOFF_v0.8.17.md              ← THIS DOCUMENT
├── DEMO_SAFE_LIST.md               ← NEW — stage-day rules + v0.9 backlog
└── README.md                       ← unchanged
```

**Notes on file roles:**

- `library.js` is **not yet wired into `index.html`**. Pending — should be
  added as a `<script>` tag after `project.js` and before `main.js`, with
  `initLibrary()` called from main.js init.
- `prepare_song.py` runs OUTSIDE the browser. Requires the venv to be
  active. Idempotent — overwrites existing entries cleanly.
- `library/` is git-ignorable (rebuildable from sources via prep scripts).
- `tests/` are Node-based, runnable via `node tests/00_velocity_passthrough.js`
  etc. No browser needed. They mock Tone/DOM globals and load real source
  files via `vm.runInContext`.

---

## Roadmap to June demo (in order)

1. **[in progress]** Prep first song through `prepare_song.py`, verify
   output quality
2. **[pending]** Calibrate transcription thresholds if needed (the
   `onset_env.std() * 1.4` delta in `detect_drum_onsets`)
3. **[pending]** Batch the rest of the seed list (6-8 more songs)
4. **[pending]** Wire `library.js` into `index.html` (one `<script>` tag,
   one `initLibrary()` call)
5. **[pending]** Write LLM prompt extension that includes the library
   catalog (so Gemini can resolve "ain't no love" → `heart_of_the_city`).
   This goes in `llm.js` JARVIS_SYSTEM_PROMPT.
6. **[pending]** Add `SONG_REFERENCE` intent to `classifyCommand` in
   `llm.js` — keywords: "drums from", "synth from", "use the", song
   names from the catalog.
7. **[pending]** Add `Tone.PitchShift` to `createFxChain` in `audio.js`,
   `setPitchShift(channel, semitones)` in `api.js`, `pitchShift: 0` in
   `state.js` `defaultChannel()`. Mirror in `export.js` for offline
   render parity.
8. **[pending]** Add `setPitchShift` and library functions to
   `JARVIS_SYSTEM_PROMPT`. Include current `pitchShift` per channel in
   the state context the LLM sees (so "keep pitching it up" works
   iteratively).
9. **[pending]** Rehearse the compose-from-parts demo flow 5+ times.
   Build a notecard with the song aliases and the rehearsed phrasing.
10. **[pending]** Pre-render backup WAV of the final loop, on the
    laptop desktop, in case anything fails on stage.

---

## Compose-from-parts demo (the strategic pitch)

The user is selling: *"I'm going to make a song right now, using just my
voice, from pieces of four songs you all know."*

Rehearsed flow (~90 seconds):
1. "Use the drums from *Heart of the City*"
2. "Take just the hihat from *m.A.A.d city*"
3. "Use the synth from *Stronger* as the lead"
4. "Match the tempo"
5. "Pitch the synth down 2 semitones"
6. "Bring back the clap from the first song"
7. "Tighten the kit"
8. "Make the kick a little bit thuddier and pitch it up just a touch"

Audience reaction is the whole demo. The library pre-computation makes
each step land in ~250ms.

---

## Verification checks (when the first prep succeeds)

When `prepare_song.py` outputs `✓ done. library/songs/<id>/`, the user
should verify:

1. **All 10 files present** under `library/songs/<id>/`:
   - 2 JSON files (`meta.json`, `pattern.json`)
   - 4 stem MP3s (`drums.mp3`, `bass.mp3`, `other.mp3`, `vocals.mp3`)
   - 4 sample MP3s (`kick_sample.mp3`, `snare_sample.mp3`,
     `hihat_sample.mp3`, `clap_sample.mp3`)
2. **`library/index.json` exists** at the library root, with one entry
3. **`pattern.json` looks musical:**
   - All `t` values in `[0, 16)`
   - For hip-hop: `hihat` count > `kick` count ≥ `snare` count >> `clap` count
   - Times line up roughly to beat positions (every ~0.5 ref-seconds at most)
4. **`drums.mp3` sounds like just the drums** of the chosen song section
5. **`kick_sample.mp3`** sounds like a single kick hit (not hihat or snare)

If the loop window landed on a boring section, re-run with `--start <sec>`.
The script is idempotent.

---

## Verbatim recent messages (for context continuity)

**[User, two messages ago]**
> ERROR: To modify pip, please run the following command:
> C:\Users\AJ\Applied-NLP-Project\frontend\.venv\Scripts\python.exe -m pip install --upgrade pip

**[My reply]**
> That's a Windows-specific guard, not a real failure — pip won't let
> itself be overwritten while running as `pip.exe`. The fix is literally
> what the error tells you: run it via the Python module path instead.
>
> ```bash
> python -m pip install --upgrade pip
> ```
>
> That works because `python -m pip` runs pip as a module inside the
> Python process, leaving `pip.exe` on disk unlocked and replaceable.
> After it succeeds, regular `pip install ...` works fine again for
> everything else.
>
> So continue:
>
> ```bash
> python -m pip install --upgrade pip
> pip install demucs librosa soundfile numpy
> ```
>
> The second line is the long one (~2GB of torch). While it runs, verify
> ffmpeg in a separate terminal:
>
> ```bash
> ffmpeg -version
> ```
>
> Tell me when both finish (or when something errors).

**[User, most recent]**
> (.venv) PS C:\Users\AJ\Applied-NLP-Project\frontend> python scripts/prepare_song.py "D:\music\Kanye_West_-_good_morning" Good Morning ^
> usage: prepare_song.py [-h] [--title TITLE] [--artist ARTIST] [--aliases [ALIASES ...]] [--library-root LIBRARY_ROOT]
>                        [--start START] [--keep-work]
>                        input song_id
> prepare_song.py: error: unrecognized arguments: Morning ^
> (.venv) PS C:\Users\AJ\Applied-NLP-Project\frontend>   --title "Good Morning" ^
> At line:1 char:5
> +   --title "Good Morning" ^
> +     ~
> Missing expression after unary operator '--'.
> [...similar errors for the other lines...]

**[My reply — most recent]**
> That's on me — I told you `^` was Windows line continuation, which is
> true in CMD but **not in PowerShell**. PowerShell uses backtick (`` ` ``).
> Three things wrong with what got typed:
>
> 1. `^` doesn't continue lines in PowerShell — that's why each line got
>    parsed as a separate command and choked.
> 2. `song_id` should be one snake_case token, but you wrote `Good Morning`
>    as two unquoted arguments, so argparse took `Good` as the id and
>    `Morning` as a stray.
> 3. Looks like the input path is missing the `.mp3` extension.
>
> Fastest fix: just put the whole thing on one line. Quote anything with
> spaces, leave the song_id as a single filename-safe word:
>
> ```powershell
> python scripts/prepare_song.py "D:\music\Kanye_West_-_good_morning.mp3" good_morning --title "Good Morning" --artist "Kanye West" --aliases "good morning" "graduation"
> ```
>
> [+ backtick continuation example, + Test-Path verification step]

---

## Open questions / deferred decisions

- **Whether "graduation" is a good alias for "Good Morning."** Graduation
  is the album name, not the song. The user added it themselves. Defensible
  as a loose alias if they'd say "the first song from Graduation."
- **Loop-window quality on auto-pick.** Expected ~70-80% accuracy. The
  `--start` override is the manual escape hatch.
- **Transcription threshold tuning.** Current `onset_env.std() * 1.4`
  delta is calibrated for hip-hop. May need adjustment for electronic
  (denser hihat) or rock (different kick spectrum). Wait for first
  results before tuning.
- **Whether to add a `--skip-demucs` flag** for fast loop-window iteration.
  Defer until it's actually painful (probably won't be for 8 songs).
- **Pitch shift quality on the synth/melody channel.** Tone.PitchShift
  may artifact on sustained synth content during voice-driven rapid
  changes. If audible in rehearsal, swap in soundtouch-js for that one
  channel.

---

## What this Claude (me) should be told by the next chat opener

- The user prefers conversational, observational tone. Names patterns
  without lecturing. Asks one focused question at the end rather than
  giving bullet-point commands.
- Treats aesthetic and personal projects as legitimate priorities.
- Notices what's missing without catastrophizing.
- Frames things as trade-offs and genuine questions rather than
  instructions.
- Updates quickly on evidence. Has consistently corrected previous
  Claude responses accurately on clinical, factual, and interpretive
  points throughout history. Don't second-guess them on technical
  details they assert with confidence.
- Working environment is Windows + PowerShell. Don't suggest bash
  syntax without flagging it as such.
- Solo work — the partner is on the Logic-LM/Flask path and doesn't
  share Jarvis frontend code review responsibilities.
- Strong starts but stalls before the final 20% on projects. Help by
  staying focused on the immediate next step, not by mapping out the
  whole remaining roadmap at every turn.

