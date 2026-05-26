#!/usr/bin/env bash
# run_trials.sh — run the full eval N times for confidence intervals.
#
# Usage:
#   bash run_trials.sh [N] [output-dir] [-- extra flags passed to run_full_eval.sh]
#
# Examples:
#   bash run_trials.sh 5
#   bash run_trials.sh 5 results/trials_qwen
#   bash run_trials.sh 5 results/trials_qwen -- --rate-limit-ms 500
#
# Prerequisites:
#   Flask backend running: cd backend && python api/server.py

set -euo pipefail

N="${1:-5}"
BASE_DIR="${2:-results/trials_$(date +%Y%m%d-%H%M%S)}"

# Collect any extra flags after --
EXTRA=()
shift 2 2>/dev/null || true
if [[ "${1:-}" == "--" ]]; then
  shift
  EXTRA=("$@")
fi

mkdir -p "$BASE_DIR"

echo "╔════════════════════════════════════════════════════════════╗"
echo "║  Jarvis CI Trials — $N runs                                ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo "  Output: $BASE_DIR"
echo ""

if ! curl -sf http://localhost:5000/health >/dev/null 2>&1; then
  echo "ERROR: Flask backend not reachable at http://localhost:5000"
  echo "  Start it: cd backend && python api/server.py"
  exit 1
fi

for i in $(seq 1 "$N"); do
  TRIAL_DIR="$BASE_DIR/trial_$i"
  echo "━━━ Trial $i / $N ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  bash run_full_eval.sh "$TRIAL_DIR" "${EXTRA[@]:+"${EXTRA[@]}"}" 2>&1 | tail -20
  echo ""
done

echo "╔════════════════════════════════════════════════════════════╗"
echo "║  All $N trials complete. Computing confidence intervals... ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""
node compute_ci.js "$BASE_DIR" "$N"
