# Project

## Architecture — two command paths
- **Frontend** (`frontend/`): plain JS in the browser. Functional commands → direct Gemini. Subjective commands → routed by `USE_LOCAL_BACKEND` flag (`frontend/config.js`): on → POST to Flask backend, off → direct Gemini.
- **Backend** (`backend/`): standalone Flask API with a 3-tier Prolog/Gemini pipeline. Reached only when `USE_LOCAL_BACKEND` is on.

## Stack
- Backend: Python/Flask + pyswip (SWI-Prolog) + Gemini API
- Frontend: Plain JS, browser globals via `<script>` tags — no build step, no ES modules

## Commands
- Run backend: `cd backend && python api/server.py` (`.env` must be in `backend/`)
- Test scripts: `backend/api/test_tier*.sh`

## Structure
- `backend/api/` — Flask server (server.py), `.env`, test scripts
- `backend/solver/` — Prolog rules (jarvis-rules.pl)
- `frontend/` — plain JS files loaded directly by index.html
- `data/descriptors/jarvis-descriptor-mappings.ts` — canonical descriptor→atom mapping (reference when adding new descriptors)

## Constraints
- Never edit `backend/venv/`
- No ES module imports or build tools in frontend
- `backend/api/.env` holds `GEMINI_API_KEY` — never commit it

## MCP
- codegraph is available — query it for symbol lookup, callers, and dependencies before reading files directly
