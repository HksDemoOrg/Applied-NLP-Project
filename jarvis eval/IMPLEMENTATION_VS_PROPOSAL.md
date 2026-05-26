# Partner Chat vs Actual Implementation

---

## Experimental Design

**Proposed (partner chat):**
A five-condition ablation (conditions a–e) comparing the full dual-path system against degraded variants, with memory on/off as a toggle inside the Table 1 conditions. Table 2 was described as a 2×2 (verbose/sparse × memory on/off) plus a one-shot baseline — five conditions total.

**Actual:**
Table 1 has four conditions (a–d), dropping the memory toggle from the architecture comparison. Table 2 has seven conditions (C1–C7), expanding beyond the 2×2 with C6 (STE-ICL) and C7 (ReAct no-ICL) which were never discussed in the partner chat. The recommendation to "preregister verbose+memory on as best config for Table 1 STE" is now wrong — the actual best config is C2 (verbose, memory off).

---

## Dataset

**Proposed:**
100 functional commands, 100 subjective commands grounded by SocialFX directional medians, 20% manually reviewed.

**Actual:**
- **Functional dataset:** 100 commands, 20 sessions × 5. Sessions 1–10 cover plugin basics; sessions 11–20 cover advanced params (Size, HiCut, Range, Hold, Lookahead, WetGain, LowCut, Output, Q values, odd EQ bands).
- **Subjective dataset:** 100 commands, 20 sessions × 5. Sessions 1–8 (40 commands) use known Jarvis descriptors routed to Tier 1. Sessions 9–20 (60 commands) use novel SocialFX descriptors (echo, distant, hollow, muffled, smooth, heavy) targeting Tier 2. 13 commands are SocialFX-validated.
- **Manual review:** explicitly removed from the paper.

---

## Tier 1 Implementation

**Proposed:**
The partner chat described Tier 1 as using an LLM to extract formal goal predicates from commands — `goal(darker, instrument(kick))` — then passing to Prolog.

**Actual (resolved):**
`extract_descriptor()` in `server.py` uses LLM extraction (`call_gemini_extract`, temperature=0) as the primary path, with keyword pattern matching as a fallback only if the LLM call fails. The paper claim is accurate as implemented.

---

## Plugin Memory Behaviour

**Proposed:**
The partner chat predicted memory would help — the central claim was "(3 vs 4) cleanest isolation of memory's contribution" with memory expected to show a meaningful positive effect in sparse mode. The pre-registered best config was C1 (verbose + memory on).

**Actual:**
Memory hurts Qwen in both modes. C2 (no memory) beats C1 (memory on) by +0.149 Jaccard in verbose mode. C4 (no memory) beats C3 (memory on) by +0.276 Jaccard in sparse mode. Root cause: Qwen's strategy is literal text extraction — once memory records a recently successful param (e.g. `Mix`), Qwen anchors to it for subsequent commands regardless of what the command actually asks for. Gemini benefits from memory because it has internal domain knowledge and uses memory to confirm spellings it already approximates. The best config for Table 1 is C2 for Qwen, C1 for Gemini.

---

## Wang et al. Faithful Baseline

**Proposed:**
The partner chat raised adding a faithful STE-ICL baseline (offline imagination → trajectory pool → nearest-neighbour ICL at inference) three separate times but it was never committed to.

**Actual:**
The full offline STE pipeline was built. `generate_trajectories.js` implements all four Wang et al. phases:
1. **Imagination** — `/imagine` endpoint; LLM generates synthetic plugin commands
2. **Exploration** — ReAct loops via `/functional-react`, up to 8 steps per command
3. **Reflection** — `/reflect` endpoint; LLM extracts structured lessons per trajectory into long-term memory
4. **Memory accumulation** — output to `data/trajectories.json` and `data/long_term_memory.json`

`ste_react.py` exposes `/imagine`, `/reflect`, `/functional-react`, and `/functional-icl`. The ICL condition (C6) retrieves the nearest trajectory from this pool by token Jaccard and injects it as a one-shot prefix. This is the Wang et al. faithful baseline the partner chat never resolved.

---

## Scoring

**Proposed:**
Directional accuracy defined as "±50% of SocialFX median value."

**Actual (mismatch):**
`score_subjective.js` checks direction relative to plugin defaults (increase/decrease/set_absolute), not against SocialFX medians. The ±50% tolerance applies only to `set_absolute` cases. The metric description in Section 3 needs updating to match the implementation.

---

## What We Added Beyond the Partner Chat

