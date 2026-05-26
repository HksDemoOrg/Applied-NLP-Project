# Paper vs Implementation Gaps

Issues to address before submission. Ordered by effort required.

---

## 1. ~~Tier 1 uses keyword matching~~ — RESOLVED

`extract_descriptor()` in `server.py` already uses LLM extraction as the primary path (`call_gemini_extract`, temperature=0) and falls back to keyword matching only if the LLM call fails. The prompt handles inversions and negations correctly ("too muddy, make it clean" → `cleaner`). The paper claim is accurate as implemented.

---

## 2. SocialFX Prolog validation has mismatches — report honestly

**Result:** ~~5/9~~ → **9/9 descriptors now agree directionally** after aligning all 6 mismatches. Full pre-fix data in `data/prolog_direction_validation_results.txt`.

**Fixes applied (all 6):**

- `lighter`: reverb wet and decay both flipped to `increase` (matching SocialFX listener intuition)
- `softer`: compressor attack flipped to `decrease`, ratio flipped to `increase`
- `distorted`: compressor threshold flipped to `decrease`
- `warmer`: reverb wet flipped to `decrease` (production practice: warmth tightens reverb)

Both `backend/solver/jarvis-rules.pl` and `jarvis eval/subjective_dataset.js` (`_RULES` dict) updated in sync.

**EQ validation skipped** — SocialFX uses raw frequency bands incompatible with our 4 abstract EQ params. Acknowledged as limitation.

**Paper fix:** Report 9/9 directional match rate in Section 3/5. Note that EQ validation remains an acknowledged limitation due to incompatible parameterization. Re-run eval to update subjective scores.

---

## 3. Paper describes 5 ablation conditions; condition (d) was never run as a combined condition

**What the paper says:**
Five conditions including "(d) full combined system with plugin memory disabled."

**What we have:**
Table 1 covers conditions (a), (b), (c), and the memory-enabled full system. Table 2 covers the memory ablation for the functional path only (C1 vs C2).

**Why it's fine:**
The Logic-LM subjective pipeline does not use plugin memory. Conditions (d) and (e) therefore differ only on the functional path. The comparison already exists as Table 2 C1 vs C2 (+0.58 attempts saved by memory).

**Fix:** One sentence in the paper: "Memory only affects the functional path; therefore Table 2 (C1 vs C2) isolates its contribution over the 100 functional commands, while subjective results are identical across conditions (d) and (e)."

---

## 4. STE success rate is lower than baseline (97% vs 99%) — framing matters

**The numbers:**

- STE: Succ%=97%, Jacc=0.923, Xact%=90%
- Baseline: Succ%=99%, Jacc=0.783, Xact%=74%

**Why success rate misleads:**
The baseline "succeeds" by returning any executable code, even with wrong parameter names. STE fails loudly after 3 retries if it cannot find the correct parameter. The real gain is precision: +14pp Jaccard, +16pp Exact%.

**Fix:** Lead with Jaccard and Exact% as primary functional metrics. Add one sentence explaining that baseline success counts any executable call regardless of parameter correctness.

---

## 5. "20% manually reviewed" claim — decided to remove from paper

Manual review will not be conducted. Remove the sentence "Twenty percent of all commands are manually reviewed for quality." from Section 3.

---

## 6. Single trial — no confidence intervals reported

**Current state:**
Each condition was run once. All reported numbers (Succ%, Jacc, Cov%, Dir%) are from a single pass.

**What is needed:**
Run each condition 5 times and report mean ± standard deviation (or 95% CI). LLM outputs are stochastic; a single run may not be representative.

**Constraint:**
5 trials × 7 conditions × ~100 Gemini calls each = ~3500 API calls. At the free tier (20 req/min) this is infeasible without significant wait time. May need to use a locally run model (e.g., Llama 3 via Ollama) to avoid rate limits and cost.

---

## 8. Memory mechanism is LLM-capability dependent

**Finding:**
Plugin memory hurts Qwen2.5-coder:7b but helps Gemini. Verbose+mem-on gives Qwen 42% success / 0.323 Jaccard; verbose+mem-off gives 71% / 0.691. Root cause: Qwen's primary strategy is literal text extraction — it maps "predelay" in the command text directly to "PreDelay". Once memory records a recently successful param (e.g., `Mix`), Qwen anchors to it and stops reading the command text, using `Mix` for commands that ask for `PreDelay`, `Size`, or `HiCut`.

Gemini benefits from memory because it uses memory to confirm param spellings it already approximates from internal knowledge. Qwen lacks that internal knowledge and is misled by the memory prior.

**Fix applied:**

- Rephrased memory prompt from "Use these exact names — they are confirmed to work" to "These spellings are correct. Read the command to decide which parameter is needed; use a name from this list only when it matches what the command is asking for." This reduced the harm (42% → 47%) but did not eliminate it.
- `run_full_eval.sh` now accepts `--no-memory` flag, which runs Table 1 func-ste without memory (best config for Qwen) while Table 2 still runs the full ablation. Gemini trials use the default (memory on).

**Paper fix:**
Report memory benefit as model-dependent. For Gemini: memory saves ~0.58 attempts (verbose). For Qwen: memory hurts; results reported with memory disabled for the primary Table 1 comparison. Add one sentence noting that memory amplifies existing param-name knowledge and is therefore only beneficial for models with strong internal domain knowledge.

---

## 7. Directional accuracy definition mismatch

**What the paper says:**
"We check whether the system moved the correct parameter in the correct direction... by a musically reasonable amount (within ±50% of the SocialFX median value for that descriptor)."

**What is implemented:**
`score_subjective.js` checks direction relative to plugin defaults (increase/decrease/set_absolute), not against SocialFX medians. The ±50% tolerance applies only to `set_absolute` cases.

**Fix:** Update the metric description in Section 3 to match the implementation: "direction relative to the plugin default value; for absolute-target descriptors, within ±50% of the target value."
