# Frontend (`frontend/`)

Plain JS drum machine. No build step, no ES modules — every file is a `<script>` tag
sharing global scope. Load order is fixed and dependency-driven; see the comment block
at the bottom of `index.html` before reordering or adding a script.

## Backend / LLM wiring (`config.js`, `llm.js`)

Two command paths, chosen by `classifyCommand()` in `llm.js`:

- **Functional** → always direct Gemini. URL from `geminiUrl()` (`config.js`), model `GEMINI_MODEL`.
- **Subjective** → routed by the `USE_LOCAL_BACKEND` flag (`config.js`). When true, POSTs to
  the Flask backend at `LOGIC_LM_URL` (`config.js`); when false, direct Gemini.

Never hardcode either URL elsewhere — reference these constants.

## API key (`config.js`)

Gemini key lives in `sessionStorage` under `'GEMINI_API_KEY'` only — never persisted to disk,
never committed. Read/prompt via `ensureApiKey()`; build request URLs via `geminiUrl()`.

## Module ownership

- `state.js` — globals, `TRACKS`, `COLORS`, `projectState`, `hitLog`, shared utils (`clamp`, `volumeToGain`, `hitT/hitV/makeHit`).
- `audio.js` — Tone.js synths, FX chain, master bus, mic, waveform, onset detection.
- `plugins.js` — simulated plugin stubs (ValhallaRoom/FabFilter Pro-C/Decapitator/EQ Eight) + `pluginSetParam`.
- `plugin-memory.js` — STE param discovery memory (`pluginMemory`), persisted in `sessionStorage`.
- `api.js` — high-level effect API + the `buildApi()`/`executeCode()` sandbox all LLM/editor code runs through.
- `transport.js` — record/play/clear, hit scheduling, timeline, playhead, focus.
- `sequencer.js` — 16-step pattern grid + hit quantization.
- `history.js` — snapshot undo/redo (`pushUndo`, `startBatch`/`endBatch`, `_applyState`).
- `samples.js` — per-channel synth-or-loaded-sample source (drag-drop WAV/MP3/OGG).
- `ui.js` — voice log, tabs, toast, trace/memory renderers.
- `export.js` — offline render → 16-bit WAV.
- `project.js` — save/load JSON (reuses `_applyState`).
- `llm.js` — classifier + STE/subjective routing & prompts.
- `main.js` — init + keyboard shortcuts (loads last).

## Use this, not that

- LLM and new code: **`pluginSetParam(ch, pluginType, param, val)`** (`plugins.js`), NOT the legacy
  `setEQ`/`setReverb`/`setCompressor`/`setDistortion`/`setSaturation` setters in `api.js`.
- Legacy setters still work (sliders/editor use them) but write a different param space to the same
  Tone nodes — mixing them with `pluginSetParam` in one session silently diverges state. Avoid mixing.

## Tone.js gotchas

- `Tone.start()` is fire-and-forget — never `await` it. Under Chrome autoplay policy the promise
  never resolves until a user gesture, which would hang init.
- Set Signal-backed params (`.wet`, `.dampening`, `.frequency`, etc.) via `.value =` AFTER construction.
  Constructor options for `wet`/etc. are silently dropped while the AudioContext is suspended.
- Assign through `.value`, never overwrite the Signal object itself (`node.x = 5` destroys the Signal).
- Musical hit positions derive from `Tone.Transport.ticks` at reference BPM 120, not `Transport.seconds`,
  so timeline positions stay fixed across playback BPM. `hitLog` entries are `{t, v}` objects.
