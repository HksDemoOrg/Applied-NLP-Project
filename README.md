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
# Full server — all endpoints including STE-ReAct and ICL (recommended)
python api/ste_react.py

# Base server — original endpoints only (no ReAct/ICL/C6)
python api/server.py

# verify: curl http://localhost:5000/health
```

For Qwen via Ollama:

```bash
LLM_PROVIDER=ollama python api/ste_react.py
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

### Step 1 — STE offline exploration (run once before any C6 eval)

C6 (STE-ICL) requires a trajectory pool generated offline. Run this once — both
Gemini and Qwen use the same pool at eval time.

```bash
# Backend must be running (ste_react.py)
cd "jarvis eval"
node generate_trajectories.js
```

This runs 15 sessions × 4 commands × up to 8 ReAct steps each (imagination →
exploration → self-reflection). Takes ~30–60 min. Outputs:

```
jarvis eval/results/exploration/trajectories.json      # all episodes
jarvis eval/results/exploration/long_term_memory.json  # accumulated param knowledge
```

After generation, restart the backend so it reloads `trajectories.json`:

```bash
# ste_react.py prints: "Loaded N successful trajectories for ICL exploitation"
python api/ste_react.py
```

### Step 2 — Run all experiments

```bash
cd "jarvis eval"

# Gemini (backend: python api/ste_react.py)
bash run_all_experiments.sh gemini_final 5

# Qwen (backend: LLM_PROVIDER=ollama python api/ste_react.py)
bash run_all_experiments.sh qwen_final 5
```

Each trial runs 10 conditions (Table 1 × 4 + Table 2 × 6) and writes results to
`results/<model>/trial_<n>/`. Five trials takes ~3–4 hours per model.

If you hit rate limits, increase the delay:

```bash
bash run_all_experiments.sh gemini_final 5 1200   # 1.2s between calls
```

**Conditions run per trial:**

| Table | Condition | Description |
|-------|-----------|-------------|
| 1 | func-baseline | Pure LLM, functional dataset |
| 1 | func-ste | STE retry loop, functional dataset |
| 1 | subj-baseline | Pure LLM, subjective dataset |
| 1 | subj-prolog | 3-tier Logic-LM, subjective dataset |
| 2 | C1 | STE verbose discovery + memory on |
| 2 | C2 | STE verbose discovery + memory off |
| 2 | C3 | STE sparse discovery + memory on |
| 2 | C4 | STE sparse discovery + memory off |
| 2 | C5 | No STE (baseline) |
| 2 | C6 | STE-ICL exploitation (requires Step 1) |

---

## Project Structure

```
backend/
  api/
    server.py          # Flask server — 3-tier Logic-LM + STE endpoint
    ste_react.py       # Extends server.py: ReAct loop, ICL, /imagine, /reflect
    .env               # API keys (not committed)
  solver/
    jarvis-rules.pl    # Prolog rules for known descriptors
  requirements.txt

frontend/
  index.html           # Entry point (open directly in browser)
  *.js                 # Plugin, channel, and UI logic

jarvis eval/
  dataset.js                  # Functional dataset (100 commands)
  subjective_dataset.js       # Subjective dataset (100 commands)
  generate_trajectories.js    # STE offline exploration (run once before C6)
  run_all_experiments.sh      # Full eval: all conditions × N trials
  run_path.js                 # Single-path runner (C1–C5, Table 1)
  run_path_icl.js             # C6 runner (STE-ICL exploitation)
  run_path_react.js           # ReAct variant runner
  compare_dual_results.js     # Table 1 report
  compare_results.js          # Table 2 report
  compute_ci.js               # CI aggregation across trials
  results/
    exploration/              # Trajectory pool (generated by generate_trajectories.js)
    gemini_final/             # Gemini eval results
    qwen_final/               # Qwen eval results

data/
  descriptors/
    jarvis-descriptor-mappings.ts  # Descriptor → atom reference
```
