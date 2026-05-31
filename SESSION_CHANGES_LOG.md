# Session Change Log (for end-of-session review)

> Running log of everything changed/done this chat. Newest sections at the bottom.
> Status legend: ✅ committed+pushed · 📝 uncommitted (in working tree) · 🔎 analysis/no code · 🧠 memory.

---

## Git state at last update
- **Committed + pushed this session:** `ec13a4c`, `9b4eb83` (merge), `8b5a2b4`.
- **Uncommitted (working tree):** `frontend/api.js`, `frontend/audio.js`, `frontend/library.js`, `frontend/llm.js`, `frontend/sequencer.js`, `frontend/index.html`, `frontend/tests/06_song_pitch_routing.js`, and new files `frontend/DEMO_SCRIPT.md`, `frontend/tests/07_bake_pattern.js`, `SESSION_CHANGES_LOG.md`.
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

## 6. 📝 `frontend/DEMO_SCRIPT.md` (new) — full presenter script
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

## 9. 📝 `removeStem` — unload a loaded loop/sample (NEW feature)
- **What:** unload a loaded synth/drum loop (or drag-dropped sample) and revert the pad to its synth. Targets by **stem** (`'drums'/'synth'/'bass'/'vocals'`), **channel** (`'kick'/'snare'/'hihat'/'clap'`), or **`'all'`**.
- **Files:** `library.js` (`removeStem` + `_unloadChannel`, reusing `resetChannelToSynth`), `api.js` (exposed in `buildApi`), `llm.js` (classifier routes "remove/unload/take off … synth/drums/…" → functional; documented in `librarySection`), `tests/06` (routing assertions).
- **Use:** voice/chat "remove the synth/drums/bass/vocals/kick…/everything", editor `removeStem('synth')`, or right-click a pad (already worked).
- **Checks:** all 7 suites pass; `node --check` clean.

## 10. 📝 `make808` — 808 / bassy kick mode (NEW feature)
- **What:** reshapes the kick MembraneSynth into a long, deep 808-style sub boom (longer decay/release, deeper pitch sweep, +8 dB sub EQ on the kick). **Fully reversible** — `make808(false)` restores the exact pre-808 values (snapshotted on enable). Touches only kick synth params + the kick's `eq.low` Signal; no chain rewiring, no trigger-site/scheduling changes; other instruments untouched.
- **Files:** `audio.js` (`make808` + state), `api.js` (`buildApi`), `llm.js` (classifier routes "808"/"bassy"/"bassier" → functional; documented in `STE_SYSTEM_PROMPT`), `tests/06` (routing assertions).
- **Use:** voice/chat "make it more like an 808" / "make the kick bassy" / "normal kick", or editor `make808(true)` / `make808(false)`.
- **Checks:** all 7 suites pass; `node --check` clean. NOT ear-verified yet (tune the values in `audio.js make808` if too much/little).

## 11. 📝 `bakePatternToTimeline` — sequencer pattern → timeline/playlist (NEW feature)
- **What:** materializes the 16-step Sequencer pattern onto the main timeline as editable hits, so the sequenced beat plays with ▶ (the inverse of `quantizeChannelToPattern`). The 1-bar grid is repeated across the 8-bar loop. Positions use the **reference-120 frame** (step=0.125s, bar=2s, 8 bars) — the correct fix for the v0.8.1 `renderPatternAsHits` BPM bug. Replaces hits only on channels with a non-empty pattern; **skips loaded loop-stems** (`isClip`) so it never clobbers a song loop; one undo step.
- **Files:** `sequencer.js` (`bakePatternToTimeline`), `api.js` (`buildApi`), `llm.js` (`"bake"` added to FUNCTIONAL_KEYWORDS + documented in `STE_SYSTEM_PROMPT`), `index.html` (↧ BAKE TO TIMELINE button in the Sequencer toolbar), new test `tests/07_bake_pattern.js` + routing assertions in `tests/06`.
- **Use:** the **↧ BAKE TO TIMELINE** button (Sequencer tab), voice/chat "bake the pattern" / "bring the pattern into the playlist", or editor `bakePatternToTimeline()`.
- **Checks:** all **8** suites pass (07 verifies exact timing: 4-on-floor → 32 hits at 0/0.5/1.0/1.5… across 8 bars, empty patterns skipped, loop-stem guard); `node --check` clean.

---

## Infra actions this session (no code)
- Restarted the Flask backend several times (health `{"status":"ok","version":"tier2"}` on `127.0.0.1:5000`, consulting `jarvis-rules-frontend.pl`). Note the `localhost`→IPv6 gotcha: use `127.0.0.1`.
- Killed the stray `:8000` static server when asked to free the PC.

## Open / not done
- Commit the uncommitted work (DEMO_SCRIPT.md, removeStem, make808).
- Ear-verify: clap v3, make808, the FX `softer`/`punchier` deltas.
- Apply the low-risk glitch fixes (optional, post-rehearsal).
- The live mic/audio pass + rehearsal (yours).
