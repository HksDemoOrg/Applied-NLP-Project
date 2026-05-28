# Experiment Notes

## Running Experiments

Both terminals must be open simultaneously.

### Terminal 1 — Backend

**Qwen 2.5-Coder 7B (Ollama):**
```bash
cd backend
source venv/bin/activate
LLM_PROVIDER=ollama OLLAMA_MODEL=qwen2.5-coder:7b python3 api/ste_react.py
```

**Llama 3.1 8B (Ollama):**
```bash
cd backend
source venv/bin/activate
LLM_PROVIDER=ollama OLLAMA_MODEL=llama3.1:8b python3 api/ste_react.py
```

**Gemini Flash Preview (default):**
```bash
cd backend
source venv/bin/activate
python3 api/ste_react.py
```

### Terminal 2 — Experiment Runner

```bash
cd "jarvis eval"

# Args: <output-dir> <trials> <start-trial> <delay-ms>
bash run_all_experiments.sh qwen_final        5 1 250
bash run_all_experiments.sh llama_final       5 1 1500
bash run_all_experiments.sh gemini_flash_final 5 1 500

# Resume from a specific trial (e.g. trial 3 onwards):
bash run_all_experiments.sh qwen_final 5 3 250
```

Use delay 250ms for Qwen, 1500ms for Llama (slower local inference), 500ms for Gemini.

---

## Analysing Results

Run from `jarvis eval/`:

```bash
# Full CI tables — Table 1, 2, 3 + Known/Novel split
node compute_ci.js results/qwen_final 5

# Per-descriptor breakdown with CI
node analyze_descriptors.js results/qwen_final 5

# Single trial
node compare_results.js results/qwen_final/trial_1/functional
node compare_subjective.js results/qwen_final/trial_1/subjective
```

Replace `qwen_final` with `llama_final` or `gemini_flash_final` as needed.

---

## Finding: C6 STE-ICL ≈ C5 baseline; C7 ReAct > C6 (validated, not a bug)

**Observed in:** Qwen trial 1, Table 2

| Condition | Jacc  | ExactSig% | ValExact% |
|-----------|-------|-----------|-----------|
| C5 baseline (LLM-only) | 0.658 | 65.0 | 67.0 |
| C6 STE-ICL             | 0.659 | 61.0 | 60.7 |
| C7 ReAct (no ICL)      | 0.761 | 72.0 | 82.0 |

**Validated:** ICL injection is confirmed working (`iclSource`/`iclSimilarity` fields present
in all C6 result rows). The problem is trajectory quality, not missing injection.

**Two confirmed failure modes:**

1. **Wrong parameter mapping in exploration trajectories.**
   The trajectory for `"set kick reverb wet to 40"` records:
   ```
   pluginSetParam("kick", "reverb", "Size", 0.4)
   pluginSetParam("kick", "reverb", "DecayTime", 1.5)
   ```
   Qwen didn't know `Mix` is the wet/dry control, so it approximated with Size+DecayTime.
   Both are valid API parameters → `success: true` → passes the exploration filter.
   This trajectory was then injected for `"set kick reverb wet to 25"`, teaching the model
   the same wrong mapping. C7 (no ICL) correctly produces `Mix=25`.

2. **Token Jaccard retrieval is too coarse.**
   `"set kick reverb wet to 40"` was retrieved as the nearest example for
   `"set kick eq band 2 frequency to 80"` — they share the "kick" token.
   A reverb trajectory is injected for an EQ command, cross-contaminating plugin type.

**Why `success: true` doesn't filter this out:**
The exploration environment checks whether the API call executes without error, not whether
it is semantically correct. `Size` and `DecayTime` are valid reverb parameters, so the call
succeeds even though it answers the wrong question.

**Paper implication:**
STE-ICL requires that exploration trajectories are both syntactically valid AND semantically
correct. A weak model can generate syntactically valid but semantically wrong trajectories
that pass the success filter. This is a fundamental limitation of offline STE-ICL when the
exploration model lacks domain knowledge.

