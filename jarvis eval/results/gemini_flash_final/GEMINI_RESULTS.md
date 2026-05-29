# Gemini Flash Preview — Final Results (3 Trials)

## How to get the numbers

Run from `jarvis eval/`:

```bash
# Full CI tables (Table 1, 2, 3 + Known/Novel split)
node compute_ci.js results/gemini_flash_final 3

# Per-descriptor breakdown with CI
node analyze_descriptors.js results/gemini_flash_final 3

# Any single trial (replace 1 with trial number)
node compare_results.js results/gemini_flash_final/trial_1/functional
node compare_subjective.js results/gemini_flash_final/trial_1/subjective
```

---

## TABLE 1 — Dual-Path Ablation

_Source: `node compute_ci.js results/gemini_flash_final 3` → TABLE 1 section_

```
━━━ TABLE 1 — Dual-path ablation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
(4 conditions: cross-product of functional path × subjective path)

Condition    Func-Succ%      Func-Jacc       │ Subj-Cov%      Subj-Dir%
─────────────────────────────────────────────┼──────────────────────────
(a) all-LLM  71.7 ± 0.5      0.706 ± 0.004   │ 36.6 ± 0.2      82.2 ± 3.4
(b) STE-func 99.0 ± 0.0      0.962 ± 0.013   │ 36.6 ± 0.2      82.2 ± 3.4
(c) LLM-subj 71.7 ± 0.5      0.706 ± 0.004   │ 71.2 ± 1.4      95.4 ± 0.9
(d) full sys 99.0 ± 0.0      0.962 ± 0.013   │ 71.2 ± 1.4      95.4 ± 0.9

```

---

## TABLE 2 — STE Functional Ablation (C1–C7)

_Source: `node compute_ci.js results/gemini_flash_final 3` → TABLE 2 section_

```
━━━ TABLE 2 — Functional STE ablation (C1–C7) ━━━━━━━━━━━━━━━━━━━━━
Condition             Succ%           Jacc            Xact%           Attempts
───────────────────────────────────────────────────────────────────────────────
C1 verbose mem:on     99.0 ± 0.0       0.962 ± 0.013    95.7 ± 1.7       1.14 ± 0.00
C2 verbose mem:off    100.0 ± 0.0      0.959 ± 0.018    93.7 ± 2.5       1.34 ± 0.02
C3 sparse  mem:on     73.7 ± 1.2       0.679 ± 0.007    66.0 ± 0.8       1.54 ± 0.03
C4 sparse  mem:off    74.0 ± 0.0       0.676 ± 0.010    65.3 ± 1.2       1.56 ± 0.01
C5 baseline           71.7 ± 0.5       0.706 ± 0.004    69.3 ± 0.5       1.00 ± 0.00
C6 STE-ICL            98.3 ± 1.2       0.968 ± 0.019    96.7 ± 1.7       1.11 ± 0.04
C7 ReAct              80.7 ± 0.5       0.787 ± 0.005    78.7 ± 0.5       1.13 ± 0.02

```

---

## TABLE 3 — Subjective Logic-LM Ablation

_Source: `node compute_ci.js results/gemini_flash_final 3` → TABLE 3 section + Known/Novel split_

```
━━━ TABLE 3 — Subjective Logic-LM ablation ━━━━━━━━━━━━━━━━━━━━━━━━
Condition             Cov%            Dir%            ParamJ          TypeJ
────────────────────────────────────────────────────────────────────────────
S1 LLM-baseline       36.6 ± 0.2       82.2 ± 3.4       0.195 ± 0.006    0.376 ± 0.003
S2 Logic-LM(T2)       71.1 ± 0.9       93.6 ± 1.0       0.468 ± 0.005    0.531 ± 0.010
S3 3-tier JARVIS      71.2 ± 1.4       95.4 ± 0.9       0.488 ± 0.021    0.533 ± 0.015

  Known (Sessions 1–8) vs Novel (Sessions 9–20):
  Condition             Group   Cov%            Dir%
  ─────────────────────────────────────────────────────────────────
  S1 LLM-baseline       Known   10.3 ± 0.2       79.7 ± 7.6
  S1 LLM-baseline       Novel   54.2 ± 0.3       83.1 ± 2.1
  S2 Logic-LM(T2)       Known   81.9 ± 0.9       89.0 ± 2.3
  S2 Logic-LM(T2)       Novel   63.9 ± 1.7       97.5 ± 1.0
  S3 3-tier JARVIS      Known   86.8 ± 2.0       92.7 ± 1.1
  S3 3-tier JARVIS      Novel   60.8 ± 1.2       97.7 ± 0.9


```

