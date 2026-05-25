# Jarvis — Natural Language Drum Machine Control

Jarvis is a natural language interface for a browser-based drum machine. It translates spoken or typed commands into plugin parameter calls using a hybrid neuro-symbolic pipeline: a 3-tier architecture combining Prolog rules, LLM-generated logic, and an LLM fallback, plus a Structured Tool Execution (STE) path for precise functional control.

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

---

## Frontend

No build step required. Open `frontend/index.html` directly in a browser.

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
    server.py          # Flask server — 3-tier pipeline + STE endpoint
    .env               # API keys (not committed)
  solver/
    jarvis-rules.pl    # Prolog rules for known descriptors
  requirements.txt

frontend/
  index.html           # Entry point (open directly in browser)
  *.js                 # Plugin, channel, and UI logic

jarvis eval/
  dataset.js           # Functional dataset (100 commands)
  subjective_dataset.js  # Subjective dataset (100 commands)
  run_full_eval.sh     # Single full eval run (7 conditions)
  run_trials.sh        # Multiple trials for CIs
  run_path.js          # Single-path runner
  compare_dual_results.js  # Table 1 report
  compare_results.js   # Table 2 report
  compute_ci.js        # CI aggregation across trials
  HOW_TO_RUN.md        # Detailed eval instructions
  GAPS.md              # Implementation gap log

data/
  descriptors/
    jarvis-descriptor-mappings.ts  # Descriptor → atom reference
```
