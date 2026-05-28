# Llama 3.1 8B — Final Results (5 Trials)

## How to get the numbers

Run from `jarvis eval/`:

```bash
# Full CI tables (Table 1, 2, 3 + Known/Novel split)
node compute_ci.js results/llama_final 5

# Per-descriptor breakdown with CI
node analyze_descriptors.js results/llama_final 5

# Any single trial (replace 1 with trial number)
node compare_results.js results/llama_final/trial_1/functional
node compare_subjective.js results/llama_final/trial_1/subjective
```

---

## TABLE 1 — Dual-Path Ablation

_Source: `node compute_ci.js results/llama_final 5` → TABLE 1 section_

```
━━━ TABLE 1 — Dual-path ablation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
(4 conditions: cross-product of functional path × subjective path)

Condition    Func-Succ%      Func-Jacc       │ Subj-Cov%      Subj-Dir%
─────────────────────────────────────────────┼──────────────────────────
(a) all-LLM  47.8 ± 1.0      0.482 ± 0.008   │ 8.1 ± 0.4       92.9 ± 2.4
(b) STE-func 96.8 ± 0.4      0.762 ± 0.023   │ 8.1 ± 0.4       92.9 ± 2.4
(c) LLM-subj 47.8 ± 1.0      0.482 ± 0.008   │ 58.4 ± 0.7      84.5 ± 1.4
(d) full sys 96.8 ± 0.4      0.762 ± 0.023   │ 58.4 ± 0.7      84.5 ± 1.4


```

---

## TABLE 2 — STE Functional Ablation (C1–C7)

_Source: `node compute_ci.js results/llama_final 5` → TABLE 2 section_

```
━━━ TABLE 2 — Functional STE ablation (C1–C7) ━━━━━━━━━━━━━━━━━━━━━
Condition             Succ%           Jacc            Xact%           Attempts
───────────────────────────────────────────────────────────────────────────────
C1 verbose mem:on     96.8 ± 0.4       0.762 ± 0.023    72.0 ± 2.4       1.39 ± 0.01
C2 verbose mem:off    81.4 ± 1.9       0.687 ± 0.018    63.6 ± 2.5       1.81 ± 0.02
C3 sparse  mem:on     59.8 ± 2.5       0.377 ± 0.015    33.8 ± 1.7       1.95 ± 0.04
C4 sparse  mem:off    64.0 ± 2.3       0.534 ± 0.025    49.4 ± 3.1       1.99 ± 0.05
C5 baseline           47.8 ± 1.0       0.482 ± 0.008    43.2 ± 0.7       1.00 ± 0.00
C6 STE-ICL            98.8 ± 0.7       0.789 ± 0.031    75.4 ± 3.4       1.26 ± 0.07
C7 ReAct              97.8 ± 1.0       0.791 ± 0.022    75.4 ± 2.1       1.25 ± 0.02

```

---

## TABLE 3 — Subjective Logic-LM Ablation

_Source: `node compute_ci.js results/llama_final 5` → TABLE 3 section + Known/Novel split_

```
━━━ TABLE 3 — Subjective Logic-LM ablation ━━━━━━━━━━━━━━━━━━━━━━━━
Condition             Cov%            Dir%            ParamJ          TypeJ
────────────────────────────────────────────────────────────────────────────
S1 LLM-baseline       8.1 ± 0.4        92.9 ± 2.4       0.105 ± 0.009    0.224 ± 0.017
S2 Logic-LM(T2)       53.4 ± 1.9       85.3 ± 0.9       0.246 ± 0.013    0.421 ± 0.007
S3 3-tier JARVIS      58.4 ± 0.7       84.5 ± 1.4       0.360 ± 0.006    0.472 ± 0.003

  Known (Sessions 1–8) vs Novel (Sessions 9–20):
  Condition             Group   Cov%            Dir%
  ─────────────────────────────────────────────────────────────────
  S1 LLM-baseline       Known   0.4 ± 0.0        100.0 ± 0.0
  S1 LLM-baseline       Novel   13.2 ± 0.6       92.3 ± 2.5
  S2 Logic-LM(T2)       Known   48.9 ± 4.5       83.3 ± 3.6
  S2 Logic-LM(T2)       Novel   56.3 ± 1.2       86.7 ± 3.0
  S3 3-tier JARVIS      Known   55.9 ± 0.7       79.5 ± 2.0
  S3 3-tier JARVIS      Novel   60.0 ± 0.9       87.8 ± 2.1

```

---

## Per-Descriptor Breakdown

_Source: `node analyze_descriptors.js results/llama_final 5` → all METRIC sections and SUMMARY_

