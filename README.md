# Jarvis — Natural Language Drum Machine Control

Jarvis turns natural-language production commands ("make the snare gritty",
"set kick reverb wet to 25") into concrete changes on a browser-based drum
machine. It pairs a large language model with a symbolic (Prolog) reasoner so
that subjective requests are resolved through an inspectable **Tier 1 → 2 → 3
cascade** rather than an opaque single LLM call, plus a **Structured Tool
Execution (STE)** path for precise functional control.

---

## Architecture

```
User command
     │
     ├─── Functional path (STE) ────────────────────────────────────────────────
     │    LLM generates pluginSetParam() calls → executed in sandbox →
     │    on failure: retry with error context (up to 3 attempts)
     │
     └─── Subjective path (3-tier) ──────────────────────────────────────────────
          Tier 1: Prolog rules   (known descriptors, e.g. "warmer", "brighter")
          Tier 2: LLM → Prolog  (novel descriptors, e.g. "hollow", "smooth")
          Tier 3: LLM fallback  (direct generation when Prolog fails)
```

Commands are classified in the browser (`classifyCommand()` in
`frontend/llm.js`) and routed down one of two paths:

- **Functional** (numbers / explicit parameters, e.g. _"set kick reverb wet to
  25"_) → always goes **direct to Gemini** in the browser via the STE retry
  loop, which guesses plugin parameter names and corrects itself from error
  messages.
- **Subjective** (descriptors, e.g. _"make the snare gritty"_) → routed by the
  `USE_LOCAL_BACKEND` flag in `frontend/config.js`:
  - **on** → POST to the Flask backend, which runs the 3-tier Prolog/Gemini
    cascade and returns a full decision **trace**.
  - **off** → direct Gemini.

The cascade trace (Tier 1 Prolog → Tier 2 LLM-coined rules validated by Prolog →
Tier 3 free-form LLM) is the project's headline visualization, rendered in the
**STE Trace** tab.

## Stack

- **Backend:** Python / Flask + `pyswip` (SWI-Prolog) + Gemini API
- **Frontend:** Plain JS, browser globals via `<script>` tags — no build step,
  no ES modules

---

## Prerequisites

```bash
node --version        # v18+ required (native fetch)
python3 --version     # 3.9+
swipl --version       # SWI-Prolog (https://www.swi-prolog.org)
```

Optional (for local model):

```bash
ollama list           # qwen2.5-coder:7b
```

---

## Backend Setup

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

Create `backend/api/.env`:

```
# Option A — Gemini (default)
GEMINI_API_KEY=your_key_here

# Option B — local Qwen via Ollama
LLM_PROVIDER=ollama
```

Start the server:

```bash
python api/server.py
# verify: curl http://localhost:5000/health
```

On Windows, prepend `C:\Program Files\swipl\bin` to `PATH` if `swipl` isn't
found.

> **Note — two backend files.** `server.py` is the demo backend (the 3-tier
> cascade + decision trace used by the frontend). `server_experiments.py` is an
> archived copy of the experiment-optimized backend used to produce the
> evaluation results below (adds a `/functional` STE endpoint, Ollama/Qwen
> support, and an extraction prompt). The frontend runs against `server.py`.

---

## Frontend

No build step required. Open `frontend/index.html` directly, or serve it
statically:

```bash
cd frontend && python -m http.server 8000   # open http://localhost:8000/index.html
```

Tests (plain Node, no runner): `node frontend/tests/<file>.js`.

From the repository root, run the browser regression test with Python 3 and Node 22 or newer:

```bash
npm ci
npx playwright install chromium
npm run test:browser
```

Playwright starts the static frontend, serves the pinned Tone.js dependency locally, and supplies two mock model replies. The test checks the retry feedback and resulting kick and snare settings without a Gemini key. GitHub Actions runs it on pushes and pull requests.

---

## Datasets

Both datasets live in `jarvis eval/`.

### Functional dataset (`dataset.js`)

100 natural-language plugin commands organized into 20 sessions of 5 commands each. Each command maps to one or more ground-truth `pluginSetParam(channel, plugin, param, value)` calls.

| Call complexity | Count |
| --------------- | ----- |
| Single-call     | 50    |
| Two-call        | 19    |
| Three-call      | 21    |
| Four-call       | 10    |

Sessions 1–10 cover basic parameters (Mix, Attack, Threshold) across the four plugin types (reverb, compressor, saturation, EQ). Sessions 11–20 cover advanced parameters (Size, HiCut, Depth, Lookahead, Q values, odd EQ bands).

Channels: `kick`, `snare`, `hihat`, `clap`.
Plugin types: `reverb`, `compressor`, `saturation`, `eq`.

### Subjective dataset (`subjective_dataset.js`)

100 natural-language affective commands organized into 20 sessions of 5.

| Split                                                | Sessions | Commands | Expected tier       |
| ---------------------------------------------------- | -------- | -------- | ------------------- |
| Known descriptors (e.g. "warmer", "brighter")        | 1–8      | 40       | Tier 1 (Prolog)     |
| Novel SocialFX descriptors (e.g. "hollow", "smooth") | 9–20     | 60       | Tier 2 (LLM→Prolog) |

Ground truth for known descriptors is derived from `backend/solver/jarvis-rules.pl`. Ground truth for novel descriptors is derived from SocialFX crowd-sourced perceptual medians. 13 commands are cross-validated against SocialFX listener data (9/9 directional match after alignment).

### Descriptor mappings (`data/descriptors/jarvis-descriptor-mappings.ts`)

Canonical mapping from natural-language descriptors to Prolog atoms. Reference when adding new descriptors to the system.

---

## Evaluation

See [`jarvis eval/HOW_TO_RUN.md`](jarvis%20eval/HOW_TO_RUN.md) for full instructions.

Quick start (Gemini):

```bash
cd "jarvis eval"
bash run_full_eval.sh
```

Quick start (Qwen/Ollama — memory disabled, see Gap 8 in GAPS.md):

```bash
cd "jarvis eval"
bash run_full_eval.sh --no-memory
```

Multiple trials for confidence intervals:

```bash
bash run_trials.sh 5 results/trials_gemini
bash run_trials.sh 5 results/trials_qwen -- --no-memory
```

---

## Project Structure

```
backend/
  api/
    server.py              # Demo backend — 3-tier pipeline + decision trace
    server_experiments.py  # Archived eval backend — adds /functional STE endpoint, Ollama/Qwen
    .env                   # API keys (not committed)
  solver/
    jarvis-rules.pl        # Prolog rules for known descriptors
  requirements.txt

frontend/
  index.html               # Entry point (open directly in browser)
  *.js                     # Plugin, channel, and UI logic
  tests/                   # Plain-Node test files

jarvis eval/
  dataset.js               # Functional dataset (100 commands)
  subjective_dataset.js    # Subjective dataset (100 commands)
  run_full_eval.sh         # Single full eval run (7 conditions)
  run_trials.sh            # Multiple trials for CIs
  run_path.js              # Single-path runner
  compare_dual_results.js  # Table 1 report
  compare_results.js       # Table 2 report
  compute_ci.js            # CI aggregation across trials
  HOW_TO_RUN.md            # Detailed eval instructions
  GAPS.md                  # Implementation gap log

data/
  descriptors/
    jarvis-descriptor-mappings.ts  # Descriptor → atom reference
```

---

## Changelog

### STE trace polish (current session)

Brings the functional/STE attempt cards up to the cascade's visual level.

- **Functional-path API errors are now classified and rendered like the
  cascade's.** Previously direct-Gemini errors were raw strings
  (`"API: …"` / `"Request: …"`) shown as plain grey text; the classified red
  box only existed on the backend path. Added in-browser classifiers
  (`classifyGeminiHttpError`, `classifyGeminiThrow` in `llm.js`) that map a
  Gemini failure to a `TIER_ERROR_LABEL` kind, and reused the cascade's
  `renderTierError` so both paths draw the identical red box.
  - `429 → rate_limit`, `503 → unavailable`, other 4xx/5xx → `api`,
    thrown `AbortError → timeout`, other throws → `network`.
- **AbortController timeout (30s) on the functional fetch** — it previously had
  none and would hang indefinitely; aborts now classify as `timeout`.
- **Verdict chips:** the `ATTEMPT n` header now shows a glowing green/red pill
  (`✓ SUCCESS` / `✗ FAILED`) mirroring the cascade's `tier-verdict`, instead of
  flat grey text.
- **Functional-path demo seam:** typing `demo fn rate`, `demo fn unavailable`,
  `demo fn api`, `demo fn timeout`, or `demo fn net` injects a realistic failure
  at the network boundary and runs the **real** classifier (the wire is skipped,
  so no quota is burned). `quota` is intentionally demoed on the cascade path
  only, where real classification can produce it.
- **New test:** `frontend/tests/05_functional_error_classifier.js` (17
  assertions over the classifiers, demo table, and routing premise).

Verified in a real browser (Playwright): all five `demo fn` triggers render the
correct label + red chip; a real invalid-key error flows through the production
classifier to `⚠ API ERROR`; a backend Tier-1 command renders a green chip with
no stray error box.

### Logic-LM cascade + API-error display (previous session, included in this push)

- **Logic-LM tier cascade trace + visualization** — backend emits a per-call
  Tier 1→2→3 `trace`; frontend renders the decision tree (coined atom, accepted
  / rejected rules, Prolog queries, from→to parameter changes).
- **Explicit API-error display on the cascade path** + classified red box.
- **Scripted demo seams (backend):** `glitchy` returns a canned Tier-2 proposal
  so the rejected-rule veto fires reliably; typed triggers
  `demo quota | ratelimit | timeout | unavailable` force a classified error on
  the next Gemini call with no quota burned.
- **Recording-restart timing fix** (rewind Transport on record start).
- **Beatbox focused-mode detection rework** — committed as WIP, unverified for
  the fast pattern.
- Recovered the v0.8.17 batch (master-FX undo/save, slider-spam fix, velocity
  fix), `.gitignore` fixes, and tracked the Node test suite + project commands.

---

## Outstanding work

### From this session's verification

- **Stray `Recording: ALL INSTRUMENTS` toast** overlaps the trace cards during
  automated driving. Not caused by the STE changes (pre-existing toast/overlay,
  possibly a focus/keyboard-shortcut artifact) — but if it can fire during a
  live demo it would sit on top of the trace panel. Investigate.
- **`demo fn` triggers require a key in `sessionStorage`** even though they
  never call the API — the key-gate in `processFunctionalCmd` runs before the
  demo short-circuit. Optional follow-up: let the demo trigger bypass the gate
  so it's truly no-setup.
- **Two regression checks were code-verified, not run** (no valid Gemini key in
  that session): a real functional Gemini _success_ chip (same shared render as
  the verified backend success), and the _execution-error-stays-plain-grey_ path
  (Job A). Worth confirming live with a real key.

### Known / deferred

- **The subjective-direct-Gemini "twin" path** (`processSubjectiveCmd`) still
  uses raw error strings. It only runs when `USE_LOCAL_BACKEND` is off, so it's
  dormant in the current demo config; bring it to parity with the functional
  classifier if that path is ever used.
- **Beatbox fast-pattern detection is unverified** (WIP commit). May need a
  rise-from-trailing-minimum onset rule rather than per-tick flux.
- **TEMP debug tooling must be removed before shipping** — the mic-level meter
  and `dumpMicTrace()` instrumentation in `frontend/audio.js`.
- **Gemini free-tier rate limit (20 req/min)** — rapid commands can hit `429`.
  Open decision: paid key vs. fewer calls.
- **ALL-mode drum band classification** (drum misclassification) remains the
  separate unsolved hard problem.
- **Untracked-file coherence gap:** `frontend/library/`, `frontend/scripts/`,
  `frontend/library.js`, `frontend/DEMO_SAFE_LIST.md`,
  `frontend/HANDOFF_v0.8.17.md` are present locally and referenced by docs but
  not tracked — a fresh clone would have dangling links. Decide what to track.