---

## Per-Descriptor Breakdown

_Source: `node analyze_descriptors.js results/gemini_flash_final 3` → all METRIC sections and SUMMARY_

**Note on Metric 2 (TierOK%) and Metric 3 (Both):** Only meaningful for S3 3-tier JARVIS.
S2 Logic-LM(T2) has no Tier 1 — everything goes to Tier 2 by architecture, so T1 descriptors
trivially show 0% and T2 descriptors trivially show ~100%. S1 correctly shows n/a (no routing).

**Note on TierOK std:** Unlike Ollama models (temperature=0, fully deterministic routing),
Gemini uses temperature>0 so routing is stochastic. Some T1 descriptors route to Tier 1 in
1 or 2 out of 3 trials, yielding std=47.1 (binary 0/100 outcomes across trials). This reflects
genuine extraction stochasticity, not sampling noise.

```
╔══════════════════════════════════════════════════════════════════╗
║  Per-Descriptor Analysis  (mean ± std,  N = 3 trials)           ║
╚══════════════════════════════════════════════════════════════════╝

━━━ METRIC 1 — API Accuracy (Cov% / Dir%) ━━━━━━━━━━━━━━━━━━━━━━━━━━━

  (format: mean±std%)

Descriptor       T     S1-LLM-Cov   S1-LLM-Dir S2-LogicLM-Cov S2-LogicLM-Dir S3-3tier-Cov S3-3tier-Dir
──────────────────────────────────────────────────────────────────────────────────────────────────────
darker           1        0.0±0.0      0.0±0.0     70.0±0.0    100.0±0.0    78.3±16.5    100.0±0.0
brighter         1        0.0±0.0      0.0±0.0     64.8±2.6    100.0±0.0    74.1±18.3    100.0±0.0
shinier          1        0.0±0.0      0.0±0.0     77.8±3.9    77.8±10.4    100.0±0.0    100.0±0.0
warmer           1        0.0±0.0      0.0±0.0    75.6±11.3     91.7±0.0    80.0±14.4     97.2±3.9
lighter          1        2.2±3.1    33.3±47.1     75.6±8.3     76.9±5.7     64.4±3.1     62.0±3.5
punchier         1       50.0±0.0     72.2±4.5     77.8±4.5     52.2±1.6    100.0±0.0    100.0±0.0
softer           1       26.7±5.4    72.2±28.3     68.9±8.3     84.3±5.2     93.3±9.4    91.7±11.8
louder           1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0
quieter          1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0
crispy           1       35.6±3.1    83.3±13.6     84.4±8.3     82.0±3.1     71.1±3.1     77.8±3.9
crunchy          1       11.1±0.0    100.0±0.0     88.9±9.1     88.9±9.1     92.6±5.2     74.1±5.2
distorted        1        0.0±0.0      0.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0
muddy            1       11.1±3.1    83.3±23.6     84.4±8.3    100.0±0.0     77.8±8.3    100.0±0.0
echo             2      100.0±0.0     92.1±0.7    100.0±0.0    100.0±0.0    100.0±0.0    100.0±0.0
distant          2       98.3±2.4    100.0±0.0    100.0±0.0    100.0±0.0     98.3±2.4    100.0±0.0
hollow           2       79.2±1.2     56.3±5.1     93.3±4.7     96.7±4.7     93.3±2.4     98.3±2.4
muffled          2        0.0±0.0      0.0±0.0     43.9±5.7     90.8±4.1     34.8±5.7     88.2±4.3
smooth           2       56.7±4.7     79.0±3.4     51.7±2.4    100.0±0.0     43.3±6.2    100.0±0.0
heavy            2        0.8±1.2    16.7±23.6      0.0±0.0      0.0±0.0      1.7±2.4    33.3±47.1

━━━ METRIC 2 — Tier Routing Accuracy (TierOK%) ━━━━━━━━━━━━━━━━━━━━━━

  Expected tier: T1 for known descriptors, T2 for novel.
  S1-LLM has no tier routing → n/a

Descriptor       T    S1-LLM-TierOK S2-LogicLM-TierOK S3-3tier-TierOK
─────────────────────────────────────────────────────────────────────
darker           1              n/a        0.0±0.0      33.3±47.1
brighter         1              n/a        0.0±0.0      33.3±47.1
shinier          1              n/a        0.0±0.0      100.0±0.0
warmer           1              n/a        0.0±0.0      33.3±47.1
lighter          1              n/a        0.0±0.0        0.0±0.0
punchier         1              n/a        0.0±0.0      100.0±0.0
softer           1              n/a        0.0±0.0      66.7±47.1
louder           1              n/a        0.0±0.0        0.0±0.0
quieter          1              n/a        0.0±0.0        0.0±0.0
crispy           1              n/a        0.0±0.0        0.0±0.0
crunchy          1              n/a        0.0±0.0        0.0±0.0
distorted        1              n/a        0.0±0.0        0.0±0.0
muddy            1              n/a        0.0±0.0        0.0±0.0
echo             2              n/a      100.0±0.0       88.9±0.0
distant          2              n/a      100.0±0.0      100.0±0.0
hollow           2              n/a      100.0±0.0      100.0±0.0
muffled          2              n/a      100.0±0.0      100.0±0.0
smooth           2              n/a      100.0±0.0      100.0±0.0
heavy            2              n/a      100.0±0.0      100.0±0.0

━━━ METRIC 3 — Combined (correct tier AND Cov > 0) ━━━━━━━━━━━━━━━━━━

Descriptor       T      S1-LLM-Both S2-LogicLM-Both  S3-3tier-Both
──────────────────────────────────────────────────────────────────
darker           1              n/a        0.0±0.0      33.3±47.1
brighter         1              n/a        0.0±0.0      33.3±47.1
shinier          1              n/a        0.0±0.0      100.0±0.0
warmer           1              n/a        0.0±0.0      33.3±47.1
lighter          1              n/a        0.0±0.0        0.0±0.0
punchier         1              n/a        0.0±0.0      100.0±0.0
softer           1              n/a        0.0±0.0      66.7±47.1
louder           1              n/a        0.0±0.0        0.0±0.0
quieter          1              n/a        0.0±0.0        0.0±0.0
crispy           1              n/a        0.0±0.0        0.0±0.0
crunchy          1              n/a        0.0±0.0        0.0±0.0
distorted        1              n/a        0.0±0.0        0.0±0.0
muddy            1              n/a        0.0±0.0        0.0±0.0
echo             2              n/a      100.0±0.0       88.9±0.0
distant          2              n/a      100.0±0.0      100.0±0.0
hollow           2              n/a      100.0±0.0      100.0±0.0
muffled          2              n/a      78.8±11.3       66.7±8.6
smooth           2              n/a       90.0±0.0       76.7±4.7
heavy            2              n/a        0.0±0.0        3.3±4.7

━━━ SUMMARY — Known (T1) vs Novel (T2) descriptors ━━━━━━━━━━━━━━━━━━

  S1-LLM:
    Known (T1)    Cov=10.3±0.2  Dir=79.7±7.6
    Novel (T2)    Cov=54.2±0.3  Dir=83.1±2.1

  S2-LogicLM:
    Known (T1)    Cov=81.9±0.9  Dir=89.0±2.3  TierOK=0.0±0.0  Both=0.0±0.0
    Novel (T2)    Cov=63.9±1.7  Dir=97.5±1.0  TierOK=100.0±0.0  Both=77.8±2.1

  S3-3tier:
    Known (T1)    Cov=86.8±2.0  Dir=92.7±1.1  TierOK=28.3±8.2  Both=28.3±8.2
    Novel (T2)    Cov=60.8±1.2  Dir=97.7±0.9  TierOK=98.3±0.0  Both=72.2±0.8


```

