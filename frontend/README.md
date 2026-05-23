# Jarvis — Browser-Based NLP Drum Machine

**Current version:** v0.8.17 (May 2026)
**Status:** Active development. Course deliverable for METU CENG7811 Applied NLP; product candidate for ODTÜ70 university endowment fund.
**Stack:** Pure HTML/CSS/JavaScript (no build step, no module system) + Tone.js 14.8.49 + Gemini API.
**Run:** Serve the folder with any HTTP server (e.g. `python -m http.server 8000`) and open `index.html`. File:// protocol won't work (CORS, MediaDevices).

---

## What Jarvis is

A browser app that takes beatboxed audio AND natural-language commands (text or voice) and produces a drum loop. The user beatboxes; an audio-detection pipeline picks up kick/snare/hihat/clap hits and logs them on a timeline. The user then types or says things like *"make the kick darker"* or *"add a clap on beat 3"* and an LLM translates that into either functional code calls (parameter changes on emulated DAW plugins) or hit-list edits.

The novel research contribution is the **STE (Structured Tool Exploration) retry loop**: the LLM doesn't know plugin parameter names a priori. It tries `setReverbParam('vintageVerb', 'damping', 50)`, learns from error messages that the actual param is named `Dampening`, and retries. Successful discoveries are cached in `plugin-memory.js`. A separate "subjective" path handles descriptor commands like *"darker"* by mapping to multi-parameter plugin tweaks.

---

## Architecture at a glance

**No modules.** All JS files are loaded as classic `<script>` tags from `index.html`. Top-level `let`/`const` declarations land in the global lexical scope (NOT `window`) and are shared across files via that scope. Load order matters and is enforced by the script tag order in `index.html`.

**Two playback engines share Tone.Transport:**
- `hitLog` — free-time hits scheduled individually (`Tone.Transport.schedule`)
- `pattern` — 16-step sequencer per channel (`Tone.Sequence`)
Both can play simultaneously. The transport runs at the user-selected BPM but `hitLog` entries are stored in **musical-seconds-at-reference-BPM-120** and scheduled via tick-syntax (`"384i"`), so a hit added at BPM 120 stays at the same musical position when playback shifts to BPM 200.

**Per-channel audio chain:**
```
synth/sampler → EQ3 → Filter → Compressor → Distortion → Freeverb → Gain → masterBusIn
```
Where `masterBusIn` is a Tone.Compressor (glue comp) feeding a Tone.Limiter feeding `Tone.Destination`.

**Plugin system (`plugins.js`):** Each channel has 4 emulated-DAW-plugin stubs — `reverb` (ValhallaRoom), `compressor` (FabFilter Pro-C), `saturation` (Decapitator), `eq` (Ableton EQ Eight). Each is a PluginStub with `_values` and `_applyToTone(name, value)`. `pluginSetParam(ch, type, name, val)` is the LLM's primary tool. Unknown param names throw with a hint listing valid params — the STE retry consumes that hint.

**LLM routing (`llm.js`):** A keyword classifier dispatches each user command to either `processFunctionalCmd` (STE plugin path, used for explicit "set reverb mix to 30") or `processSubjectiveCmd` (descriptor path, used for "make it warmer"). Default route is subjective when no keywords match.

---

## File map

```
index.html         — UI shell + script load order. CSS via styles.css.
styles.css         — All styling. Variables under :root.

state.js           — Globals, constants, projectState, helpers (hitT/hitV/makeHit, clamp, volumeToGain).
config.js          — Gemini API key prompt + localStorage management.
plugin-memory.js   — In-session cache: plugin name → successful param mappings.
plugins.js         — PluginStub class + ValhallaRoom/FabFilterProC/Decapitator/AbletonEQ8 implementations. pluginSetParam is the public API.

audio.js           — Tone.js init, synth construction, FX chain wiring, master bus, MediaStream input, energy-based hit detection per channel.
samples.js         — Drag-and-drop sample loading per channel. triggerChannel routes scheduled hits to player (if loaded) or returns false (fall through to synth).
history.js         — Snapshot-based undo/redo (50-deep stacks, batch mode for LLM commands).
api.js             — buildApi(): the function bag passed to executeCode for LLM-emitted code. Also master FX setters and getProjectState.

transport.js       — Recording state machine, hit scheduling, playhead RAF loop, hit-marker DOM rendering, drag-to-move/drag-to-velocity, selection set, tap tempo, visual metronome.
sequencer.js       — 16-step pattern playback (Tone.Sequence), pattern→hits and hits→pattern quantize, hit-position snap (quantizeHits/quantizeAllHits).

ui.js              — Misc UI helpers, plugin-memory display.
live-code.js       — The live-code panel (textarea → executeCode).
llm.js             — Gemini API call, prompt construction, STE retry loop, classifier, sendCmd / routeCmd.
export.js          — Tone.Offline render → 16-bit PCM WAV download. Mirrors live FX chain inside offline context.
project.js         — Save/load project as JSON. Uses _applyState from history.js for the restore path.
main.js            — Init, keyboard shortcuts, master panel toggle, top-level event wiring.
```

