#!/usr/bin/env bash
# run_dual_all.sh — run all 4 Table 1 conditions sequentially.
#
# Usage:
#   bash run_dual_all.sh [output-dir] [extra flags]
#
# Examples:
#   bash run_dual_all.sh results/dual
#   bash run_dual_all.sh results/dual --rate-limit-ms 600
#   bash run_dual_all.sh results/dual --max-functional 10 --max-subjective 10
#
# Output: results/dual/dual_a.jsonl  dual_b.jsonl  dual_c.jsonl  dual_d.jsonl
#
# Prerequisites:
#   1. Flask backend running:  cd backend && python api/server.py
#   2. GEMINI_API_KEY in env (backend reads from .env; frontend reads from env var)

set -euo pipefail

OUT_DIR="${1:-results/dual}"
EXTRA_FLAGS=("${@:2}")

mkdir -p "$OUT_DIR"

echo "============================================"
echo "  Jarvis Dual Eval — all 4 conditions"
echo "  Output dir: $OUT_DIR"
echo "  Extra flags: ${EXTRA_FLAGS[*]:-none}"
echo "============================================"

for COND in a b c d; do
  OUT_FILE="$OUT_DIR/dual_${COND}.jsonl"
  echo ""
  echo "─── Condition $COND ─────────────────────────"
  node run_dual_eval.js \
    --condition "$COND" \
    --out       "$OUT_FILE" \
    "${EXTRA_FLAGS[@]}"
done

echo ""
echo "============================================"
echo "  All 4 conditions complete."
echo "  Files:"
for COND in a b c d; do
  echo "    $OUT_DIR/dual_${COND}.jsonl"
done
echo "============================================"
