# Session Change Log (for end-of-session review)

> Running log of everything changed/done this chat. Newest sections at the bottom.
> Status legend: ✅ committed+pushed · 📝 uncommitted (in working tree) · 🔎 analysis/no code · 🧠 memory.

---

## Git state at last update
- **Committed + pushed this session:** `ec13a4c`, `9b4eb83` (merge), `8b5a2b4`, **`64d6724`** (removeStem + make808 + bake-to-timeline + demo-script rewrite + this log).
- **Uncommitted:** only this log's own status refresh below. Working tree otherwise clean (`origin/main == main`).
- Untracked by design (dead diagnostics): `frontend/scripts/_classify_proto.py`, `_probe_bands.py`.

---

## 1. ✅ Clap v3 "smack" bandpass  — commit `ec13a4c`
- **What:** added a dedicated bandpass filter (~1.5 kHz, Q 1.2) between the clap noise source and its FX chain, so pink-noise clap reads as a sharp hand-clap "crack" instead of a diffuse "shh".
- **Files:** `audio.js` (`createFxChain` gained an optional `preFx` slot; `clapSmack` filter built and passed for the clap), `export.js` (mirrored in the offline render `buildChain`).
- **Also in this commit (the pre-existing uncommitted batch):** B1 ▶-warmup (`startPlayback` calls `Tone.start()`), bare-verb classifier fix (inflected mute/solo keywords + `resolvePronouns` last-channel inference).
- **Status of clap:** NOT ear-verified — tuning knobs are `frequency`/`Q` in `audio.js`.

## 2. ✅ Off-machine backup + partner merge — merge `9b4eb83`
- Committed the frontend batch (above), then integrated the partner's `3909703 Experiments (#5)` (eval results + their `jarvis-rules.pl`). **Zero shared files** → clean merge; pushed. `local main == origin/main`.

## 3. ✅ Deterministic routing test — commit `8b5a2b4`
- **File:** `frontend/tests/06_song_pitch_routing.js` — loads real `llm.js` in a vm, asserts pitch / song-reference / plugin commands route `functional` and pure descriptors stay `subjective`. Verifies the silent-failure half of the voice features offline (no Gemini).

## 4. 🔎 Verified the 3 voice features (headless Gemini-emission test)
- Built a faithful harness replicating the frontend's exact functional request (`STE_SYSTEM_PROMPT + librarySection()`, 500 tokens, temp 0.1) + executed emitted code against a `buildApi` spy / the real `pluginSetParam`.
- **Results:** Pitch-by-voice ✅ (caveat: "the synth" guesses a channel — name a pad or use "it"). Song-reference ✅✅✅✅ (`good morning`→`good_morning`, synth→`other`, bass→`bass`, `match the tempo`). Plugins/STE ✅ with a textbook self-correct (`mix`→`Mix`) + memory reuse.
- **Untestable by me (needs you live):** mic/speech-rec + actual audio output.

## 5. 🧠 CRITICAL finding — Gemini free-tier limit is **5 req/min** (not 20)
- The 429 said `limit: 5`. Hit it after 6 quick commands in ~24s. The STE retry loop can burn 2–4 of those by itself, and the frontend has no 429 backoff.
- Updated memory `gemini-key-free-tier-rate-limit.md` + `MEMORY.md` index line.