**Load order (set in index.html):**
state → config → plugin-memory → plugins → audio → samples → history → api → transport → sequencer → ui → live-code → llm → export → project → main

`main.js` MUST be last (calls init).

---

## Key invariants

These rules must not be violated when changing code; downstream behavior depends on them.

1. **Hit schema:** `hitLog[type]` is `[{t, v}, ...]`. Always use `hitT(h)` and `hitV(h)` helpers when reading; always use `makeHit(t, v)` when writing. Bare-number entries from older sessions are tolerated by the helpers but should be normalized on next write.

2. **Schedule in tick-syntax at reference 120 BPM.** Never `Tone.Transport.schedule(cb, t_seconds)` — always `` `${Math.round(t * 384)}i` ``. The number 384 comes from `PPQ (192) * referenceBPM (120) / 60`. This is what makes BPM changes feel musical.

3. **Time stored in `hitLog` is musical-seconds-at-120**, not wall-clock. Same with `recordStart` re-anchoring on stopPlayback.

4. **Don't `Tone.Transport.cancel()`.** That kills the pattern Sequence too. Use `clearScheduledHits()` which only removes its own scheduled IDs.

5. **Distortion.wet must be set explicitly to 1 after construction.** Tone 14.x silently ignores the `wet` constructor option when the AudioContext is suspended. clearSession was previously resetting it to 0 — that bug is fixed but the pattern is fragile.

6. **ValhallaRoom dampening writes `.value`**, not the raw number. In Tone 14.x, Freeverb.dampening is a Signal; assigning a number replaces the Signal object and breaks the param permanently.

7. **Every user-facing destructive edit calls `pushUndo()` BEFORE mutating.** LLM commands and the live-code RUN button wrap in `startBatch()`/`endBatch()` instead (single snapshot per command).

8. **Plugin param changes go through `pluginSetParam`**, not direct node mutation. That path keeps `_values`, `projectState.plugins`, and `pluginMemory` in sync.

9. **`createFxChain` terminates at `masterBusIn`**, never directly at `Tone.Destination`. The master bus must exist before any channel chain is built (initSynths enforces this order).

10. **Synth voicing arguments:** `MembraneSynth.triggerAttackRelease(note, duration, time, velocity)` (4 args). `NoiseSynth` and `MetalSynth` use `(duration, time, velocity)` (3 args, no note). Keep these aligned across `transport.js triggerSynthAt`, `audio.js triggerDrum`, and `export.js`.

---

## Recent versions

Detailed catalog: see `HANDOFF_v0.8.17.md` (which links back to `HANDOFF_v0.8.16.md` for items before this version).

| Version | One-line summary |
|---|---|
| v0.8.17 | Four bug fixes: live-trigger velocity passthrough, master FX in undo/save-load, slider-spam removed. Node.js test coverage (79 assertions). Song-library scaffolding (`scripts/prepare_song.py` + `library.js`) introduced; not yet wired into runtime |
| v0.8.16 | Tap tempo, visual metronome, master FX UI popover, sample channels in WAV export |
| v0.8.15 | Master FX chain (glue comp + brickwall limiter), shift+click selection + Delete key |
| v0.8.14 | Save/load project as JSON (Ctrl+S) |
| v0.8.13 | WAV export via Tone.Offline + 16-bit PCM encoder |
| v0.8.12 | Per-hit velocity. `hitLog` schema migration to `[{t, v}, ...]`. Drag vertical on marker = velocity |
| v0.8.11 | Drag hits horizontally to reposition (axis-locked) |
| v0.8.10 | Snap hits to grid (1/4, 1/8, 1/16, 1/32). Distinct from existing "hits→pattern" fold |
| v0.8.9 | Undo/redo (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y). Snapshot-based with batching |
| v0.8.8 | Three latent-bug fixes: stopPlayback re-anchor ticks/384, clearSession distortion wet=1, ValhallaRoom dampening writes .value |
| v0.8.7 | Distortion wet explicit set after construction (fix for stuck-dry distortion) |
| v0.8.6 | BPM-aware playhead via ticks/384, reference-BPM-120 storage convention |
| v0.8.5 | Master pause/resume via recordingPaused flag |
| v0.8.4 | Sweep stops on pause (was running forever) |
| v0.8.3 | Recording timer re-anchor after pause |
| v0.8.2 | AudioContext autoplay-policy fix (fire-and-forget Tone.start()) |
| v0.8.1 | Tick-syntax scheduling instead of seconds |
| v0.8.0 | 12-module refactor from 2552-line monolith |