---

## Findings

### F1 — C6 STE-ICL is the best functional condition; tied with C1 within std

C6 (0.968±0.019) and C1 (0.962±0.013) are effectively tied — the 0.006 difference is within
both stds. C6 has slightly higher variance because it depends on per-trial model-specific
trajectories, which vary by exploration run.

Unlike Qwen (C6≈C5, ICL harmful) and Llama (C6≈C7, ICL neutral), Gemini's exploration
trajectories are semantically correct — it knows that `Mix` controls reverb wetness,
`midFreq` maps to a specific EQ band, etc. This validates the STE-ICL design: ICL works
when the exploration model is capable enough to generate semantically correct trajectories,
not just syntactically valid ones.

**Paper note:** The three models confirm a capability threshold for STE-ICL: Qwen 7B fails
(wrong parameter semantics during exploration), Llama 8B passes (C6≈C7, ICL gives no
additional benefit over ReAct), Gemini Flash exceeds it (C6 > C1 > C7).

---

### F2 — Memory effect is minimal and positive (+0.003 Jacc, C1 vs C2)

C1 (verbose, mem-on) outperforms C2 (verbose, mem-off) by +0.003 Jacc — negligible.
Gemini handles accumulating session context without confusion. This contrasts with Qwen
(memory hurts: −0.168 Jacc) and Llama (memory helps: +0.075 Jacc).

