# Jarvis Project — Partner Summary & Remaining Responsibilities
**As of April 23, 2026**

---

## What the project is, briefly

Jarvis is a voice-controlled drum machine. You type or say something like "make the kick darker" and it translates that into audio parameter changes. The system has two sides:

- **Nah's side (STE path):** handles commands with explicit numbers — "set reverb decay to 3". Uses a retry loop that learns from errors.
- **Your side (Logic-LM path):** handles subjective descriptors — "make it darker", "warmer", "lo-fi". Uses Prolog rules + a symbolic solver instead of guessing.

Both sides are required for the paper's ablation study (proving each component contributes).

---

## What you have delivered so far ✓

- Tier 3 backend (`/command` endpoint, `/command-baseline` endpoint, `/health`) — delivered April 26 ✓
- Paper review slides — delivered April 25 ✓
- Spec documents (logic_lm_io_spec, logic_lm_spec_v3, logic_lm_final) ✓

---

## Critical bug to fix immediately (before integration)

Your Tier 3 system prompt has wrong parameter ranges. This will cause the frontend to throw errors on every reverb and saturation command.

| Parameter | Your system prompt says | Correct value |
|-----------|------------------------|---------------|
| `reverb → Mix` | `0–1` | `0–100` (percentage) |
| `saturation → Drive` | `0–10` | `0–100` |
| `compressor → Release` | `1–5000` | `1–2500` |

Fix these in the `SYSTEM_PROMPT` string inside your backend file. This is a 3-line change.

---

## Remaining deadlines

### May 3 — Tier 1: Permanent Prolog rules + solver
**What this is:** A set of hard-coded Prolog logic rules that map descriptors to parameter changes. For example, a rule that says "darker always means reduce the high EQ band and reduce the HiCut frequency." The rules are fixed and written by you. A Prolog solver reads these rules and outputs the `pluginSetParam` calls.

**Why it matters for the paper:** This is the core of the Logic-LM contribution. Without it, your side of the paper is just "we called Gemini twice." The claim is that symbolic rules are more consistent and interpretable than raw LLM translation.

**What Nah needs from you:** The same HTTP endpoint (`POST localhost:5000/command`) returning the same response format. Nah changes nothing on the frontend. Only the internal logic of your server changes — instead of calling Gemini, it runs the Prolog solver.

**Deliverable:** Updated backend running locally, passing the same integration test (`make the kick darker` → returns valid `pluginSetParam` calls).

---

### May 7 — Tier 2: LLM-generated temporary rules
**What this is:** A fallback for descriptors not covered by your permanent Prolog rules. When an unknown descriptor comes in (e.g., "make it more spectral"), the system asks an LLM to write a temporary Prolog rule on the fly, runs it through the solver, then discards it. This is the clever middle layer between "I have a rule for this" and "I have no idea, call Gemini."

**Why it matters for the paper:** It extends coverage without expanding the permanent rule set, and it keeps the output interpretable (still Prolog logic, not black-box LLM output). This is what makes the three-tier fallback system publishable.

**What Nah needs from you:** Same endpoint, same format. The tier selection logic is internal to your backend.

**Deliverable:** Updated backend with all three tiers active. Tier order: permanent Prolog → LLM-written Prolog → direct LLM fallback.

---

### Ongoing — SocialFX coverage check
**What this is:** SocialFX is a crowdsourced dataset of ~20 common audio descriptors (bright, dark, warm, cold, punchy, muddy, etc.) with agreed-upon parameter mappings. Your permanent Prolog rules need to cover these descriptors because they are the ground truth for your side's eval.

**What to do:** Go through the SocialFX descriptor list and confirm each one has a corresponding Prolog rule. For any descriptor NOT covered, hand-annotate what the correct parameter change should be (estimated ~10–15 remaining after SocialFX coverage). This annotation work needs to be done before the eval can run.

**Why it matters:** The eval script compares your system's output against this ground truth. If a descriptor has no ground truth, it cannot be evaluated.

---

### May 3–10 — Joint integration testing
Once Tier 1 is up, Nah will run both systems together and collect eval numbers. This requires:
- Your backend running stably for ~200 automated test commands without crashing
- The endpoint responding within a reasonable time (under 10 seconds per command)
- Your `/command-baseline` endpoint working correctly — this is the direct-LLM baseline used in the ablation table to show that Logic-LM outperforms raw LLM

---

## What the ablation table needs from your system specifically

The paper compares 5 conditions. Your backend must support conditions (c) and (d):

| Condition | What it tests | Who provides it |
|-----------|--------------|----------------|
| (a) Gemini only | Raw LLM baseline | Nah |
| (b) STE only | Nah's retry loop alone | Nah |
| **(c) Logic-LM only** | **Your system alone** | **You** |
| (d) Both, memory off | Combined system | Joint |
| (e) Both, memory on | Full system | Joint |

Condition (c) is your primary contribution to the paper's numbers.

---

## If anything slips

- **Tier 1 slips past May 3:** Tell Nah same day. The eval can run on Tier 3 only but the ablation loses the symbolic-vs-LLM comparison, which weakens the paper's core argument.
- **pyswip / SWI-Prolog setup issues on Windows:** Flag immediately — this has been flagged as a risk since the start. Do not wait until May 3 to discover it doesn't install.
- **SocialFX coverage gaps:** Can be resolved jointly, but needs to be surfaced before May 7 or the subjective eval has missing ground truth.

---

## The one-line summary of what you owe

| Date | What |
|------|------|
| Now | Fix the 3 parameter range bugs in Tier 3 |
| May 3 | Tier 1: Prolog rules + solver running behind the same endpoint |
| May 7 | Tier 2: LLM-written temporary rules as middle fallback |
| Ongoing | SocialFX descriptor coverage check + ~15 hand annotations |