---

## Known limitations

- **Sample save/load.** Project JSON does NOT include the audio bytes of drag-dropped samples. On load, sample channels revert to synth mode. Fix would require base64-embedding the AudioBuffer (~80 KB per second of audio); not yet implemented.
- **Pattern-bake to WAV export.** The WAV export renders the free-time `hitLog` only. Active sequencer patterns are not included in the export. Workaround: bake the pattern into hits first (no UI for this yet).
- **Mic-detected velocity.** Live beatboxed hits are stored with `v=1.0` regardless of how hard the user hit. Deriving velocity from peak detection energy is a 15-line change in `audio.js triggerDrum` but not yet done.
- **Volume/BPM slider drags don't push undo snapshots.** A 60-tick drag would create 60 snapshots and blow the stack. Coalescing needed before this is safe to enable.
- **Click-empty-space-on-timeline doesn't deselect.** Plain click on empty area just adds a hit. Cleaner DAW UX would deselect first.
- **Tone.Offline export of sample channels** (v0.8.16) is structurally sound and tested in isolation but not yet verified end-to-end in a real session. May fail if the AudioBuffer isn't replayable across audio contexts in some browsers.

---

## What's NOT in scope

- **Real synths/instruments (bass, lead, keys, pads).** This is a v0.9 architectural pivot: `hitLog` would become note-aware (`{t, pitch, velocity, duration}`), channel-type system, per-track piano roll, etc. Out of scope through June 2026 presentation. The drum-machine focus is the demo angle.
- **Multi-bar patterns.** Currently fixed at 1 bar × 16 steps.
- **Per-channel pitch/tune knob.** Step toward instruments; deferred.
- **Master bus EQ.** Only comp + limiter on master right now.

---

## User context (carried across chats)

The user (Nah) is the developer. METU master's student; deadline is presentation in early June 2026. Working with a partner on the subjective/Logic-LM path; the user owns the STE/functional path. Communication style preference: conversational, observational, names patterns without lecturing, asks a focused question at the end rather than bullet-point commands. Treats aesthetic and personal projects as legitimate — not a distraction. Frames things as trade-offs and genuine questions.

The eval rig in `jarvis-eval/` (not in this folder) uses a **frozen v0.7 snapshot** for paper reproducibility — never update with v0.8.x files.

---

## How to extend

When adding a feature:

1. **Read this file and `HANDOFF_v0.8.16.md` first.** They contain decisions and gotchas not visible in code.
2. **Run the syntax check:** `for f in *.js; do node --check "$f"; done`. All files should pass.
3. **Respect the load order** in `index.html`. Anything that depends on `pushUndo`, `_applyState`, etc. must load after `history.js`.
4. **Hooks for undo:** call `pushUndo()` for direct user edits, wrap in `startBatch()`/`endBatch()` for LLM/RUN edits.
5. **Plugin parameter additions:** add to the relevant PluginStub's `_values` AND `_applyToTone` AND param description in the STE prompt (`STE_SYSTEM_PROMPT` in `llm.js`).
6. **API additions for LLM:** add to `buildApi()` in `api.js` AND mention in `JARVIS_SYSTEM_PROMPT` in `llm.js`.
7. **Tone-node param writes** must always write `.value` for Param/Signal-typed props (e.g. `node.frequency.value`, not `node.frequency`). Only the plain numeric props (`distortion.distortion`, `compressor.knee`) take raw numbers.
8. **Bump the version** in `index.html` (`<title>` and `<div class="version">`) when shipping anything user-visible.

---

## Repomix usage tips

This README is intended to bubble to the top of the Repomix bundle, giving the consuming AI the orientation it needs before reading code. For best results:

- Use Markdown format: `repomix --style markdown` (more LLM-friendly than the default XML).
- If you want the handoff doc to ALSO appear prominently, point Repomix at it with `--instruction-file-path HANDOFF_v0.8.16.md` — Repomix natively supports a custom instruction file that gets prepended to the output.
- The `.repomixignore` file in repo root (if you add one) should exclude `jarvis-eval/`, `node_modules/`, and any `*.wav` / `*.json` test outputs.