**Paper note:** Memory effect is model-dependent and does not scale with capability —
Qwen suffers most, Llama benefits moderately, Gemini is unaffected. Treat as a tunable
hyperparameter rather than a default-on feature.

---

### F3 — Verbose discovery >> sparse (+0.283 Jacc, C1 vs C3)

C1 vs C3: +0.283 Jacc. C2 vs C4: +0.283 Jacc. Consistent across all three models
(Qwen: +0.255, Llama: +0.385). Sparse error messages omit parameter names so even
the strongest model cannot reliably correct its mistakes between attempts.

This is a structural finding, not model-dependent: verbose feedback is necessary for the
STE retry loop to work. Sparse feedback is insufficient regardless of model capability.

---

### F4 — C7 ReAct underperforms C1 (−0.175 Jacc) — even for Gemini

C7 (0.787) < C1 (0.962): −0.175 Jacc. ReAct chain-of-thought format adds overhead without
benefit for direct API mapping tasks. Consistent across all three models. The ReAct trajectory
(think → act → observe → repeat) is more suited to multi-hop reasoning than single-step API
parameter lookup where the answer is deterministic given the error message.

---

### F5 — S1 Known-Cov = 10.3% — Tier 1 motivation holds for Gemini

Even the frontier model achieves only 10.3% on T1 known descriptors without symbolic
knowledge. The non-zero result (vs ~0% for both 7B models) reflects Gemini's stronger priors:
punchier (50%), softer (26.7%), crispy (35.6%), crunchy (11.1%) all get partial coverage from
lucky guesses. But darker, brighter, shinier, warmer, louder, quieter, distorted, muddy all
remain at 0% — multi-parameter expert combinations (EQ + compressor + velocity in specific
ratios) are not derivable from the descriptor name regardless of model capability.

**Paper note:** The 0% Qwen/Llama result is a model capability failure; the 10.3% Gemini
result is a knowledge gap. Neither result undermines the Tier 1 argument — expert rule
encoding is needed in both cases.

---

### F6 — T1 routing is stochastic for Gemini (unlike deterministic Ollama models)

Ollama models use temperature=0 (greedy decoding) — routing is fully deterministic (std=0.0).
Gemini uses temperature>0 — routing varies by trial, producing std=47.1 for binary-outcome
descriptors (0 or 100% per trial). Per-descriptor S3 TierOK across 3 trials:

- 100% (always Tier 1): shinier, punchier
- 66.7% (2/3 trials): softer
- 33.3% (1/3 trials): darker, brighter, warmer
- 0% (always Tier 2): lighter, louder, quieter, crispy, crunchy, distorted, muddy

