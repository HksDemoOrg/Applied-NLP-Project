#!/usr/bin/env bash
# Runs all 5 conditions sequentially. Outputs to ./results/.
# Usage: GEMINI_API_KEY=... ./run_all.sh [max_sessions]
#
# max_sessions defaults to 10 (full eval). Override with smaller number for
# quick test runs (e.g. ./run_all.sh 2 = 10 commands per condition = ~50
# total LLM calls + retries, runs in ~2 minutes).

set -e

if [ -z "$GEMINI_API_KEY" ]; then
  echo "GEMINI_API_KEY not set"; exit 1
fi

MAX_SESSIONS=${1:-10}
mkdir -p results
TS=$(date +%Y%m%d-%H%M%S)
RESULT_DIR="results/run-${TS}"
mkdir -p "$RESULT_DIR"

echo "Running all 5 conditions, $MAX_SESSIONS sessions each"
echo "Output dir: $RESULT_DIR"
echo ""

echo "=== 1/5: STE + verbose + memory:on ==="
node run_eval.js --condition ste --discovery verbose --memory on \
  --max-sessions $MAX_SESSIONS --out "$RESULT_DIR/c1_verbose_mem-on.jsonl"

echo ""
echo "=== 2/5: STE + verbose + memory:off ==="
node run_eval.js --condition ste --discovery verbose --memory off \
  --max-sessions $MAX_SESSIONS --out "$RESULT_DIR/c2_verbose_mem-off.jsonl"

echo ""
echo "=== 3/5: STE + sparse + memory:on ==="
node run_eval.js --condition ste --discovery sparse --memory on \
  --max-sessions $MAX_SESSIONS --out "$RESULT_DIR/c3_sparse_mem-on.jsonl"

echo ""
echo "=== 4/5: STE + sparse + memory:off ==="
node run_eval.js --condition ste --discovery sparse --memory off \
  --max-sessions $MAX_SESSIONS --out "$RESULT_DIR/c4_sparse_mem-off.jsonl"

echo ""
echo "=== 5/5: LLM-only baseline ==="
node run_eval.js --condition baseline \
  --max-sessions $MAX_SESSIONS --out "$RESULT_DIR/c5_baseline.jsonl"

echo ""
echo "All done. Results in $RESULT_DIR"
echo "Compare with: node compare_results.js $RESULT_DIR"
