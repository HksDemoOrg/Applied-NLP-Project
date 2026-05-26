#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# run_full_eval.sh — run ALL experiments for Table 1 and Table 2.
# 7 unique runs, all through the Flask backend (server.py holds the API key).
#
# Table 1 (4 runs — unique dataset × endpoint combinations):
#   func_baseline    /command-baseline  functional dataset
#   func_ste         /functional        functional dataset   (verbose, memory:on)
#   subj_baseline    /command-baseline  subjective dataset
#   subj_prolog      /command (3-tier)  subjective dataset
#
# Table 2 (3 new runs — memory × discovery ablation on functional dataset):
#   func_ste already covers C1 (verbose, memory:on)  ─┐ reused from Table 1
#   func_baseline already covers C5 (LLM baseline)   ─┘
#   C2: func-ste  verbose  memory:off   (1 new run)
#   C3: func-ste  sparse   memory:on    (1 new run)
#   C4: func-ste  sparse   memory:off   (1 new run)
#
# Usage:
#   bash run_full_eval.sh [output-dir] [--max N] [--rate-limit-ms N]
#
# Prerequisites:
#   Flask backend running: cd backend && python api/server.py
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

OUT_DIR="${1:-results/full_$(date +%Y%m%d-%H%M%S)}"
shift 2>/dev/null || true

EXTRA_FLAGS=()
NO_MEMORY=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --max|--rate-limit-ms) EXTRA_FLAGS+=("$1" "$2"); shift 2 ;;
    --no-memory) NO_MEMORY=true; shift ;;
    *) echo "Unknown flag: $1"; exit 1 ;;
  esac
done

T1_DIR="$OUT_DIR/table_1"
T2_DIR="$OUT_DIR/table_2"
mkdir -p "$T1_DIR" "$T2_DIR"

echo "╔════════════════════════════════════════════════════════════╗"
echo "║  Jarvis Full Eval — Table 1 + Table 2  (7 unique runs)    ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo "  Output: $OUT_DIR"
echo ""

if ! curl -sf http://localhost:5000/health >/dev/null 2>&1; then
  echo "ERROR: Flask backend not reachable at http://localhost:5000"
  echo "  Start it: cd backend && python api/server.py"
  exit 1
fi

# ─── TABLE 1: 4 unique paths ─────────────────────────────────────────────────
echo "━━━ TABLE 1 (4 runs) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

for PATH_NAME in func-baseline subj-baseline subj-prolog; do
  echo ""
  echo "─── $PATH_NAME ──────────────────────────────────────────────────"
  node run_path.js --path "$PATH_NAME" \
    --out "$T1_DIR/${PATH_NAME//-/_}.jsonl" \
    ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}
done

echo ""
echo "─── func-ste (memory:$([ "$NO_MEMORY" = true ] && echo off || echo on)) ─────────────────────────────"
if [[ "$NO_MEMORY" == true ]]; then
  node run_path.js --path func-ste --no-memory \
    --out "$T1_DIR/func_ste.jsonl" \
    ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}
else
  node run_path.js --path func-ste \
    --out "$T1_DIR/func_ste.jsonl" \
    ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}
fi

# ─── TABLE 2: 3 new conditions (reuse Table 1 results for C1 + C5) ───────────
echo ""
echo "━━━ TABLE 2 (3 new runs) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [[ "$NO_MEMORY" == true ]]; then
  # Table 1 func_ste ran mem-off → reuse as C2; run C1 (mem-on) fresh
  ln -sf "$(realpath "$T1_DIR/func_ste.jsonl")" "$T2_DIR/c2_verbose_mem-off.jsonl"
  echo ""
  echo "─── C1: func-ste  verbose  memory:on  (Table 1 used mem-off, C1 runs fresh) ──"
  node run_path.js --path func-ste \
    --out "$T2_DIR/c1_verbose_mem-on.jsonl" \
    ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}
else
  # Table 1 func_ste ran mem-on → reuse as C1; run C2 (mem-off) fresh
  ln -sf "$(realpath "$T1_DIR/func_ste.jsonl")" "$T2_DIR/c1_verbose_mem-on.jsonl"
  echo ""
  echo "─── C2: func-ste  verbose  memory:off ───────────────────────────"
  node run_path.js --path func-ste --no-memory \
    --out "$T2_DIR/c2_verbose_mem-off.jsonl" \
    ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}
fi

echo ""
echo "─── C3: func-ste  sparse   memory:on ────────────────────────────"
node run_path.js --path func-ste --discovery sparse \
  --out "$T2_DIR/c3_sparse_mem-on.jsonl" \
  ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}

echo ""
echo "─── C4: func-ste  sparse   memory:off ───────────────────────────"
node run_path.js --path func-ste --no-memory --discovery sparse \
  --out "$T2_DIR/c4_sparse_mem-off.jsonl" \
  ${EXTRA_FLAGS[@]:+"${EXTRA_FLAGS[@]}"}

# C5 always reuses Table 1 baseline
ln -sf "$(realpath "$T1_DIR/func_baseline.jsonl")" "$T2_DIR/c5_baseline.jsonl"

# ─── Print results ────────────────────────────────────────────────────────────
echo ""
echo "╔════════════════════════════════════════════════════════════╗"
echo "║  RESULTS                                                   ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""
echo "━━━ TABLE 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
node compare_dual_results.js "$T1_DIR"

echo ""
echo "━━━ TABLE 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
node compare_results.js "$T2_DIR"

echo ""
echo "Results saved in: $OUT_DIR"
