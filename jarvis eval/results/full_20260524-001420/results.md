╔════════════════════════════════════════════════════════════╗
║ RESULTS ║
╚════════════════════════════════════════════════════════════╝

━━━ TABLE 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

─── TABLE 1: DUAL-PATH ABLATION ───

Condition Func-Succ% Func-Jacc Func-Xact% AvgAtt │ Subj-Cov% Subj-Dir% ParamJ TypeJ
───────────────────────────────────────────────────────────────────────────────────────────
(a) all-LLM 99.0 0.783 74.0 1.00 │ 40.9 75.7 0.159 0.349
(b) STE-func 97.0 0.923 90.0 1.40 │ 40.9 75.7 0.159 0.349
(c) LLM-subj 99.0 0.783 74.0 1.00 │ 76.0 98.8 0.611 0.628
(d) full sys 97.0 0.923 90.0 1.40 │ 76.0 98.8 0.611 0.628

─── TIER DISTRIBUTION (subjective) ───

Condition Tier1(Prolog) Tier2(LLM-Prolog) Tier3(Fallback) Failed  
──────────────────────────────────────────────────────────────────
(a) all-LLM 0.0% 0.0% 0.0% 100.0%  
(b) STE-func 0.0% 0.0% 0.0% 100.0%  
(c) LLM-subj 41.0% 59.0% 0.0% 0.0%  
(d) full sys 41.0% 59.0% 0.0% 0.0%

─── KEY COMPARISONS ───

STE contribution (d) vs (c): functional success: -2.0%
Logic-LM contrib (d) vs (b): subjective coverage: +35.1%
Full system (d) vs (a): subjective dir accuracy: +23.2%
Full system (d) vs (a): functional success: -2.0%

━━━ TABLE 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

─── HEADLINE TABLE ───

## Condition Disc. Mem Succ% AvgAtt Jacc ExactSig%

STE verbose on 97.0 1.40 0.923 90.0
STE verbose off 93.0 1.98 0.910 89.0
STE sparse on 62.0 1.98 0.565 53.0
STE sparse off 49.0 2.55 0.372 30.0
LLM-only baseline verbose on 99.0 1.00 0.783 74.0

─── ATTEMPTS BY POSITION WITHIN SESSION ───

         v-memon      v-memoff     s-memon      s-memoff     baseline

pos 0: 1.95 1.90 2.45 2.55 1.00
pos 1: 1.30 2.00 2.15 2.60 1.00
pos 2: 1.25 2.10 1.75 2.50 1.00
pos 3: 1.25 1.90 1.85 2.50 1.00
pos 4: 1.25 2.00 1.70 2.60 1.00

─── KEY COMPARISONS ───

Memory benefit (verbose, off - on): 1.98 - 1.40 = +0.58 attempts
Memory benefit (sparse, off - on): 2.55 - 1.98 = +0.57 attempts
Sparse cost (s+mem - v+mem): 1.98 - 1.40 = +0.58 attempts
Convergence (|verbose+mem - sparse+mem|): 0.58 attempts
→ Sparse+memory plateaus above verbose. Memory cant fully replace error-message schema leakage.
STE vs baseline: success +-2.0%, attempts +0.40