**Note on Metric 2 (TierOK%) and Metric 3 (Both):** Only meaningful for S3 3-tier JARVIS.
S2 Logic-LM(T2) has no Tier 1 — everything goes to Tier 2 by architecture, so T1 descriptors
trivially show 0% and T2 descriptors trivially show ~100%. S1 correctly shows n/a (no routing).

```

╔══════════════════════════════════════════════════════════════════╗
║  Per-Descriptor Analysis  (mean ± std,  N = 5 trials)           ║
╚══════════════════════════════════════════════════════════════════╝

━━━ METRIC 1 — API Accuracy (Cov% / Dir%) ━━━━━━━━━━━━━━━━━━━━━━━━━━━

  (format: mean±std%)

Descriptor       T     S1-LLM-Cov   S1-LLM-Dir S2-LogicLM-Cov S2-LogicLM-Dir S3-3tier-Cov S3-3tier-Dir
──────────────────────────────────────────────────────────────────────────────────────────────────────
darker           1        0.0±0.0      0.0±0.0     42.0±6.8     65.8±8.1     44.0±3.7     47.5±9.0
brighter         1        0.0±0.0      0.0±0.0    45.6±10.8     97.8±4.4     42.2±5.7    100.0±0.0
shinier          1        0.0±0.0      0.0±0.0     36.7±8.5    100.0±0.0     41.7±5.3    100.0±0.0
warmer           1        0.0±0.0      0.0±0.0     32.0±5.0    76.7±17.0    100.0±0.0    100.0±0.0
lighter          1        0.0±0.0      0.0±0.0    34.7±11.5    32.2±22.9     36.0±9.0    24.4±21.5
punchier         1        5.6±0.0    100.0±0.0     31.1±4.4    86.7±19.4    100.0±0.0    100.0±0.0
softer           1        0.0±0.0      0.0±0.0     24.0±3.3     96.7±6.7    100.0±0.0    100.0±0.0
louder           1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0
quieter          1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0     33.3±0.0    100.0±0.0
crispy           1        0.0±0.0      0.0±0.0     44.0±8.0     80.0±6.7     36.0±5.3     60.0±8.2
crunchy          1        0.0±0.0      0.0±0.0     33.3±7.0    100.0±0.0      0.0±0.0      0.0±0.0
distorted        1        0.0±0.0      0.0±0.0    66.7±14.9    100.0±0.0     56.7±8.2    100.0±0.0
muddy            1        0.0±0.0      0.0±0.0     48.0±6.5    53.3±15.2     41.3±2.7     41.1±9.7
echo             2       43.3±5.4     81.3±5.5     75.6±4.4     91.1±4.4     87.8±2.2     81.1±2.7
distant          2       34.0±3.7    100.0±0.0     52.0±4.0    100.0±0.0     77.0±2.4    100.0±0.0
hollow           2        1.0±2.0    20.0±40.0     51.0±2.0     74.0±8.0     44.0±3.7     80.0±6.1
muffled          2        0.0±0.0      0.0±0.0     68.2±4.1     91.8±5.3     66.4±5.5     94.0±7.3
smooth           2        5.0±0.0    100.0±0.0     55.0±3.2     87.6±6.1     54.0±2.0     92.0±4.0
heavy            2        0.0±0.0      0.0±0.0     37.0±2.4    73.1±12.7     33.0±5.1     72.1±7.0

━━━ METRIC 2 — Tier Routing Accuracy (TierOK%) ━━━━━━━━━━━━━━━━━━━━━━

  Expected tier: T1 for known descriptors, T2 for novel.
  S1-LLM has no tier routing → n/a

Descriptor       T    S1-LLM-TierOK S2-LogicLM-TierOK S3-3tier-TierOK
─────────────────────────────────────────────────────────────────────
darker           1              n/a        0.0±0.0        0.0±0.0
brighter         1              n/a        0.0±0.0        0.0±0.0
shinier          1              n/a        0.0±0.0        0.0±0.0
warmer           1              n/a        0.0±0.0      100.0±0.0
lighter          1              n/a        0.0±0.0        0.0±0.0
punchier         1              n/a        0.0±0.0      100.0±0.0
softer           1              n/a        0.0±0.0      100.0±0.0
louder           1              n/a        0.0±0.0        0.0±0.0
quieter          1              n/a        0.0±0.0       66.7±0.0
crispy           1              n/a        0.0±0.0       33.3±0.0
crunchy          1              n/a        0.0±0.0      100.0±0.0
distorted        1              n/a        0.0±0.0        0.0±0.0
muddy            1              n/a        0.0±0.0        0.0±0.0
echo             2              n/a      100.0±0.0       44.4±0.0
distant          2              n/a       98.0±4.0       50.0±0.0
hollow           2              n/a      100.0±0.0       80.0±0.0
muffled          2              n/a      100.0±0.0       90.9±0.0
smooth           2              n/a      100.0±0.0       20.0±0.0
heavy            2              n/a       88.0±4.0       86.0±4.9

━━━ METRIC 3 — Combined (correct tier AND Cov > 0) ━━━━━━━━━━━━━━━━━━

Descriptor       T      S1-LLM-Both S2-LogicLM-Both  S3-3tier-Both
──────────────────────────────────────────────────────────────────
darker           1              n/a        0.0±0.0        0.0±0.0
brighter         1              n/a        0.0±0.0        0.0±0.0
shinier          1              n/a        0.0±0.0        0.0±0.0
warmer           1              n/a        0.0±0.0      100.0±0.0
lighter          1              n/a        0.0±0.0        0.0±0.0
punchier         1              n/a        0.0±0.0      100.0±0.0
softer           1              n/a        0.0±0.0      100.0±0.0
louder           1              n/a        0.0±0.0        0.0±0.0
quieter          1              n/a        0.0±0.0        0.0±0.0
crispy           1              n/a        0.0±0.0       33.3±0.0
crunchy          1              n/a        0.0±0.0        0.0±0.0
distorted        1              n/a        0.0±0.0        0.0±0.0
muddy            1              n/a        0.0±0.0        0.0±0.0
echo             2              n/a      100.0±0.0       44.4±0.0
distant          2              n/a       98.0±4.0       50.0±0.0
hollow           2              n/a      100.0±0.0       80.0±0.0
muffled          2              n/a      100.0±0.0       90.9±0.0
smooth           2              n/a       96.0±4.9       20.0±0.0
heavy            2              n/a       72.0±7.5      62.0±11.7

━━━ SUMMARY — Known (T1) vs Novel (T2) descriptors ━━━━━━━━━━━━━━━━━━

  S1-LLM:
    Known (T1)    Cov=0.4±0.0  Dir=100.0±0.0
    Novel (T2)    Cov=13.2±0.6  Dir=92.3±2.5

  S2-LogicLM:
    Known (T1)    Cov=48.9±4.5  Dir=83.3±3.6  TierOK=0.0±0.0  Both=0.0±0.0
    Novel (T2)    Cov=56.3±1.2  Dir=86.7±3.0  TierOK=97.7±0.8  Both=94.3±0.8

  S3-3tier:
    Known (T1)    Cov=55.9±0.7  Dir=79.5±2.0  TierOK=37.5±0.0  Both=25.0±0.0
    Novel (T2)    Cov=60.0±0.9  Dir=87.8±2.1  TierOK=62.7±0.8  Both=58.7±1.9


```