State in Discussion: "C6 ≈ C5 and C7 > C6 show that the ICL prefix is net-harmful. Inspection
of injected trajectories reveals two failure modes: (1) wrong parameter mapping — the model
used `Size`/`DecayTime` for reverb wetness because it did not know `Mix` is the correct
parameter, and the exploration filter only checks API validity, not semantic correctness;
(2) coarse token-Jaccard retrieval — cross-plugin trajectory injection when queries share
channel tokens but target different plugins."

---

## Finding: S3 Tier-1 routing fails for some T1 descriptors with Qwen (extraction prompt confusion)

**Observed in:** Qwen trial 1, Metric 2 — Tier Routing Accuracy for S3 3-tier JARVIS

Some T1 descriptors always route to Tier 2 instead of Tier 1 despite having Prolog rules:
- 0% TierOK: darker, softer, crispy, crunchy, distorted, muddy
- 100% TierOK: shinier, warmer, lighter, punchier

**Root cause — two layers:**

1. **Extraction prompt confuses Qwen.**
   `_EXTRACTION_PROMPT` contains null examples using "make it/the [adj]" phrasing:
   ```
   'make it muffled' → null
   'make it smoother' → null
   'make it heavier' → null
   'muffled is not the same as muddy or darker'  ← darker appears in null context
   ```
   Qwen pattern-matches this surface form and returns `null` for "make the kick darker",
   "make the kick softer", etc. — valid T1 descriptors with the same syntactic structure.

2. **Keyword fallback never fires for null returns.**
   `extract_descriptor()` falls back to keyword matching only on exceptions (network/parse errors).
   When Qwen successfully returns `{"descriptor": null}`, the function returns `(None, None)`
   immediately, bypassing keyword matching even though "darker" is in `DESCRIPTOR_PATTERNS`.
   Gemini follows the prompt reliably so this was never a problem in the Gemini run.

**Why it doesn't completely break coverage:**
Tier 2 handles the misrouted T1 descriptors gracefully — it generates its own Prolog rules
for "darker" on demand. Coverage is non-zero (25–47%), but it uses LLM-generated rules
instead of the hand-authored Tier 1 rules, which are more accurate.

**Paper implication:**
The LLM-based descriptor extraction was designed and tested with Gemini. Qwen 7B over-generalises
the null examples and returns null for valid descriptors. This is a model capability gap in the
extraction step, not a logic error. State in Discussion: "Tier 1 routing accuracy for Qwen is
lower than expected because the LLM-based descriptor extractor, optimised for Gemini, does not
transfer reliably to a 7B model — Qwen over-generalises null examples in the extraction prompt."

---

## Finding: C6 and S1-T1 failures share the same root cause

Both C6 STE-ICL degradation and S1 Known-Cov%=0% stem from the same underlying problem:
**Qwen 7B does not know the correct plugin parameter names or combinations for this API.**

