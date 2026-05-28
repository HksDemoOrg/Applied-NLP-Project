# Qwen 2.5-Coder 7B — Final Results (5 Trials)

## How to get the numbers

Run from `jarvis eval/`:

```bash
# Full CI tables (Table 1, 2, 3 + Known/Novel split)
node compute_ci.js results/qwen_final 5

# Per-descriptor breakdown with CI
node analyze_descriptors.js results/qwen_final 5

# Any single trial (replace 1 with trial number)
node compare_results.js results/qwen_final/trial_1/functional
node compare_subjective.js results/qwen_final/trial_1/subjective
```

---

## TABLE 1 — Dual-Path Ablation

_Source: `node compute_ci.js results/qwen_final 5` → TABLE 1 section_

```
━━━ TABLE 1 — Dual-path ablation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
(4 conditions: cross-product of functional path × subjective path)

Condition    Func-Succ%      Func-Jacc       │ Subj-Cov%      Subj-Dir%
─────────────────────────────────────────────┼──────────────────────────
(a) all-LLM  64.8 ± 1.6      0.664 ± 0.014   │ 20.4 ± 0.8      84.8 ± 7.0
(b) STE-func 99.8 ± 0.4      0.810 ± 0.004   │ 20.4 ± 0.8      84.8 ± 7.0
(c) LLM-subj 64.8 ± 1.6      0.664 ± 0.014   │ 70.2 ± 0.9      83.2 ± 2.2
(d) full sys 99.8 ± 0.4      0.810 ± 0.004   │ 70.2 ± 0.9      83.2 ± 2.2

```

---

## TABLE 2 — STE Functional Ablation (C1–C7)

_Source: `node compute_ci.js results/qwen_final 5` → TABLE 2 section_

```
━━━ TABLE 2 — Functional STE ablation (C1–C7) ━━━━━━━━━━━━━━━━━━━━━
Condition             Succ%           Jacc            Xact%           Attempts
───────────────────────────────────────────────────────────────────────────────
C1 verbose mem:on     99.8 ± 0.4       0.810 ± 0.004    78.0 ± 0.6       1.21 ± 0.00
C2 verbose mem:off    99.0 ± 0.6       0.978 ± 0.008    97.2 ± 1.0       1.37 ± 0.01
C3 sparse  mem:on     69.8 ± 0.7       0.462 ± 0.007    41.6 ± 0.8       1.72 ± 0.02
C4 sparse  mem:off    71.8 ± 0.7       0.721 ± 0.008    71.4 ± 1.0       1.65 ± 0.01
C5 baseline           64.8 ± 1.6       0.664 ± 0.014    64.8 ± 1.6       1.00 ± 0.00
C6 STE-ICL            94.6 ± 1.9       0.708 ± 0.055    65.8 ± 6.2       1.27 ± 0.05
C7 ReAct              95.4 ± 1.6       0.749 ± 0.035    71.0 ± 4.3       1.31 ± 0.04

```

---

## TABLE 3 — Subjective Logic-LM Ablation

_Source: `node compute_ci.js results/qwen_final 5` → TABLE 3 section_

```
━━━ TABLE 3 — Subjective Logic-LM ablation ━━━━━━━━━━━━━━━━━━━━━━━━
Condition             Cov%            Dir%            ParamJ          TypeJ
────────────────────────────────────────────────────────────────────────────
S1 LLM-baseline       20.4 ± 0.8       84.8 ± 7.0       0.240 ± 0.007    0.469 ± 0.008
S2 Logic-LM(T2)       61.5 ± 1.5       80.9 ± 1.2       0.550 ± 0.011    0.629 ± 0.011
S3 3-tier JARVIS      70.2 ± 0.9       83.2 ± 2.2       0.644 ± 0.010    0.713 ± 0.013

  Known (Sessions 1–8) vs Novel (Sessions 9–20):
  Condition             Group   Cov%            Dir%
  ─────────────────────────────────────────────────────────────────
  S1 LLM-baseline       Known   0.4 ± 0.5        20.0 ± 40.0
  S1 LLM-baseline       Novel   33.8 ± 1.1       85.1 ± 7.2
  S2 Logic-LM(T2)       Known   34.6 ± 5.4       88.8 ± 2.1
  S2 Logic-LM(T2)       Novel   79.3 ± 1.7       76.4 ± 2.2
  S3 3-tier JARVIS      Known   53.8 ± 0.9       94.9 ± 2.4
  S3 3-tier JARVIS      Novel   81.2 ± 1.4       76.5 ± 3.9
```

