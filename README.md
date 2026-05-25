# Jarvis — a voice/text-controlled drum machine with a Logic-LM pipeline

Jarvis turns natural-language production commands ("make the snare gritty",
"set kick reverb wet to 25") into concrete changes on a browser drum machine.
It pairs a large language model with a symbolic (Prolog) reasoner so that
subjective requests are resolved through an inspectable **Tier 1 → 2 → 3
cascade** rather than an opaque single LLM call.

## Architecture — two command paths

Commands are classified in the browser (`classifyCommand()` in
`frontend/llm.js`) and routed down one of two paths:

- **Functional** (numbers / explicit parameters, e.g. *"set kick reverb wet to
  25"*) → always goes **direct to Gemini** in the browser via the STE
  (self-taught-explorer) retry loop, which guesses plugin parameter names and
  corrects itself from error messages.
- **Subjective** (descriptors, e.g. *"make the snare gritty"*) → routed by the
  `USE_LOCAL_BACKEND` flag in `frontend/config.js`:
  - **on** → POST to the Flask backend, which runs the 3-tier
    Prolog/Gemini cascade and returns a full decision **trace**.
  - **off** → direct Gemini.

The cascade trace (Tier 1 Prolog → Tier 2 LLM-coined rules validated by Prolog →
Tier 3 free-form LLM) is the project's headline visualization, rendered in the
**STE Trace** tab.

## Stack

- **Backend:** Python / Flask + `pyswip` (SWI-Prolog) + Gemini API
- **Frontend:** Plain JS, browser globals via `<script>` tags — no build step,
  no ES modules

## Running

```bash
# Backend (requires backend/api/.env with GEMINI_API_KEY; SWI-Prolog on PATH)
cd backend/api && python server.py        # serves http://localhost:5000

# Frontend (static)
cd frontend && python -m http.server 8000  # open http://localhost:8000/index.html
```

Check `http://localhost:5000/health` before relying on the backend. On Windows,
prepend `C:\Program Files\swipl\bin` to `PATH` if `swipl` isn't found.

Tests (plain Node, no runner): `node frontend/tests/<file>.js`.

---

## Changelog

### STE trace polish (current session)

Brings the functional/STE attempt cards up to the cascade's visual level.

- **Functional-path API errors are now classified and rendered like the
  cascade's.** Previously direct-Gemini errors were raw strings
  (`"API: …"` / `"Request: …"`) shown as plain grey text; the classified red
  box only existed on the backend path. Added in-browser classifiers
  (`classifyGeminiHttpError`, `classifyGeminiThrow` in `llm.js`) that map a
  Gemini failure to a `TIER_ERROR_LABEL` kind, and reused the cascade's
  `renderTierError` so both paths draw the identical red box.
  - `429 → rate_limit`, `503 → unavailable`, other 4xx/5xx → `api`,
    thrown `AbortError → timeout`, other throws → `network`.
- **AbortController timeout (30s) on the functional fetch** — it previously had
  none and would hang indefinitely; aborts now classify as `timeout`.
- **Verdict chips:** the `ATTEMPT n` header now shows a glowing green/red pill
  (`✓ SUCCESS` / `✗ FAILED`) mirroring the cascade's `tier-verdict`, instead of
  flat grey text.
- **Functional-path demo seam:** typing `demo fn rate`, `demo fn unavailable`,
  `demo fn api`, `demo fn timeout`, or `demo fn net` injects a realistic failure
  at the network boundary and runs the **real** classifier (the wire is skipped,
  so no quota is burned). `quota` is intentionally demoed on the cascade path
  only, where real classification can produce it.
- **New test:** `frontend/tests/05_functional_error_classifier.js` (17
  assertions over the classifiers, demo table, and routing premise).

Verified in a real browser (Playwright): all five `demo fn` triggers render the
correct label + red chip; a real invalid-key error flows through the production
classifier to `⚠ API ERROR`; a backend Tier-1 command renders a green chip with
no stray error box.

### Logic-LM cascade + API-error display (previous session, included in this push)

- **Logic-LM tier cascade trace + visualization** — backend emits a per-call
  Tier 1→2→3 `trace`; frontend renders the decision tree (coined atom, accepted
  / rejected rules, Prolog queries, from→to parameter changes).
- **Explicit API-error display on the cascade path** + classified red box.
- **Scripted demo seams (backend):** `glitchy` returns a canned Tier-2 proposal
  so the rejected-rule veto fires reliably; typed triggers
  `demo quota | ratelimit | timeout | unavailable` force a classified error on
  the next Gemini call with no quota burned.
- **Recording-restart timing fix** (rewind Transport on record start).
- **Beatbox focused-mode detection rework** — committed as WIP, unverified for
  the fast pattern.
- Recovered the v0.8.17 batch (master-FX undo/save, slider-spam fix, velocity
  fix), `.gitignore` fixes, and tracked the Node test suite + project commands.

---

## Outstanding work

### From this session's verification

- **Stray `Recording: ALL INSTRUMENTS` toast** overlaps the trace cards during
  automated driving. Not caused by the STE changes (pre-existing toast/overlay,
  possibly a focus/keyboard-shortcut artifact) — but if it can fire during a
  live demo it would sit on top of the trace panel. Investigate.
- **`demo fn` triggers require a key in `sessionStorage`** even though they
  never call the API — the key-gate in `processFunctionalCmd` runs before the
  demo short-circuit. Optional follow-up: let the demo trigger bypass the gate
  so it's truly no-setup.
- **Two regression checks were code-verified, not run** (no valid Gemini key in
  that session): a real functional Gemini *success* chip (same shared render as
  the verified backend success), and the *execution-error-stays-plain-grey* path
  (Job A). Worth confirming live with a real key.

### Known / deferred

- **The subjective-direct-Gemini "twin" path** (`processSubjectiveCmd`) still
  uses raw error strings. It only runs when `USE_LOCAL_BACKEND` is off, so it's
  dormant in the current demo config; bring it to parity with the functional
  classifier if that path is ever used.
- **Beatbox fast-pattern detection is unverified** (WIP commit). May need a
  rise-from-trailing-minimum onset rule rather than per-tick flux.
- **TEMP debug tooling must be removed before shipping** — the mic-level meter
  and `dumpMicTrace()` instrumentation in `frontend/audio.js`.
- **Gemini free-tier rate limit (20 req/min)** — rapid commands can hit `429`.
  Open decision: paid key vs. fewer calls.
- **ALL-mode drum band classification** (drum misclassification) remains the
  separate unsolved hard problem.
- **Untracked-file coherence gap:** `frontend/library/`, `frontend/scripts/`,
  `frontend/library.js`, `frontend/DEMO_SAFE_LIST.md`,
  `frontend/HANDOFF_v0.8.17.md` are present locally and referenced by docs but
  not tracked — a fresh clone would have dangling links. Decide what to track.