## 6. ✅ `frontend/DEMO_SCRIPT.md` — full presenter script (commit `64d6724`)
> Rewritten to weave in the new features: bake + 808 in Part B, removeStem in Part C; budget/closing/safety/panic updated.
- **Order:** research-first (A: Logic-LM subjective cascade + coreference, then STE plugin discovery) → B: app functionality → C: layering finale (the wow).
- Rate-limit-aware **[FREE]/[GEMINI]** tags; exact step-by-step UI actions (tabs, buttons, keys, type-vs-speak); per-beat narration + fallbacks; pre-flight checklist; "Safety assets" (how to make/use the `.json` + `.wav`); panic recovery.
- **Verified against the code** via a 4-agent review workflow; fixed 5 inaccuracies (⏹ doesn't unload stems; ▶ now warms audio too; coreference log shows the full rewritten command; real input placeholder; mute/unmute is a toggle pair).
- **Paper terminology woven in:** subjective = **Logic-LM** (Pan et al. 2023 — problem formulator → symbolic solver → faithful → result interpreter → self-refinement); plugins = **STE** (Wang et al. 2024 "Imaginarium" — imagination, trial-and-error, short/long-term memory).
- **A2 beat reworked:** explained why "add reverb" succeeded first try (A1 already populated reverb memory), and added the **CLEAR MEMORY + SPARSE toggle** setup to make trial-and-error visible; documented the **VERBOSE↔SPARSE** toggle as the live **memory ablation** (paper tie-in).

## 7. 🔎 Glitch diagnosis (intermittent crackle/pops)
- **Root cause:** CPU / main-thread contention starving the Web Audio render thread (not a Chrome bug). Three compounding sources: unguarded synchronous WaveShaper rebuilds (`distortion.distortion =`), per-frame `canvas.width` reallocation in the mic waveform loop, and 4 always-on Freeverbs at wet=0; no `lookAhead`/`latencyHint` headroom set.
- **Demo-day workarounds (no code):** don't stack distortion/saturation during a busy loop; keep the **mic off** during playback (kills the canvas loop); close other tabs; AC power.
- **Low-risk code fixes (not yet applied):** guard redundant WaveShaper rebuilds; set canvas size once; hoist the per-frame buffer.

## 8. 🔎 BPM / time-stretch answer
- There is **no time-stretch/warp** anywhere. `matchTempo` moves the project clock to a library song's BPM; `setPitchShift` is varispeed (pitch+tempo together). Layering only stays in sync at a **shared BPM**.

## 9. ✅ `removeStem` — unload a loaded loop/sample (NEW feature, commit `64d6724`)
- **What:** unload a loaded synth/drum loop (or drag-dropped sample) and revert the pad to its synth. Targets by **stem** (`'drums'/'synth'/'bass'/'vocals'`), **channel** (`'kick'/'snare'/'hihat'/'clap'`), or **`'all'`**.
- **Files:** `library.js` (`removeStem` + `_unloadChannel`, reusing `resetChannelToSynth`), `api.js` (exposed in `buildApi`), `llm.js` (classifier routes "remove/unload/take off … synth/drums/…" → functional; documented in `librarySection`), `tests/06` (routing assertions).
- **Use:** voice/chat "remove the synth/drums/bass/vocals/kick…/everything", editor `removeStem('synth')`, or right-click a pad (already worked).
- **Checks:** all 7 suites pass; `node --check` clean.

## 10. ✅ `make808` — 808 / bassy kick mode (NEW feature, commit `64d6724`)
- **What:** reshapes the kick MembraneSynth into a long, deep 808-style sub boom (longer decay/release, deeper pitch sweep, +8 dB sub EQ on the kick). **Fully reversible** — `make808(false)` restores the exact pre-808 values (snapshotted on enable). Touches only kick synth params + the kick's `eq.low` Signal; no chain rewiring, no trigger-site/scheduling changes; other instruments untouched.
- **Files:** `audio.js` (`make808` + state), `api.js` (`buildApi`), `llm.js` (classifier routes "808"/"bassy"/"bassier" → functional; documented in `STE_SYSTEM_PROMPT`), `tests/06` (routing assertions).
- **Use:** voice/chat "make it more like an 808" / "make the kick bassy" / "normal kick", or editor `make808(true)` / `make808(false)`.
- **Checks:** all 7 suites pass; `node --check` clean. NOT ear-verified yet (tune the values in `audio.js make808` if too much/little).

## 11. ✅ `bakePatternToTimeline` — sequencer pattern → timeline/playlist (NEW feature, commit `64d6724`)
- **What:** materializes the 16-step Sequencer pattern onto the main timeline as editable hits, so the sequenced beat plays with ▶ (the inverse of `quantizeChannelToPattern`). The 1-bar grid is repeated across the 8-bar loop. Positions use the **reference-120 frame** (step=0.125s, bar=2s, 8 bars) — the correct fix for the v0.8.1 `renderPatternAsHits` BPM bug. Replaces hits only on channels with a non-empty pattern; **skips loaded loop-stems** (`isClip`) so it never clobbers a song loop; one undo step.
- **Files:** `sequencer.js` (`bakePatternToTimeline`), `api.js` (`buildApi`), `llm.js` (`"bake"` added to FUNCTIONAL_KEYWORDS + documented in `STE_SYSTEM_PROMPT`), `index.html` (↧ BAKE TO TIMELINE button in the Sequencer toolbar), new test `tests/07_bake_pattern.js` + routing assertions in `tests/06`.
- **Use:** the **↧ BAKE TO TIMELINE** button (Sequencer tab), voice/chat "bake the pattern" / "bring the pattern into the playlist", or editor `bakePatternToTimeline()`.
- **Checks:** all **8** suites pass (07 verifies exact timing: 4-on-floor → 32 hits at 0/0.5/1.0/1.5… across 8 bars, empty patterns skipped, loop-stem guard); `node --check` clean.

---

## Infra actions this session (no code)
- Restarted the Flask backend several times (health `{"status":"ok","version":"tier2"}` on `127.0.0.1:5000`, consulting `jarvis-rules-frontend.pl`). Note the `localhost`→IPv6 gotcha: use `127.0.0.1`.
- Killed the stray `:8000` static server when asked to free the PC.

## Open / not done
- Ear-verify: clap v3, make808, the FX `softer`/`punchier` deltas, and the bake/808/removeStem beats live.
- Live mic/audio rehearsal of the rewritten demo script (yours).
- Apply the low-risk glitch fixes (optional, post-rehearsal).
- The live mic/audio pass + rehearsal (yours).

---

# ===== NEW SESSION (2026-06-01, demo day) =====

## 12. ✅ `nudgeClip` — move a loaded clip in time to align overlapping stems (NEW feature)
- **What:** shifts a loaded clip's single trigger earlier(−)/later(+) within the loop so clips from different songs can be lined up **by ear**. `deltaSec` is timeline-seconds at ref-120 (0.5 = one beat, 0.125 = one 16th). No-ops on synth pads / pads with no clip; preserves velocity; one undo step per nudge. Reuses the existing battle-tested `moveHit` (clamp → pushUndo → makeHit → renderAllMarkers reflows the waveform → scheduleAllHits reschedules live → emitCode).
- **UI / control:** new **"Align Clips"** panel (left rail) with ◀/▶ per pad; **`[` / `]`** keys nudge the focused channel (or the first loaded clip if none focused); editor/LLM `nudgeClip(ch, deltaSec)`. Buttons `this.blur()` so Space still toggles play.
- **Files:** `api.js` (`nudgeClip` standalone + `buildApi` wrapper), `index.html` (Align Clips panel), `styles.css` (`.nudge-row` / `.nudge-btn`), `main.js` (`[`/`]` in the keydown switch), new test `tests/08_nudge_clip.js` (20 assertions: move, velocity-preserve, clamp both edges, no-op when pinned, guards for non-clip/empty/missing source).
- **Built via 2 read-only verification workflows:** (a) confirmed the loop model — cycle = **1920/BPM s**, `Tone.Player` loop=false (trailing silence), clip longer than cycle is hard-choked, `setBpm` only changes the retrigger interval (native-rate playback); (b) scoped the feature, found `moveHit` already exists + wired to timeline drag.
- **Checks:** all **9** suites pass; `node --check` clean; frontend serves 200. **NOT yet live-verified in the browser.**

## 13. ✅ 3-song demo library — Flashing Lights / Creepin' / Thriller
- **Added** to `library/index.json`: `flashing_lights` (synth → `other.mp3`, ~19s), `creepin` (acapella → `vocals.mp3`, ~29s), `thriller` (instrumental → `other.mp3`, ~5s). Commands: "use the synth from flashing lights" / "use the acapella from creepin" / "use the instrumental from thriller".
- **All three `bpm: 64.0`** — deliberate: loop cycle = 1920/64 = **30 s ≥ the longest clip (29 s)**, so none truncates regardless of load order (last-loaded clip sets project BPM). 64 BPM is only the re-sync window; clips play at native speed.
- **Caveat (carried):** native tempo + different keys → a **loose layered collage** that restarts together each cycle, not a beat/key-locked mashup. Short clips have trailing silence (Thriller ≈5 s sound + ~25 s silence). Tighter feel = higher BPM but truncates the acapella tail (by-ear call).

## 14. 📝 `frontend/DEMO_RUNSHEET.md` (new) — action-only presenter run-sheet
- Paper framing stripped; every step = **PRESS / COMMAND / EXPECT / SAY**, plus a **Step 0** opening. EXPECT lines are the verification spec for catching where the app behaves differently. (PDF generated for phone; PDFs left untracked.)

## Infra / housekeeping this session
- Backend (`127.0.0.1:5000`, tier2) + static server (`:8000`) restarted and left running.
- Scratch utils (untracked by `_`-prefix convention): `frontend/scripts/_md_to_html.py` (md→PDF via headless Edge), `_trim_loop.py` (ffmpeg 8-bar loop trimmer).

## 15. ✅ Wow mashup build — key/BPM-verified, tempo-locked (all `atempo`, NO pitch-shift)
- **Research (workflows):** verified key+BPM for all songs. **Discovery:** *The Less I Know The Better*, *Love Lockdown*, and *Creepin'* are ALL **C# minor (Camelot 12A)** — so they lock with zero pitch-shift. Tempo-matched the cluster to **117 BPM** via `atempo` (pitch-preserving): Love Lockdown 120→117 (0.975), Creepin 98→117 (1.1939, +19% — **ear-check**), Thriller 118→117 (0.9915, key 1A wheel-adjacent); *Less I Know* kept pristine at native 117. This is the **C# minor triple-lock** centerpiece (a real in-key mashup, not the old loose collage).
- **Loop mechanics confirmed (workflow):** cycle = **1920/BPM s**, `Tone.Player` loop=false (trailing silence), clip longer than cycle is hard-choked, `setBpm` only changes the retrigger interval (native-rate playback).

## 16. ✅ 4 more songs added (Sunshine, TDCAU, + the 12A cluster files)
- **Sunshine of Your Love** (Cream) — D major/10B, instrumental → `other.mp3`, atempo'd to 117. **TDCAU** (MJ, *They Don't Care About Us*) — D minor/7A, vocal → `vocals.mp3`, atempo'd to **91** to lock with Good Morning drums. **Per user: NO pitch-shift** → neither key-locks with the C#m cluster (Sunshine 2 steps off; TDCAU a semitone off) — used as **solo/transition** moments, not stacked on the bed.
- Folder `they_don't_care_about_us` renamed → `they_dont_care_about_us` (apostrophe-free). All 8 songs validated in `index.json`.

## 17. ✅ NEW `full` stem — "play the whole song" + Good Morning recognition open
- Wired a **`full`** stem: `library.js` (STEM_ALIASES `full`/`whole`/`song`, VALID_STEMS, removeStem) + `llm.js` (remove-regex `full|whole`, librarySection doc). Now **"play the full song from `<song>`"** → `loadSongStem(id,'full')` loads `<id>/full.mp3`; **"remove the full song"** unloads it. Routing verified (no false positives); all **9 suites pass**, `node --check` clean.
- `good_morning/full.mp3` = first **21.099s** (8 bars @91, trimmed from 0:00) of the master, for the "you know this song" open. Source master backed up in `_work/wow_orig/`.

## 18. 📝 DEMO_RUNSHEET Part C rewritten — the new arc
- **Order:** Good Morning (full) → its drums → *They Don't Care About Us* vocal (locks at 91) → *Sunshine of Your Love* (117, a tempo SWITCH not a layer). C#m triple-lock documented as the alternative tight-mashup centerpiece. Tempo map added (91 group vs 117 group — never mix).
- **Originals backed up:** `frontend/library/_work/wow_orig/` (untracked). Every processing step is `atempo` (tempo only) — zero pitch-shift, per user constraint.