Overall S3 Known TierOK = 28.3%±8.2. Despite low routing accuracy, Known-Cov = 86.8%
because Gemini's Tier 2 on-demand rules are accurate enough to compensate when Tier 1
is missed. The high std on coverage for darker/brighter/warmer (±16–18%) directly tracks
the routing stochasticity.

**Paper note:** Report Gemini routing stochasticity as a model-specific finding. The
determinism of Ollama (temperature=0) vs the stochasticity of the Gemini API is a
methodological difference that affects how Metric 2 (TierOK%) should be interpreted.

---

### F7 — S2 ≈ S3: Tier 2 alone sufficient for Gemini (+0.1% Cov, +1.8% Dir)

S3 vs S2: +0.1% Cov, +1.8% Dir overall; +4.9% Known-Cov (86.8% vs 81.9%). The Tier 1
marginal gain is small because Gemini generates highly accurate on-demand Prolog rules in
Tier 2 — it does not need pre-authored rules to achieve high coverage. For small models,
Tier 2 rule quality is poor so Tier 1 rules carry more weight.

**Paper note:** The contribution of Tier 1 Prolog rules is model-dependent. For a frontier
model (Gemini), Tier 2 alone achieves near-identical performance; the symbolic rules add
modest Known coverage (+4.9%). For small models, the gap is larger because their Tier 2
rules are weaker. This is consistent with the Logic-LM hypothesis: symbolic structure helps
more when the underlying model is less capable.

---

### F8 — Sparse STE degrades parameter accuracy below baseline (C3/C4 Jacc < C5)

| Condition     | Succ% | Jacc  |
| ------------- | ----- | ----- |
| C5 baseline   | 71.7  | 0.706 |
| C3 sparse+mem | 73.7  | 0.679 |
| C4 sparse     | 74.0  | 0.676 |

C3/C4 have higher success rate but lower Jacc than C5. Sparse feedback helps the model
escape "invalid parameter name" errors (higher success) but the corrected retry uses
different parameter values than Gemini's original first-attempt prediction (lower Jacc).
The sparse message nudges toward a working call, not necessarily the most accurate one.

This does not occur with verbose feedback (C1/C2 > C5) because verbose messages name
the exact wrong parameter, allowing precise targeted correction.

---

### F9 — Cross-model comparison: Gemini leads on all functional metrics and Known-Cov

| Metric                    | Gemini           | Llama          | Qwen           |
| ------------------------- | ---------------- | -------------- | -------------- |
| Best functional Jacc      | **0.968±0.019** (C6) | 0.791±0.022 (C7) | ~0.749 (C7) |
| C6 STE-ICL Jacc           | 0.968±0.019      | 0.789±0.031    | ~0.708         |
| C1 Jacc                   | **0.962±0.013**  | 0.762±0.023    | ~0.879         |
| C5 baseline Jacc          | **0.706±0.004**  | 0.482±0.008    | ~0.658         |
| Memory effect             | −0.003 (neutral) | +0.075 (helps) | −0.168 (hurts) |
| S3 overall Cov            | 71.2±1.4         | 58.4±0.7       | **~78%**       |
| S3 Known-Cov              | **86.8±2.0**     | 55.9±0.7       | ~54%           |
| S3 Novel-Cov              | 60.8±1.2         | 60.0±0.9       | **~81%**       |

Gemini leads on all functional metrics by a wide margin. For subjective: Gemini leads on
Known-Cov (86.8% vs ~54% Llama, ~54% Qwen). Qwen leads on Novel-Cov (~81% vs 60.8%
Gemini, 60.0% Llama) — Qwen correctly routes novel descriptors to Tier 2 more consistently
than the other models. Gemini and Llama have nearly identical Novel-Cov (60.8% vs 60.0%).

The Qwen Novel-Cov advantage is explained by routing: Qwen's extractor fails on T1
descriptors (sending them to Tier 2) but correctly handles T2 descriptors. Since Tier 2
LLM-generated rules are better for acoustic/novel concepts, Qwen's T2-heavy routing
accidentally helps Novel-Cov. Gemini's stochastic routing and Llama's T2→T1 misrouting
both reduce Novel coverage relative to Qwen.
