#!/bin/bash
# run_all_experiments.sh — run all functional (C1–C7) then subjective (3 conditions)
# for one model, repeated N times for confidence intervals.
#
# Usage:
#   bash run_all_experiments.sh <model_name> [num_trials] [start_trial] [rate_limit_ms]
#
# Examples:
#   bash run_all_experiments.sh gemini_final 5
#   bash run_all_experiments.sh qwen_final   5 2      # resume from trial 2
#   bash run_all_experiments.sh llama_final  5 1 1500 # 1.5 s rate limit for Ollama
#
# Output layout per trial:
#   results/<model>/trial_N/functional/   c1–c7 JSONL           (Table 2)
#   results/<model>/trial_N/subjective/   subj_baseline / subj_logicml / subj_prolog  (Table 3)
#   results/<model>/trial_N/table_1/      symlinks → C1+C5 from functional, subj from subjective
#
# Backend (ste_react.py) must already be running:
#   Gemini:  cd backend && source venv/bin/activate && python api/ste_react.py
#   Qwen:    cd backend && source venv/bin/activate && LLM_PROVIDER=ollama OLLAMA_MODEL=qwen2.5-coder:7b python api/ste_react.py
#   Llama:   cd backend && source venv/bin/activate && LLM_PROVIDER=ollama OLLAMA_MODEL=llama3.1:8b      python api/ste_react.py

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
  echo "  Gemini: cd backend && source venv/bin/activate && python api/ste_react.py"
  echo "  Qwen:   cd backend && source venv/bin/activate && LLM_PROVIDER=ollama OLLAMA_MODEL=qwen2.5-coder:7b python api/ste_react.py"
  echo "  Llama:  cd backend && source venv/bin/activate && LLM_PROVIDER=ollama OLLAMA_MODEL=llama3.1:8b python api/ste_react.py"
  exit 1
}
echo "Backend OK. Model: $MODEL | Trials: $START–$TRIALS | Rate: ${RATE}ms"
echo ""

# ── Trial loop ────────────────────────────────────────────────────────────────
for t in $(seq $START $TRIALS); do
  echo "══════════════════════════════════════════════════════════════"
  echo "  $MODEL  —  Trial $t / $TRIALS"
  echo "══════════════════════════════════════════════════════════════"

  FUNC="results/$MODEL/trial_$t/functional"
  SUBJ="results/$MODEL/trial_$t/subjective"
  T1="results/$MODEL/trial_$t/table_1"
  TRAJ="results/$MODEL/trial_$t/exploration/trajectories.json"
  mkdir -p "$FUNC" "$SUBJ" "$T1" "results/$MODEL/trial_$t/exploration"

  # ── Exploration: generate model-specific trajectories for C6 ─────────────
  echo ""
  echo "── Exploration (C6 trajectories) ────────────────────────────"
  node generate_trajectories.js --out "$TRAJ" --rate-limit-ms $RATE

  # ── Functional: 7 STE ablation conditions ────────────────────────────────
  echo ""
  echo "── Functional (C1–C7) ───────────────────────────────────────"

  echo "[C1] verbose  memory:on"
  node run_path.js --path func-ste --discovery verbose \
    --out "$FUNC/c1_verbose_mem-on.jsonl" --rate-limit-ms $RATE

  echo "[C2] verbose  memory:off"
  node run_path.js --path func-ste --discovery verbose --no-memory \
    --out "$FUNC/c2_verbose_mem-off.jsonl" --rate-limit-ms $RATE

  echo "[C3] sparse   memory:on"
  node run_path.js --path func-ste --discovery sparse \
    --out "$FUNC/c3_sparse_mem-on.jsonl" --rate-limit-ms $RATE

  echo "[C4] sparse   memory:off"
  node run_path.js --path func-ste --discovery sparse --no-memory \
    --out "$FUNC/c4_sparse_mem-off.jsonl" --rate-limit-ms $RATE

  echo "[C5] direct LLM baseline"
  node run_path.js --path func-baseline \
    --out "$FUNC/c5_baseline.jsonl" --rate-limit-ms $RATE

  echo "[C6] STE-ICL (Wang et al. baseline — model-specific trajectories)"
  node run_path_icl.js \
    --trajectories "$TRAJ" \
    --out "$FUNC/c6_ste_icl.jsonl" --rate-limit-ms $RATE

  echo "[C7] ReAct no-ICL"
  node run_path_react.js \
    --out "$FUNC/c7_react_no_icl.jsonl" --rate-limit-ms $RATE

  # ── Subjective: 3 Logic-LM ablation conditions ───────────────────────────
  echo ""
  echo "── Subjective (3 conditions) ────────────────────────────────"

  echo "[S1] direct LLM baseline"
  node run_path.js --path subj-baseline \
    --out "$SUBJ/subj_baseline.jsonl" --rate-limit-ms $RATE

  echo "[S2] Logic-LM baseline (Tier 2 only + self-refinement)"
  node run_path.js --path subj-logicml \
    --out "$SUBJ/subj_logicml.jsonl" --rate-limit-ms $RATE

  echo "[S3] full 3-tier JARVIS"
  node run_path.js --path subj-prolog \
    --out "$SUBJ/subj_prolog.jsonl" --rate-limit-ms $RATE

  # ── Table 1 copies (no extra runs — reuses C1 + C5 + subjective results) ────
  cp "$FUNC/c1_verbose_mem-on.jsonl" "$T1/func_ste.jsonl"
  cp "$FUNC/c5_baseline.jsonl"       "$T1/func_baseline.jsonl"
  cp "$SUBJ/subj_baseline.jsonl"     "$T1/subj_baseline.jsonl"
  cp "$SUBJ/subj_prolog.jsonl"       "$T1/subj_prolog.jsonl"

  # ── Per-trial tables ──────────────────────────────────────────────────────
  echo ""
  echo "── Trial $t results ─────────────────────────────────────────"
  echo ""
  echo "  [Table 1 — dual-path ablation]"
  node compare_dual_results.js "$T1"
  echo ""
  echo "  [Table 2 — STE functional ablation]"
  node compare_results.js "$FUNC"
  echo ""
  echo "  [Table 3 — subjective Logic-LM ablation]"
  node compare_subjective.js "$SUBJ"
  echo ""
  echo "  [Per-descriptor breakdown — trial $t only]"
  node analyze_descriptors.js "results/$MODEL" 1

  echo ""
  echo "Trial $t complete."
  echo ""
done

# ── Confidence intervals across all trials ────────────────────────────────────
echo "══════════════════════════════════════════════════════════════"
echo "  Computing confidence intervals (N=$TRIALS trials)..."
echo "══════════════════════════════════════════════════════════════"
node compute_ci.js "results/$MODEL" $TRIALS
echo ""
echo "── Per-descriptor CI ────────────────────────────────────────"
node analyze_descriptors.js "results/$MODEL" $TRIALS

echo ""
echo "══════════════════════════════════════════════════════════════"
echo "  All done: trials $START–$TRIALS written to results/$MODEL/"
echo "══════════════════════════════════════════════════════════════"