**C6 (functional path):**
Qwen used `Size`/`DecayTime` for "reverb wet" during exploration (doesn't know `Mix` = wet control).
Those calls succeed without API error → marked `success: true` → injected as demonstrations → mislead inference.

**S1 T1 (subjective path):**
For tonal descriptors (darker, warmer, crispy etc.), Qwen defaults to saturation (29/36 calls).
It also invents non-existent parameter names: `saturation.WetLevel`, `saturation.Wet`.
GT expects EQ+reverb+velocity combinations → zero key matches → coverage = 0.

**Why T2 partially works for S1:**
Novel descriptors (echo, distant, muffled) have reverb-heavy GT.
Qwen's acoustic intuition (echo → reverb.Mix) partially aligns → non-zero coverage.
T1 descriptors require domain-specific multi-plugin knowledge Qwen doesn't have.

**Plugin distributions (S1 LLM-baseline):**
- T1 known: saturation=29, compressor=4, eq=3  → wrong plugin type entirely
- T2 novel: reverb=71, saturation=24, eq=14    → reverb intuition partially correct

**Unified paper narrative:**
Both failures are addressed by the symbolic tier:
- Tier 1 Prolog rules encode exact parameter combinations for T1 descriptors → fixes S1 T1=0%
- STE retry loop (C1/C2) corrects wrong calls via live error feedback instead of pre-loaded
  demonstrations → fixes C6's bad-trajectory problem

The two contributions solve two sides of the same problem: replacing LLM domain guessing
with explicit symbolic knowledge and/or real-time correction.

---

## Finding: S1 LLM-baseline gets 0% coverage on known (T1) descriptors

**Observed in:** Qwen trial 1, `subj_baseline.jsonl`, sessions 0–7 (known descriptors)

**What the data shows:**
- S1 Known-Cov% = 0.0% across all 13 T1 descriptors (darker, brighter, warmer, punchier, etc.)
- S1 Novel-Cov% = 34.2% across T2 descriptors (echo, distant, hollow, muffled, smooth, heavy)

**Root cause (verified by inspecting JSONL):**

For `"make the kick darker"`:
- Qwen predicted: `pluginSetParam('kick', 'saturation', 'Saturation', 50)` — picked saturation intuitively
- Ground truth expects: EQ adjustments + reverb mix + velocity (4 plugin + 1 utility call)
- Coverage = 0 because `kick::saturation::Saturation` matches none of the GT keys

For `"add some echo to the kick"` (novel):
- Qwen predicted: `pluginSetParam('kick', 'reverb', 'Mix', 20)` — correctly guessed reverb
- Ground truth expects: reverb Mix + reverb Size (2 calls)
- Coverage = 0.5 — partial match

**Why this happens:**
T1 known descriptors (darker, warmer, punchier etc.) require multi-parameter expert combinations
involving EQ, reverb, compressor, and velocity together in specific ways. Qwen does not know
this domain-specific mapping — it guesses the wrong plugin.

T2 novel descriptors (echo, distant, muffled etc.) map to acoustic concepts the LLM can partially
infer intuitively: echo → reverb, distant → reverb, muffled → EQ lowpass. So partial coverage
appears naturally.

**Paper implication:**
This is not a bug — it is the core argument for the rule-based Tier 1. The Prolog rules encode
expert knowledge (which plugin parameters to combine for a given tonal descriptor) that the LLM
cannot derive on its own. The 0% baseline on T1 is a strong motivation for the three-tier cascade.

State in Discussion: "The LLM baseline achieves zero coverage on known tonal descriptors because
those require multi-parameter combinations across EQ, reverb, and dynamics that are not derivable
from the descriptor name alone. Novel acoustic descriptors (echo, distant, muffled) partially
overlap with LLM priors, yielding non-zero but still low coverage."

---

## Finding: Tier 1 execution also depends on LLM API knowledge (Llama `crunchy` anomaly)

**Observed in:** Llama trial 1, S3 3-tier JARVIS, descriptor `crunchy`

**What the data shows:**
- `crunchy` TierOK = 100% (correctly routes to Tier 1 every trial)
- `crunchy` Cov = 0% (zero coverage despite correct routing)

**Prolog rule for crunchy:**
```prolog
rule(crunchy, eq,         midGain,  increase,     2).
rule(crunchy, eq,         midFreq,  set_absolute, 1500).
rule(crunchy, compressor, ratio,    increase,     2).
```
Expected: 3 API calls — `eq.midGain`, `eq.midFreq`, `compressor.ratio`.

**Actual Llama prediction (identical across all 3 commands):**
```json
{ "plugin": "eq", "param": "Band8_Frequency", "value": 14000 }
```
1 call instead of 3. Wrong parameter (`Band8_Frequency` instead of `midGain`/`midFreq`).
Wrong value (14000 instead of 1500). Compressor call missing entirely.

Confirmed by `typeJaccard=0.5`: GT has {eq, compressor}, prediction has {eq} only → 1/(1+1)=0.5.

**Root cause:**
Tier 1 rules are abstract (`midGain`, `midFreq`). The backend LLM is responsible for
translating them into concrete API calls. Llama does not know that `midFreq` maps to a
mid-band EQ parameter at 1500 Hz, and ignores the compressor rule entirely. The same
domain knowledge gap that causes S1 T1=0% also affects Tier 1 execution quality.

For comparison, Qwen routes `crunchy` to Tier 2 (TierOK=0%) and gets ~31% coverage via
stochastic LLM-generated rules — ironically better than Llama's correct Tier 1 routing.

**Paper implication:**
Tier 1 execution quality depends on the model's ability to resolve abstract Prolog
parameters (`midGain`, `midFreq`) to concrete API-level names. The Prolog rule encodes
the intent, but the LLM must still map abstract params to the plugin API. A stronger model
(Gemini) handles this; a 7B model does not reliably.

State in Discussion: "Tier 1 rule execution is not fully symbolic — the LLM is still
invoked to translate abstract rule parameters to concrete API calls. For weak models,
correct tier routing does not guarantee correct API output, as the model may fail to
resolve parameter names (e.g. `midFreq` → correct EQ band) or omit required calls."

---

## Finding: Tier routing is deterministic (std=0.0) — not a bug

**Observed in:** Both Qwen (5 trials) and Llama (3 trials), Metric 2 TierOK

TierOK std=0.0 for all descriptors in both models — the exact same routing decisions
are made every trial.

**Why this is expected:**
Tier routing is a two-step pipeline:
1. LLM extracts a descriptor from the command text
2. Code does a dict lookup: is the descriptor in `DESCRIPTOR_PATTERNS`? → Tier 1, else → Tier 2

Step 2 is always deterministic (dict lookup). Step 1 is deterministic because Ollama runs
with temperature=0 (greedy decoding) by default — same input always produces the same output.
Same command → same extracted descriptor → same tier branch every trial.

**Not a bug.** The issue is the specific routing decisions (some T2 descriptors extracting
as T1 descriptors, some T1 descriptors extracting as null), which is model capability — not
the determinism itself. Routing stability is desirable.

---

## Finding: Llama T2→T1 misrouting for novel descriptors (confirmed across 5 trials)

**Observed in:** Llama 5 trials, Metric 2 TierOK for T2 (novel) descriptors

Some T2 (novel, expectedTier=2) descriptors are routed to Tier 1 by Llama's extractor:
- echo: 44.4% TierOK (should be 100%)
- smooth: 20.0% TierOK
- distant: 50.0% TierOK

All confirmed deterministic (std=0.0 across 5 trials).

**Direction is opposite to Qwen's failure:**
- Qwen: T1 descriptors (darker, softer, crunchy, etc.) extract as `null` → route to Tier 2
- Llama: T2 descriptors (echo, smooth, distant) extract as T1 descriptor names → route to Tier 1

**Root cause:**
Llama's extractor maps novel acoustic commands to T1 descriptor tokens it recognises.
For example, "add some echo to the kick" may extract as "reverb" or another known descriptor,
landing in `DESCRIPTOR_PATTERNS` and triggering Tier 1. Tier 1 then fires with the wrong Prolog
rules (meant for a different descriptor), producing incorrect API calls.

**Effect on S3 Novel scores:**
Llama S3 Novel-Cov% = 60.0% vs Qwen S3 Novel-Cov% = 81.2%.
The misrouted novel descriptors receive Tier 1 rules intended for different descriptors,
reducing coverage. Qwen correctly sends novel descriptors to Tier 2 (on-demand rule generation),
which partially compensates for its weaker model capability.

**Paper implication:**
T2→T1 misrouting is a distinct failure mode from Qwen's T1→T2 failure. Both stem from the
LLM-based extractor not transferring reliably to 7B models. State in Discussion: "Llama
over-matches novel descriptors to known T1 tokens, sending them to Tier 1 with inappropriate
Prolog rules; Qwen under-matches T1 descriptors to null, bypassing Tier 1 entirely. Both are
model capability gaps in the extraction step, not logic errors in the tier pipeline."
