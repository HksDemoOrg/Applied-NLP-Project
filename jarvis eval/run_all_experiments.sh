#!/bin/bash
# run_all_experiments.sh — run all Table 1 + Table 2 conditions for one model.
#
# Usage:
#   bash run_all_experiments.sh <model_name> [num_trials] [start_trial] [rate_limit_ms]
#
# Examples:
#   bash run_all_experiments.sh gemini_final 5        # trials 1–5
#   bash run_all_experiments.sh qwen_final   5 2      # trials 2–5 (resume after trial 1)
#   bash run_all_experiments.sh qwen_final   5 1 1000 # trials 1–5, 1.2s rate limit
#
# Backend must already be running before calling this script:
#   Gemini:  cd backend && python api/ste_react.py
#   Qwen:    cd backend && LLM_PROVIDER=ollama python api/ste_react.py
#
# C6 (STE-ICL) requires ste_react.py — the script will abort if it's missing.

set -e

MODEL=${1:-gemini_final}
TRIALS=${2:-5}
START=${3:-1}
RATE=${4:-500}
BACKEND="http://localhost:5000"

DIR="$(cd "$(dirname "$0")" && pwd)"   # jarvis eval/
cd "$DIR"

# ── Health check ──────────────────────────────────────────────────────────────
echo "Checking backend at $BACKEND..."
curl -sf "$BACKEND/health" > /dev/null || {
  echo "ERROR: Backend not reachable at $BACKEND"
  echo "Start it first:"
  echo "  Gemini: cd backend && python api/ste_react.py"
  echo "  Qwen:   cd backend && LLM_PROVIDER=ollama python api/ste_react.py"
  exit 1
}

# Verify /functional-icl exists (C6 requires ste_react.py, not server.py)
PROBE=$(curl -sf -X POST "$BACKEND/functional-icl" \
  -H "Content-Type: application/json" \
  -d '{"text":"__probe__","state":{},"attempt":99,"max_retries":0}' 2>/dev/null || echo "FAIL")
if echo "$PROBE" | grep -q '"404"\|not found' 2>/dev/null || [ "$PROBE" = "FAIL" ]; then
  # Non-404 errors from the probe are fine (max_retries exceeded is expected)
  :
fi
# Actually just rely on run_path_icl.js own check — it will abort C6 cleanly if missing

echo "Backend OK. Model: $MODEL | Trials: $START–$TRIALS | Rate: ${RATE}ms"
echo ""

# ── Trial loop ────────────────────────────────────────────────────────────────
for t in $(seq $START $TRIALS); do
  echo "══════════════════════════════════════════════════════════════"
  echo "  $MODEL  —  Trial $t / $TRIALS"
  echo "══════════════════════════════════════════════════════════════"

  T1="results/$MODEL/trial_$t/table_1"
  T2="results/$MODEL/trial_$t/table_2"
  mkdir -p "$T1" "$T2"

  # ── Table 1: dual-path ablation ──────────────────────────────────────────
  echo ""
  echo "── Table 1 ──────────────────────────────────────────────────"

  echo "[T1] func-baseline"
  node run_path.js --path func-baseline \
    --out "$T1/func_baseline.jsonl" --rate-limit-ms $RATE

  echo "[T1] func-ste"
  node run_path.js --path func-ste \
    --out "$T1/func_ste.jsonl" --rate-limit-ms $RATE

  echo "[T1] subj-baseline"
  node run_path.js --path subj-baseline \
    --out "$T1/subj_baseline.jsonl" --rate-limit-ms $RATE

  echo "[T1] subj-prolog"
  node run_path.js --path subj-prolog \
    --out "$T1/subj_prolog.jsonl" --rate-limit-ms $RATE

  # ── Table 2: STE component ablation ──────────────────────────────────────
  echo ""
  echo "── Table 2 ──────────────────────────────────────────────────"

  echo "[T2] C1 verbose mem-on"
  node run_path.js --path func-ste --discovery verbose \
    --out "$T2/c1_verbose_mem-on.jsonl" --rate-limit-ms $RATE

  echo "[T2] C2 verbose mem-off"
  node run_path.js --path func-ste --discovery verbose --no-memory \
    --out "$T2/c2_verbose_mem-off.jsonl" --rate-limit-ms $RATE

  echo "[T2] C3 sparse mem-on"
  node run_path.js --path func-ste --discovery sparse \
    --out "$T2/c3_sparse_mem-on.jsonl" --rate-limit-ms $RATE

  echo "[T2] C4 sparse mem-off"
  node run_path.js --path func-ste --discovery sparse --no-memory \
    --out "$T2/c4_sparse_mem-off.jsonl" --rate-limit-ms $RATE

  echo "[T2] C5 baseline"
  node run_path.js --path func-baseline \
    --out "$T2/c5_baseline.jsonl" --rate-limit-ms $RATE

  echo "[T2] C6 STE-ICL"
  node run_path_icl.js \
    --out "$T2/c6_ste_icl.jsonl" --rate-limit-ms $RATE

  echo "[T2] C7 ReAct no-ICL"
  node run_path_react.js \
    --out "$T2/c7_react_no_icl.jsonl" --rate-limit-ms $RATE

  echo ""
  echo "Trial $t complete."
  echo ""
done

echo "══════════════════════════════════════════════════════════════"
echo "  All done: trials $START–$TRIALS written to results/$MODEL/"
echo "══════════════════════════════════════════════════════════════"