---

## Per-Descriptor Breakdown

_Source: `node analyze_descriptors.js results/qwen_final 5` → METRIC 1 and SUMMARY sections_

**Note on Metric 2 (TierOK%) and Metric 3 (Both):** These metrics are only meaningful for S3 3-tier JARVIS. S2 Logic-LM(T2) has no Tier 1 by architecture — every command always goes to Tier 2, so T1 descriptors trivially show 0% and T2 descriptors trivially show 100%. These values reflect hardcoded architecture, not routing quality. S1 correctly shows n/a for the same reason (no routing exists). Interpret S2 TierOK/Both columns accordingly.

```
╔══════════════════════════════════════════════════════════════════╗
║  Per-Descriptor Analysis  (mean ± std,  N = 5 trials)           ║
╚══════════════════════════════════════════════════════════════════╝

━━━ METRIC 1 — API Accuracy (Cov% / Dir%) ━━━━━━━━━━━━━━━━━━━━━━━━━━━

  (format: mean±std%)

Descriptor       T     S1-LLM-Cov   S1-LLM-Dir S2-LogicLM-Cov S2-LogicLM-Dir S3-3tier-Cov S3-3tier-Dir
──────────────────────────────────────────────────────────────────────────────────────────────────────
darker           1        1.0±2.0      0.0±0.0    25.0±10.0     93.3±8.2     22.0±5.1    92.5±15.0
brighter         1        0.0±0.0      0.0±0.0    23.3±10.8    100.0±0.0     28.9±2.2    100.0±0.0
shinier          1        0.0±0.0      0.0±0.0     21.7±6.7    100.0±0.0    100.0±0.0    100.0±0.0
warmer           1        0.0±0.0      0.0±0.0     37.3±3.3    71.1±13.8    100.0±0.0    100.0±0.0
lighter          1        0.0±0.0      0.0±0.0      5.3±2.7      0.0±0.0    100.0±0.0    100.0±0.0
punchier         1        3.3±6.7    20.0±40.0     17.8±6.5     96.7±6.7    100.0±0.0    100.0±0.0
softer           1        0.0±0.0      0.0±0.0     6.7±13.3    20.0±40.0      0.0±0.0      0.0±0.0
louder           1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0     66.7±0.0    100.0±0.0
quieter          1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0
crispy           1        0.0±0.0      0.0±0.0    26.7±14.0    100.0±0.0     20.0±9.4    100.0±0.0
crunchy          1        0.0±0.0      0.0±0.0    37.8±11.3     96.7±6.7     31.1±4.4    100.0±0.0
distorted        1        0.0±0.0      0.0±0.0     6.7±13.3    20.0±40.0      0.0±0.0      0.0±0.0
muddy            1        0.0±0.0      0.0±0.0     45.3±8.8    61.1±16.5     41.3±7.8    57.8±13.0
echo             2       42.2±4.4     92.4±6.3     92.2±2.7     64.4±4.4     90.0±2.2     67.8±6.5
distant          2       53.0±5.1     98.9±2.2    100.0±0.0     99.0±2.0    100.0±0.0    100.0±0.0
hollow           2       22.0±4.0    87.0±10.8     70.0±7.7     65.6±7.7     75.0±4.5     65.0±5.7
muffled          2       35.5±3.4     93.8±7.9     87.3±1.8     71.8±7.8     90.0±4.5     70.0±2.2
smooth           2       38.0±4.0    64.3±15.6     93.0±4.0     77.0±7.5     95.0±3.2     81.0±6.6
heavy            2       13.0±2.4    49.2±30.8     34.0±8.0    75.0±13.4     37.0±8.1     69.8±9.3

━━━ METRIC 2 — Tier Routing Accuracy (TierOK%) ━━━━━━━━━━━━━━━━━━━━━━

  Expected tier: T1 for known descriptors, T2 for novel.
  S1-LLM has no tier routing → n/a

Descriptor       T    S1-LLM-TierOK S2-LogicLM-TierOK S3-3tier-TierOK
─────────────────────────────────────────────────────────────────────
darker           1              n/a        0.0±0.0        0.0±0.0
brighter         1              n/a        0.0±0.0       33.3±0.0
shinier          1              n/a        0.0±0.0      100.0±0.0
warmer           1              n/a        0.0±0.0      100.0±0.0
lighter          1              n/a        0.0±0.0      100.0±0.0
punchier         1              n/a        0.0±0.0      100.0±0.0
softer           1              n/a        0.0±0.0        0.0±0.0
louder           1              n/a        0.0±0.0       33.3±0.0
quieter          1              n/a        0.0±0.0       66.7±0.0
crispy           1              n/a        0.0±0.0        0.0±0.0
crunchy          1              n/a        0.0±0.0        0.0±0.0
distorted        1              n/a        0.0±0.0        0.0±0.0
muddy            1              n/a        0.0±0.0        0.0±0.0
echo             2              n/a      100.0±0.0      100.0±0.0
distant          2              n/a      100.0±0.0      100.0±0.0
hollow           2              n/a      100.0±0.0      100.0±0.0
muffled          2              n/a      100.0±0.0      100.0±0.0
smooth           2              n/a       98.0±4.0       96.0±4.9
heavy            2              n/a      100.0±0.0      100.0±0.0

━━━ METRIC 3 — Combined (correct tier AND Cov > 0) ━━━━━━━━━━━━━━━━━━

Descriptor       T      S1-LLM-Both S2-LogicLM-Both  S3-3tier-Both
──────────────────────────────────────────────────────────────────
darker           1              n/a        0.0±0.0        0.0±0.0
brighter         1              n/a        0.0±0.0       33.3±0.0
shinier          1              n/a        0.0±0.0      100.0±0.0
warmer           1              n/a        0.0±0.0      100.0±0.0
lighter          1              n/a        0.0±0.0      100.0±0.0
punchier         1              n/a        0.0±0.0      100.0±0.0
softer           1              n/a        0.0±0.0        0.0±0.0
louder           1              n/a        0.0±0.0        0.0±0.0
quieter          1              n/a        0.0±0.0       66.7±0.0
crispy           1              n/a        0.0±0.0        0.0±0.0
crunchy          1              n/a        0.0±0.0        0.0±0.0
distorted        1              n/a        0.0±0.0        0.0±0.0
muddy            1              n/a        0.0±0.0        0.0±0.0
echo             2              n/a      100.0±0.0      100.0±0.0
distant          2              n/a      100.0±0.0      100.0±0.0
hollow           2              n/a      80.0±11.0       86.0±4.9
muffled          2              n/a      100.0±0.0      100.0±0.0
smooth           2              n/a       98.0±4.0       96.0±4.9
heavy            2              n/a      46.0±13.6       46.0±8.0

━━━ SUMMARY — Known (T1) vs Novel (T2) descriptors ━━━━━━━━━━━━━━━━━━

  S1-LLM:
    Known (T1)    Cov=0.4±0.5  Dir=20.0±40.0
    Novel (T2)    Cov=33.8±1.1  Dir=85.1±7.2

  S2-LogicLM:
    Known (T1)    Cov=34.6±5.4  Dir=88.8±2.1  TierOK=0.0±0.0  Both=0.0±0.0
    Novel (T2)    Cov=79.3±1.7  Dir=76.4±2.2  TierOK=99.7±0.7  Both=87.3±2.5

  S3-3tier:
    Known (T1)    Cov=53.8±0.9  Dir=94.9±2.4  TierOK=40.0±0.0  Both=37.5±0.0
    Novel (T2)    Cov=81.2±1.4  Dir=76.5±3.9  TierOK=99.3±0.8  Both=88.0±1.2

std = population std dev across 5 trials.
Results directory: results/qwen_final

```