---

## Findings

### F1 — Memory helps Llama (opposite of Qwen)

C1 (verbose, mem-on) outperforms C2 (verbose, mem-off) by +0.075 Jacc, consistent across
all 5 trials. For Qwen, mem-off (C2) was better by +0.168. For Llama, memory is beneficial —
the model uses session context constructively rather than anchoring on recent wrong parameters.

**Paper note:** Memory effect is model-dependent. Helps Llama (+0.075), hurts Qwen (−0.168).
Both findings together strengthen the argument that memory should be treated as a tunable
hyperparameter rather than a default-on feature.

---

### F2 — Verbose discovery >> sparse (confirmed, consistent with Qwen)

C1 vs C3: +0.385 Jacc, C2 vs C4: +0.153 Jacc. Sparse error messages omit parameter names,
so the model cannot identify and correct its mistakes between attempts. Consistent finding
across both small models.

---

### F3 — C6 STE-ICL and C7 ReAct are tied; both work well for Llama

C6 (0.789±0.031) and C7 (0.791±0.022) are essentially identical — difference is 0.002,
within both stds. Both significantly outperform C5 baseline (0.482) and C1 (0.762).

This is the opposite of Qwen where C6 ≈ C5 (ICL provided no benefit). For Llama, the
exploration trajectories are semantically useful — Llama knows enough API parameter names
to produce correct trajectories during exploration, so injecting them as ICL examples helps.

C6 std (0.031) is lower than Qwen's C6 std (0.055), confirming Llama produces more
consistent exploration trajectories.

**Paper note:** C6 and C7 are tied for Llama, both strong. Compare to Qwen where C6 ≈ C5
and C7 > C6. The ICL mechanism works when the exploration model has sufficient API knowledge
to produce semantically correct trajectories. Llama meets this bar; Qwen 7B does not.

---

### F4 — S1 LLM-baseline achieves ~0% coverage on known (T1) descriptors

Known-Cov ≈ 0.4% across all 5 trials (std=0.0). Novel-Cov ≈ 13.2%.

Same failure as Qwen: T1 descriptors require multi-parameter expert combinations (EQ +
reverb + velocity) that the model cannot derive from the descriptor name alone.
Novel-Cov is lower for Llama (13.2%) than Qwen (33.8%) — Llama has weaker acoustic
intuition for novel descriptors like echo and distant.

