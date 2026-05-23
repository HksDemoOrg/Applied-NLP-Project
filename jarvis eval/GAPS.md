# Paper vs Implementation Gaps

Issues to address before submission. Ordered by effort required.

---

## 1. Tier 1 uses keyword matching, not LLM extraction (paper claims LLM)

**What the paper says:**
> "An LLM extracts a formal goal predicate from the command (e.g., `goal(darker, instrument(kick))`)."

**What is implemented:**
`extract_descriptor()` in `backend/api/server.py` does substring matching against a static list (`DESCRIPTOR_PATTERNS`). No LLM call is made at Tier 1.

**Why it matters:**
Negations and contrasts break silently. "Sound is too muddy, make it clean" matches `muddy` and applies the wrong rule. The eval dataset uses clean, unambiguous commands so the current benchmark numbers are unaffected — but the claim in the paper is incorrect.

**Fix:**
Replace `extract_descriptor()` with a targeted LLM call returning `{"descriptor": "<atom>", "channels": [...]}`. Prolog solver and all downstream logic stay unchanged.

**Impact on results:** None on current numbers. Must fix before demo or production use.

---

## 2. SocialFX Prolog validation has mismatches — report honestly

**Result:** 5/9 descriptors agree directionally. Full data in `data/prolog_direction_validation_results.txt`.

**Mismatches:**
- `lighter`: reverb wet and decay both disagree (SocialFX says increase, Prolog says decrease)
- `softer`: compressor ratio and attack disagree
- `distorted`: compressor threshold disagrees (SocialFX: decrease, Prolog: increase)

**Why mismatches exist:**
SocialFX is crowdsourced from non-expert listeners. "Lighter" to a casual listener means adding reverb (increase wet); in production practice it means reducing low frequencies and reverb tail (decrease). The Prolog rules reflect production convention.

**EQ validation skipped** entirely — SocialFX uses raw frequency bands incompatible with our 4 abstract EQ params. Acknowledged as limitation.

**Fix:** Update Section 3/5 in the paper to report the 5/9 rate, explain the production vs listener convention divergence, and name the EQ limitation explicitly.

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

## 5. "20% manually reviewed" claim has no supporting evidence

**What the paper says (Section 3):**
"Twenty percent of all commands are manually reviewed for quality."

**Current state:**
The functional dataset was generated programmatically; the subjective dataset was LLM-generated. No manual review log exists.

**Fix (pick one):**
- Review ~40 commands (20 functional + 20 subjective) and note it was done.
- Remove the sentence from the paper.

---

## 6. Single trial — no confidence intervals reported

**Current state:**
Each condition was run once. All reported numbers (Succ%, Jacc, Cov%, Dir%) are from a single pass.

**What is needed:**
Run each condition 5 times and report mean ± standard deviation (or 95% CI). LLM outputs are stochastic; a single run may not be representative.

**Constraint:**
5 trials × 7 conditions × ~100 Gemini calls each = ~3500 API calls. At the free tier (20 req/min) this is infeasible without significant wait time. May need to use a locally run model (e.g., Llama 3 via Ollama) to avoid rate limits and cost.

---

## 7. Directional accuracy definition mismatch

**What the paper says:**
"We check whether the system moved the correct parameter in the correct direction... by a musically reasonable amount (within ±50% of the SocialFX median value for that descriptor)."

**What is implemented:**
`score_subjective.js` checks direction relative to plugin defaults (increase/decrease/set_absolute), not against SocialFX medians. The ±50% tolerance applies only to `set_absolute` cases.

**Fix:** Update the metric description in Section 3 to match the implementation: "direction relative to the plugin default value; for absolute-target descriptors, within ±50% of the target value."