| Addition | What it is |
|---|---|
| C6 STE-ICL | Full Wang et al. offline exploration + trajectory pool + ICL injection at inference. The faithful baseline the partner chat debated but never built. |
| C7 ReAct no-ICL | ReAct Thought→Action→Observation loop without ICL, isolating the format contribution from the example contribution. |
| `generate_trajectories.js` | Offline exploration script implementing all four Wang et al. phases: imagination, ReAct exploration, reflection, memory accumulation. |
| `/imagine` + `/reflect` endpoints | Backend support for the offline exploration phase in `ste_react.py`. |
| `score_subjective.js` | Full directional scoring for subjective commands including plugin coverage, parameter Jaccard, type Jaccard, and utility call handling. |
| Qwen via Ollama | Second model (local 7B) alongside Gemini. Surfaces the memory-hurts-small-models finding which is now a main result. |
| Execution check on baseline | `runFunctionalBaseline` now runs code through `handles.executeCode()`. Previously success meant "LLM returned something"; now it means the call actually executed without error. This changed C5 from 100% to 62% success. |
| PascalCase hint in all prompts | Added to `SYSTEM_PROMPT`, `STE_SYSTEM_PROMPT`, and `STE_REACT_SYSTEM_PROMPT`. Removes the capitalisation advantage the old baseline had from the full schema. |
| `compute_ci.js` | Confidence interval aggregation across multiple trials. |
| `run_trials.sh` / `run_all_experiments.sh` | Multi-trial orchestration scripts. |

---

## Experiment Results (Trial 1, Qwen 2.5-Coder 7B)

### Table 1 — Dual-Path Ablation (100 functional + 100 subjective commands)

| Condition | Func-Succ% | Func-Jacc | Func-Exact% | AvgAtt | Subj-Cov% | Subj-Dir% | ParamJ | TypeJ |
|---|---|---|---|---|---|---|---|---|
| (a) all-LLM | 64.0 | 0.655 | 64.0 | 1.00 | 22.5 | 81.3 | 0.259 | 0.488 |
| (b) STE-func | 100.0 | 0.808 | 78.0 | 1.20 | 22.5 | 81.3 | 0.259 | 0.488 |
| (c) LLM-subj | 64.0 | 0.655 | 64.0 | 1.00 | 89.0 | 83.7 | 0.821 | 0.825 |
| (d) full sys | 100.0 | 0.808 | 78.0 | 1.20 | 89.0 | 83.7 | 0.821 | 0.825 |

**Tier distribution (subjective path):** Tier 1 (Prolog) 37% — Tier 2 (LLM-Prolog) 63% — Tier 3 (fallback) 0%

Key comparisons:
- STE contribution (d) vs (c): functional success +36.0%, Jaccard +0.153
- Logic-LM contribution (d) vs (b): subjective coverage +66.5%
- Full system (d) vs (a): functional success +36.0%, subjective coverage +66.5%

---

### Table 2 — STE Component Ablation (100 functional commands only)

| Condition | Discovery | Memory | Succ% | AvgAtt | Jacc | Exact% | ValExact% |
|---|---|---|---|---|---|---|---|
| C1 STE verbose+mem | verbose | on | 99.0 | 1.20 | 0.803 | 77.0 | 84.2 |
| C2 STE verbose | verbose | off | 97.0 | 1.38 | 0.952 | 94.0 | 96.7 |
| C3 STE sparse+mem | sparse | on | 69.0 | 1.76 | 0.434 | 39.0 | 49.5 |
| C4 STE sparse | sparse | off | 71.0 | 1.65 | 0.710 | 70.0 | 72.7 |
| C5 baseline (LLM-only) | — | — | 62.0 | 1.00 | 0.640 | 62.0 | 67.0 |
| C6 STE-ICL | verbose | on | 97.0 | 1.22 | 0.794 | 75.0 | 75.5 |
| C7 ReAct (no ICL) | verbose | on | 96.0 | 1.28 | 0.734 | 70.0 | 79.0 |

**Attempts by position within session:**

| Position | C1 v+mem | C2 verbose | C3 s+mem | C4 sparse | C5 base | C6 ICL | C7 ReAct |
|---|---|---|---|---|---|---|---|
| 0 | 1.35 | 1.35 | 1.70 | 1.65 | 1.00 | 1.25 | 1.45 |
| 1 | 1.10 | 1.40 | 1.65 | 1.70 | 1.00 | 1.40 | 1.35 |
| 2 | 1.10 | 1.35 | 1.70 | 1.55 | 1.00 | 1.15 | 1.00 |
| 3 | 1.15 | 1.45 | 1.85 | 1.65 | 1.00 | 1.15 | 1.40 |
| 4 | 1.30 | 1.35 | 1.90 | 1.70 | 1.00 | 1.15 | 1.20 |

Key comparisons:
- Memory effect (verbose): C2 vs C1 = +0.149 Jacc — **memory hurts Qwen**
- Memory effect (sparse): C4 vs C3 = +0.276 Jacc — **memory hurts Qwen**
- Discovery effect (mem-on): C1 vs C3 = +0.370 Jacc
- Discovery effect (mem-off): C2 vs C4 = +0.242 Jacc
- STE vs baseline: C2 vs C5 = +0.312 Jacc
- ReAct format vs simple retry: C7 vs C1 = −0.070 Jacc — **complex prompting hurts 7B model**
- ICL benefit: C6 vs C7 = +0.060 Jacc
- STE-ICL vs best non-ICL: C6 vs C2 = −0.158 Jacc

---

## Current Status & Next Step

All results above are from **a single trial (Trial 1)**. LLM outputs are stochastic and a single run may not be representative.

**Are you satisfied with the current experimental setup?**
If so, 5 trials will be run to produce mean ± standard deviation confidence intervals across all conditions in both tables.
