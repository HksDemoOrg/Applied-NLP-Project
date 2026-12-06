# Backend (`backend/`)

Standalone Flask "Logic-LM" API. Not wired to the frontend by default — the frontend
reaches it only when `USE_LOCAL_BACKEND` is on (see `frontend/config.js`). Run from
`backend/api/`: `python server.py` (serves on `http://localhost:5000`).

## Server (`backend/api/server.py`)

Single-file app — entry point, routes, all three tiers, and the Prolog glue live here.
Every route returns JSON; CORS is enabled app-wide. Routes:

- `POST /command` — the 3-tier pipeline (below).
- `POST /command-baseline` — direct Gemini only, for ablation/comparison.
- `GET /health`.

## 3-tier pipeline (`/command`)

Each tier returns `{status, calls, attempt, tier}` where `calls` is a list of JS API-call
strings the frontend `eval`s (`pluginSetParam(...)`, `setVol(...)`, etc.).

1. **Tier 1** — known descriptor → permanent Prolog rules. `extract_descriptor()` matches
   `DESCRIPTOR_PATTERNS` (multi-word entries MUST precede their substrings) → `run_prolog_solver`.
2. **Tier 2** — unknown descriptor → Gemini coins a snake_case atom + `rule/5` facts, validated
   against `VALID_EFFECT_PARAMS` / `_RULE_PARTS_RE`, asserted temporarily, then solved.
3. **Tier 3** — Gemini fallback emitting `pluginSetParam` directly. Also the retry path: a request
   carrying `execution_error` + `previous_calls` skips Tiers 1–2 and goes straight here.

## Prolog solver (`backend/solver/jarvis-rules.pl`)

- pyswip engine is a module-level singleton `_prolog`, consulted once at import from `RULES_PATH`.
- pyswip is NOT thread-safe: guard EVERY query/assert with `_prolog_lock`. The server runs
  `threaded=False` for this reason — keep it that way.
- Solver contract: assert `current_state(Ch, Effect, Param, Value)` facts, query
  `apply_rules(Descriptor, Ch, _, Mods)`, then `retractall` state (and Tier-2 rules) in a `finally`.
  Always clean up asserted facts so the engine doesn't leak state between requests.
- pyswip returns compound terms as strings; parse `mod(...)` via `_parse_mod` / `_MOD_RE`.

## Value mapping (all in `server.py`)

The Prolog `(effect, param)` vocabulary is the canonical one; it does NOT match the frontend's
plugin param names. Translation tables bridge them — keep them in sync as a set:

- `STATE_READERS` — read live values out of the frontend's JSON `state`.
- `PROLOG_TO_PLUGIN` — `(effect,param)` → `(pluginType, apiParamName, transform)` → `pluginSetParam`.
- `NON_PLUGIN_EFFECTS` — utility calls (`setVol`/`setBpm`/`setVelocity`/`setSwing`).

Add a param in only one of these and it silently won't round-trip.

## Config & deps

- Gemini key: `python-dotenv` `load_dotenv()` reads `backend/api/.env` (same dir as `server.py`).
  Key comes from `GEMINI_API_KEY`; never hardcode or commit it. `.env.example` is the template.
- Deps pinned in `backend/requirements.txt`; install into the venv and update that file.
- `backend/venv/` is the virtual env — never edit anything inside it.
- Tier behavior is exercised by `backend/api/test_tier{1,2,3}.sh`.
