# Jarvis Eval — How to Run

Everything goes through one script: `run_full_eval.sh` (single run) or
`run_trials.sh` (multiple runs for confidence intervals).

---

## Prerequisites

```bash
node --version   # must be v18+ (native fetch)
python3 --version
```

---

## LLM provider: Gemini (default) vs local Qwen

The backend supports two providers, controlled by `LLM_PROVIDER` in `backend/api/.env`.

### Option A — Gemini (default)

`backend/api/.env`:

```
GEMINI_API_KEY=your_key_here
```

No other changes needed. Default rate limit is 500 ms between calls; increase if you hit quota.

### Option B — Local Qwen via Ollama

1. **Verify Ollama is running and the model is present:**

```bash
ollama list          # should show qwen2.5-coder:7b
curl http://localhost:11434/v1/models   # should return JSON
```

If Ollama is not running: `ollama serve` (or it may already be running as a system service).
If the model is missing: `ollama pull qwen2.5-coder:7b` (~4.7 GB download).

2. **Add to `backend/api/.env`:**

```
LLM_PROVIDER=ollama
```

`GEMINI_API_KEY` is not required when using Ollama.

3. **Optional overrides** (also in `.env`):

```
OLLAMA_MODEL=qwen2.5-coder:7b       # default
OLLAMA_URL=http://localhost:11434/v1/chat/completions  # default
```

---

## Step 1: Start the Flask backend

```bash
cd backend
source venv/bin/activate
python api/server.py
```

Leave this running in a separate terminal. Verify it's up:

```bash
curl http://localhost:5000/health
# expected: {"status": "ok", ...}
```

---

## Step 2: Verify the eval rig (free, no API calls)

```bash
cd "jarvis eval"
node smoke-test.js
node integration-test.js
```

Both must exit with no errors before spending any quota.

---

## Step 3A: Single run

```bash
cd "jarvis eval"
bash run_full_eval.sh
```

Runs all 7 paths and writes results to
`results/full_<timestamp>/table_1/` and `.../table_2/`.
Prints both tables automatically at the end.

### Quick sanity check (5 commands per path, ~35 API calls)

```bash
bash run_full_eval.sh --max 5
```

### Rate limiting (Gemini quota errors)

```bash
bash run_full_eval.sh --rate-limit-ms 1000
```

### Local model (Qwen/Ollama) — use `--no-memory`

Plugin memory hurts Qwen (anchors to prior params, ignores command text). Pass `--no-memory` so Table 1 func-ste runs without memory; Table 2 still runs the full ablation:

```bash
bash run_full_eval.sh --no-memory
```

For trials:

```bash
bash run_trials.sh 5 results/trials_qwen -- --no-memory
```

---

## Step 3B: Multiple trials for confidence intervals

```bash
cd "jarvis eval"
bash run_trials.sh 5 results/trials_qwen
```

Runs `run_full_eval.sh` 5 times, then prints mean ± std across all trials.
Results land in `results/trials_qwen/trial_1/` … `trial_5/`.

To re-run CI aggregation on existing trials:

```bash
node compute_ci.js results/trials_qwen 5
```

Pass extra flags to each trial run after `--`:

```bash
bash run_trials.sh 5 results/trials_qwen -- --rate-limit-ms 1000
```

---

## Step 4: View results manually (optional)

```bash
# Table 1: dual-path ablation (functional + subjective)
node compare_dual_results.js results/full_<timestamp>/table_1

# Table 2: memory × discovery ablation (functional only)
node compare_results.js results/full_<timestamp>/table_2
```

---

## What the tables show

### Table 1 — Dual-Path Ablation

Four conditions combining STE on/off × Logic-LM on/off:

| Condition    | Func backend      | Subj backend      |
| ------------ | ----------------- | ----------------- |
| (a) all-LLM  | /command-baseline | /command-baseline |
| (b) STE-func | /functional (STE) | /command-baseline |
| (c) LLM-subj | /command-baseline | /command (3-tier) |
| (d) full sys | /functional (STE) | /command (3-tier) |

**Key numbers for the paper:** (d) vs (a) overall; STE contribution (d)−(c);
Logic-LM contribution (d)−(b); tier distribution.

### Table 2 — Memory × Discovery Ablation (functional dataset only)

Five conditions (C1 and C5 reuse Table 1 results, no extra API calls):

| Label | Discovery | Memory |
| ----- | --------- | ------ | --------------------------- |
| C1    | verbose   | on     | ← reused from func_ste      |
| C2    | verbose   | off    |
| C3    | sparse    | on     |
| C4    | sparse    | off    |
| C5    | baseline  | —      | ← reused from func_baseline |

**Key numbers for the paper:** memory benefit (C2−C1, C4−C3); sparse cost
(C3−C1); whether memory closes the sparse gap.

---

## Dataset

- **Functional:** `dataset.js` — 100 commands, 20 sessions × 5
  - 50 single-call, 19 two-call, 21 three-call, 10 four-call
  - Multi-call commands make Jaccard diverge meaningfully from Exact%
- **Subjective:** `subjective_dataset.js` — 100 commands, 20 sessions × 5

---

## Troubleshooting

**Backend health check fails:**

- Is `python api/server.py` running in another terminal?
- Is the venv activated? (`source backend/venv/bin/activate`)
- Gemini: is `backend/api/.env` present with `GEMINI_API_KEY=...`?
- Ollama: is `LLM_PROVIDER=ollama` set and `ollama list` shows `qwen2.5-coder:7b`?

**Gemini rate limit errors:**

```bash
bash run_full_eval.sh --rate-limit-ms 1000
```

**Ollama returns 404 on `/v1/...`:**
Your Ollama version is too old (needs 0.1.24+). Update it:

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

**Re-run just one path:**

```bash
node run_path.js --path func-ste --out results/test.jsonl
node run_path.js --path subj-prolog --out results/test_subj.jsonl
node run_path.js --path func-ste --no-memory --out results/test_nomem.jsonl
node run_path.js --path func-ste --discovery sparse --out results/test_sparse.jsonl
```

Paths: `func-baseline` | `func-ste` | `subj-baseline` | `subj-prolog`

**JSONL output has null scores:**

- Check that `calls` arrays in the dataset have valid `channel`, `plugin`, `param` fields
- `node compare_dual_results.js` on a partial output will still print what it has