**Paper note:** Both 7B models show ~0% Known-Cov in S1. The 0% baseline is the core
argument for Tier 1 Prolog rules regardless of which small model is used.

---

### F5 — Tier-1 routing is 37.5% for known descriptors (different pattern from Qwen)

S3 TierOK for T1 is deterministic (std=0.0 across all 5 trials):

- 100% T1 routing: warmer, punchier, softer, crunchy
- 66.7%: quieter
- 33.3%: crispy
- 0% T1 routing: darker, brighter, shinier, lighter, louder, distorted, muddy

Llama and Qwen route different subsets of T1 descriptors correctly. Llama routes softer
and crunchy to Tier 1 (which Qwen always misroutes), but fails on shinier and lighter
(which Qwen routes correctly). Both patterns trace to the same cause: the LLM-based
descriptor extractor over-generalises the null examples in the extraction prompt, but the
specific descriptors affected differ by model.

**Paper note:** Extraction failure is model-dependent within the same root cause. State as
a known limitation of using a Gemini-tuned extractor on 7B models.

---

### F6 — Novel (T2) descriptors are misrouted to Tier 1 for Llama (new failure mode)

S3 TierOK for T2 is only 62.7% — 37.3% of novel descriptor commands are sent to Tier 1
instead of Tier 2. Worst cases: smooth (20.0%), echo (44.4%), distant (50.0%).

For Qwen, T2 routing was ~99.3%. This is a Llama-specific failure: the extractor returns
T1 descriptor names for some novel acoustic commands (e.g. "add some echo" → extracted
as a T1 descriptor), routing them to Tier 1 where no rule exists, then falling to Tier 3.

This explains the S3 Novel coverage gap: Llama 60.0% vs Qwen 81.2%.

**Paper note:** Routing failure is bidirectional for Llama — some T1 go to T2, some T2
go to T1. For Qwen, only the T1→T2 direction fails. Both trace to the same extraction
prompt weakness but manifest differently.

---

### F7 — `crunchy` routes to Tier 1 correctly but achieves 0% coverage (confirmed)

crunchy TierOK=100%±0.0, crunchy Cov=0.0%±0.0 — confirmed across all 5 trials.

The Prolog rule fires but Llama translates abstract rule parameters (midGain, midFreq,
compressor.ratio) to wrong concrete API calls (eq.Band8_Frequency=14000, single call
instead of 3). Tier 1 rule execution depends on the LLM's ability to resolve abstract
parameter names to API-level names — a 7B model does not do this reliably.

For comparison, Qwen routes crunchy to Tier 2 (TierOK=0%) and gets ~31% coverage via
stochastic LLM-generated rules — ironically better than Llama's correct routing.

---

### F8 — softer and distorted succeed in Llama S3 but fail in Qwen S3

softer: Llama S3-Cov=100.0%±0.0, Qwen S3-Cov=0.0%±0.0
distorted: Llama S3-Cov=56.7%±8.2, Qwen S3-Cov=0.0%±0.0

Both descriptors route to Tier 1 for Llama (TierOK=100%) and Llama correctly translates
the Prolog rules into API calls. For Qwen, both are misrouted to Tier 2 and the LLM-
generated rules fail. This shows Tier 1 execution can succeed for a 7B model when the
Prolog rule maps to simpler or more familiar API parameters.

**Paper note:** Llama and Qwen complement each other at the descriptor level. Use softer
and distorted as examples of Tier 1 success for Llama; use shinier and lighter as examples
of Tier 1 success for Qwen.

---

### F9 — Unified comparison: Llama wins functional, Qwen wins subjective

| Metric                    | Llama          | Qwen           |
| ------------------------- | -------------- | -------------- |
| Best functional (C7 Jacc) | 0.791±0.022    | 0.749±0.035    |
| C6 STE-ICL Jacc           | 0.789±0.031    | 0.708±0.055    |
| C5 baseline Jacc          | 0.482          | 0.664          |
| Memory effect             | +0.075 (helps) | −0.168 (hurts) |
| S3 overall Cov            | 58.4%          | 70.2%          |
| S3 Known Cov              | 55.9%          | 53.8%          |
| S3 Novel Cov              | 60.0%          | 81.2%          |

Llama has stronger STE functional performance (C6/C7 better than Qwen) but weaker
subjective coverage overall. The S3 Known gap is small (Llama slightly better). The
S3 Novel gap is large (Qwen +21.2%) and is explained entirely by the T2→T1 misrouting
issue — if routing were fixed, Llama's Novel coverage would likely be competitive.

Both models share the same S1 Known failure (~0%) and the same root cause for routing
issues (Gemini-tuned extractor not transferring reliably to 7B models).
