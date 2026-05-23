#!/usr/bin/env bash
# run_all_paths.sh — run the 4 unique (dataset × endpoint) paths once each.
#
# Usage:
#   bash run_all_paths.sh [output-dir] [extra flags]
#
# Examples:
#   bash run_all_paths.sh results/paths
#   bash run_all_paths.sh results/paths --rate-limit-ms 200
#   bash run_all_paths.sh results/paths --max 10   # smoke test
#
# Output files (used by compare_dual_results.js):
#   <dir>/func_baseline.jsonl   /command-baseline on functional dataset
#   <dir>/func_ste.jsonl        /functional (STE) on functional dataset
#   <dir>/subj_baseline.jsonl   /command-baseline on subjective dataset
#   <dir>/subj_prolog.jsonl     /command (3-tier)  on subjective dataset
#
# Table 1 condition mapping (no redundant runs):
#   (a) all-LLM  = func_baseline + subj_baseline
#   (b) STE-func = func_ste      + subj_baseline
#   (c) LLM-subj = func_baseline + subj_prolog
#   (d) full sys = func_ste      + subj_prolog
#
# Prerequisites:
#   Flask backend running: cd backend && python api/server.py

set -euo pipefail

OUT_DIR="${1:-results/paths}"
EXTRA_FLAGS=("${@:2}")

mkdir -p "$OUT_DIR"

echo "============================================"
echo "  Jarvis Eval — 4 unique paths (no redundancy)"
echo "  Output dir: $OUT_DIR"
echo "  Extra flags: ${EXTRA_FLAGS[*]:-none}"
echo "============================================"

for PATH_NAME in func-baseline func-ste subj-baseline subj-prolog; do
  OUT_FILE="$OUT_DIR/${PATH_NAME//-/_}.jsonl"
  echo ""
  echo "─── $PATH_NAME ─────────────────────────────"
  node run_path.js \
    --path "$PATH_NAME" \
    --out  "$OUT_FILE"  \
    "${EXTRA_FLAGS[@]}"
done

echo ""
echo "============================================"
echo "  All 4 paths complete."
echo "  Run Table 1:  node compare_dual_results.js $OUT_DIR"
echo "============================================"
