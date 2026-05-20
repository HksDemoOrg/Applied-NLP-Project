# Jarvis STE Eval Runner

Node.js eval rig for the CENG7811 paper. Runs the same v0.7 production code
that powers the browser demo, in a Node vm context with shimmed DOM/Tone.

## Setup

```bash
cd jarvis-eval
node --version  # need v18+ for native fetch
export GEMINI_API_KEY=...
```

No npm install needed — the rig uses only Node built-ins.

## Quick smoke test (no API calls)

```bash
node smoke-test.js
node integration-test.js
```

These verify the bundle loads, plugin stubs work, and the sparse-mode
failure-tracking patch is active. Useful before burning API quota.

## Full eval — all 5 conditions

```bash
GEMINI_API_KEY=... ./run_all.sh
```

Output goes to `results/run-<timestamp>/` as 5 `.jsonl` files. Then:

```bash
node compare_results.js results/run-<timestamp>
```

prints the headline table and key comparisons.

For a quick test run with 2 sessions per condition (~10 commands × 5 conditions
= ~50 commands, 1–2 minutes):

```bash
./run_all.sh 2
```

## The 5 conditions

| # | Discovery | Memory | Path     | What it isolates |
|---|-----------|--------|----------|---|
| 1 | verbose   | on     | STE      | Full system. Errors leak schema, memory accumulates. |
| 2 | verbose   | off    | STE      | Pure error-recovery without persistent memory. |
| 3 | sparse    | on     | STE      | Memory's contribution when errors don't help. |
| 4 | sparse    | off    | STE      | Floor: retry without any signal source. |
| 5 | n/a       | n/a    | LLM-only | One-shot Gemini, same prompt, no retry, no memory. |

The headline ablation: **(2 vs 1)** and **(4 vs 3)** show memory's contribution
in each discovery mode. **(1 vs 3)** vs **(2 vs 4)** shows whether sparse+memory
recovers verbose-with-help performance — the convergence story.

## Run one condition manually

```bash
node run_eval.js --condition ste --discovery sparse --memory on \
  --max-sessions 10 --out results/c3.jsonl
```

Flags:
- `--condition` — `ste` or `baseline`
- `--discovery` — `verbose` or `sparse` (STE only)
- `--memory` — `on` or `off` (STE only)
- `--max-sessions N` — default = all 10 sessions
- `--rate-limit-ms N` — sleep between commands (default 250)
- `--src <path>` — production JS source dir (default `./src`)
- `--out <path>` — required, JSONL output

## Dataset structure

`dataset.js` defines 10 sessions × 5 commands = 50 unique commands, plugin-clustered
within each session so plugin memory has clear within-session opportunities to help.
Memory resets between sessions (the runner calls `_resetState()`).

| Session | Theme |
|---------|-------|
| 1–2 | Reverb (kick+snare, then clap+hihat) |
| 3–4 | Compressor |
| 5–6 | Saturation |
| 7–8 | EQ |
| 9   | Reverb + compressor mixed |
| 10  | Saturation + EQ mixed |

Each command has a `cmd` string and a `calls` array of expected
`pluginSetParam(channel, plugin, param, value)` ground truth, plus per-call
`default` values for direction-aware value scoring.

## Output format

Each `.jsonl` file:
- Line 1: `{type: 'meta', condition, discovery, memory, ...}`
- Lines 2..N-1: per-command results (one per command)
  - `{type: 'result', cmd, ok, attempts, sigJaccard, sigExact, valueExact, valueDir, valueMag, code, predCalls, gtCalls, session, position, ...}`
- Last line: `{type: 'summary', overall: {...}, byPosition: [...]}`

## Patches applied to production source

Two fixes baked into `src/` versus the originals (apply these to the demo
codebase too):

1. **Sparse-mode failure tracking** (`plugin-memory.js` + `llm.js`):
   `harvestSchemaFromError` returns null in sparse mode (no list to extract),
   which previously meant `recordFailure` never fired even though the
   `[PluginName]` prefix was still in the error. Added `extractPluginFromError`
   helper, both code paths in `llm.js` use it as a fallback. Strengthens the
   memory contribution in sparse mode.

2. No other changes — the production STE loop, plugin memory, prompts, and
   classifier are untouched.

## Architecture notes

- `eval-shims.js` — browser globals (document, window, sessionStorage, Tone)
  plus stubs for the few cross-file UI functions that production
  transport.js / ui.js export. The Tone shim is a recursive Proxy that
  responds to any property access without doing anything.
- `eval-loader.js` — concatenates shims + production source into one big
  string, runs in a `vm.runInContext` so all top-level `let`/`const`
  declarations share one script scope (matching browser `<script>` semantics).
  A suffix block exposes the handles the runner needs.
- `run_eval.js` — main runner. Per session: `_resetState()`, then for each
  command await `processFunctionalCmd` (or `runBaselineCommand`), read
  `lastSteTrace` for attempt count and final code, score, write JSONL line.
- `score.js` — extracts `pluginSetParam` calls from the final successful
  code via regex, computes Jaccard over `(channel, plugin, param)` tuples,
  exact-signature match, and value direction/magnitude scores using the
  `default` field from ground truth.

## What this rig does NOT cover

- Subjective descriptors (Logic-LM path). That's the partner's territory —
  evaluate once Tier 1 lands and `processSubjectiveCmd` can route through it.
- Audio output. `_applyToTone` is a no-op in this rig; only the parameter
  state matters for scoring.
- Real Gemini reliability — runs depend on Gemini availability and rate limits.
  Default 250ms sleep keeps requests below 4 RPS.
