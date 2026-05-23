# Jarvis Eval — How to Run

Everything goes through one script: `run_full_eval.sh`.
It runs all 7 unique paths (4 for Table 1 + 3 new for Table 2) and prints both tables.
No `GEMINI_API_KEY` export needed — all calls go through the Flask backend.

---

## Prerequisites

```bash
node --version   # must be v18+ (native fetch)
python3 --version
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

The backend reads `GEMINI_API_KEY` from `backend/api/.env` — you do not need to
export it in the eval terminal.

---

## Step 2: Verify the eval rig (free, no API calls)

```bash
cd "jarvis eval"
node smoke-test.js
node integration-test.js
```

Both must exit with no errors before spending any quota.

---

## Step 3: Run everything

```bash
cd "jarvis eval"
bash run_full_eval.sh
```

This runs all 7 paths in order and writes results to
`results/full_<timestamp>/table_1/` and `.../table_2/`.
Then it prints both tables automatically.

### Quick sanity check (first few commands only)

```bash
bash run_full_eval.sh --max 5
```

Runs 5 commands per path (~35 API calls total). Use this to verify the
pipeline is working before the full ~700-call run.

### Rate limiting (if you hit quota errors)

```bash
bash run_full_eval.sh --rate-limit-ms 1000
```

Default is 500 ms between calls. Increase if Gemini rate-limits you.

---

## Step 4: View results manually (optional)

Results are printed automatically at the end of `run_full_eval.sh`, but you
can re-run the comparison scripts on any saved output:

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

| Condition  | Func backend     | Subj backend      |
|------------|-----------------|-------------------|
| (a) all-LLM | /command-baseline | /command-baseline |
| (b) STE-func | /functional (STE) | /command-baseline |
| (c) LLM-subj | /command-baseline | /command (3-tier) |
| (d) full sys | /functional (STE) | /command (3-tier) |

**Key numbers for the paper:** (d) vs (a) overall; STE contribution (d)−(c);
Logic-LM contribution (d)−(b); tier distribution.

### Table 2 — Memory × Discovery Ablation (functional dataset only)

Five conditions (C1 and C5 reuse Table 1 results, no extra API calls):

| Label | Discovery | Memory |
|-------|-----------|--------|
| C1    | verbose   | on     | ← reused from func_ste
| C2    | verbose   | off    |
| C3    | sparse    | on     |
| C4    | sparse    | off    |
| C5    | baseline  | —      | ← reused from func_baseline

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
- Is `backend/api/.env` present with `GEMINI_API_KEY=...`?

**Rate limit errors from Gemini:**
```bash
bash run_full_eval.sh --rate-limit-ms 1000
```

**Want to re-run just one path:**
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