---

## Findings

### F1 — Memory hurts Qwen (confirmed, high confidence)

C2 (verbose, mem-off) outperforms C1 (verbose, mem-on) by ~+0.168 Jacc, consistent
across all 5 trials with near-zero variance. Qwen anchors to recently-successful
parameters in memory and applies them to unrelated subsequent commands. Contradicts
Wang et al.'s finding that memory helps — the effect is model-dependent.

**Paper note:** Report as a model-dependent finding. Memory helps when the model has
strong priors (Gemini); hurts when the model pattern-matches on recent tokens (Qwen 7B).

---

### F2 — Verbose discovery >> sparse (confirmed, very high confidence)

C1 vs C3 and C2 vs C4 both show ~+0.3 Jacc advantage for verbose, consistent across
all trials. Sparse error messages omit parameter names, so Qwen cannot identify and
correct its mistakes between attempts.

---

### F3 — STE-ICL (C6) provides minimal benefit over baseline; ReAct (C7) outperforms C6

C6 is only marginally above C5 baseline (+0.044 Jacc); C7 beats C6 (+0.041 Jacc).
C6 has ~7× higher variance than deterministic conditions (std ~0.055 vs ~0.008 for C2)
because each trial generates a fresh exploration pool with stochastic quality.

**Root cause (validated by inspecting injected trajectories):**
Two failure modes confirmed:

1. Qwen generates syntactically valid but semantically wrong exploration trajectories —
   e.g. `Size`/`DecayTime` for "reverb wet" instead of `Mix`. These pass the `success:true`
   filter and get injected as demonstrations, teaching wrong parameter mappings.

**Paper note:** C6 ≈ C5 and C7 > C6 together show the ICL prefix is net-harmful with a
weak exploration model. The mechanism is sound; the failure is that a 7B model cannot
reliably produce semantically correct exploration trajectories.

---

### F4 — S1 LLM-baseline achieves ~0% coverage on known (T1) descriptors

Known-Cov ≈ 0% across all 5 trials; Novel-Cov ≈ 34%.

**Root cause (validated by inspecting predictions):**
T1 descriptors (darker, warmer, crispy etc.) require expert multi-parameter combinations
(EQ + reverb + velocity). Qwen defaults to saturation plugin with invented parameter names
(`WetLevel`, `Wet`). GT keys never match → 0% coverage.
T2 descriptors (echo, distant, muffled) map to acoustic intuitions the LLM partially has
(echo → reverb.Mix), yielding ~34% partial coverage.

**Paper note:** The 0% baseline on known descriptors is the core argument for Tier 1 Prolog
rules — they encode expert domain knowledge the LLM cannot derive from the descriptor name alone.

---

### F5 — Tier-1 routing accuracy is ~40% for known descriptors with Qwen (extraction gap)

S3 TierOK for T1 is deterministic (same commands misrouted every trial, std=0.0):

- 100% T1 routing: shinier, warmer, lighter, punchier
- Partial T1 routing: quieter (66.7%), louder (33.3%), brighter (33.3%)
- 0% T1 routing: darker, softer, crispy, crunchy, distorted, muddy

**Root cause:** The LLM-based descriptor extractor was designed for Gemini. Qwen 7B
over-generalises the null examples in the extraction prompt and returns null for valid
T1 descriptors. The keyword fallback only triggers on exception (not on null returns),
so Qwen's null response falls through to Tier 2.

Coverage is still non-zero for misrouted descriptors because Tier 2 generates its own
Prolog rules on demand — but using stochastic LLM rules rather than hand-authored ones.

**Paper note:** State as a known limitation of running the Gemini-tuned extractor on a 7B model.

---

### F6 — `softer` and `distorted` consistently fail across all conditions

Both show ~0% coverage in S3 and near-0% in S2 across all 5 trials.
GT for `softer` requires compressor + EQ + velocity; for `distorted`, extraction fails
and Tier 2 generates wrong atoms. These are the two hardest T1 descriptors.

**Paper note:** Use as failure case examples in Discussion.

---

### F7 — `heavy` is the hardest T2 novel descriptor

Coverage ~34–37% in S2/S3 vs 70–100% for all other T2 descriptors. High std (~8%)
signals inconsistent LLM-generated rules across trials.

---

### F8 — Unified root cause: Qwen lacks plugin API domain knowledge

Both C6 degradation (functional) and S1 T1=0% (subjective) trace to the same failure:
Qwen 7B does not know this plugin API's parameter vocabulary.

- Functional: wrong parameter names in exploration → bad ICL examples → hurt inference
- Subjective: wrong plugin type for tonal descriptors → GT keys never match → zero coverage

Both failures are addressed by the symbolic tier: Tier 1 rules encode expert parameter
combinations explicitly; the STE retry loop corrects wrong calls via live error feedback
rather than pre-loaded demonstrations.
