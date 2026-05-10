---
paths:
  - "backend/**/*.py"
  - "backend/**/*.pl"
---
# Backend rules
- Flask app with CORS enabled; all routes return JSON
- Prolog engine is a singleton `_prolog` — use `_prolog_lock` (threading.Lock) for all queries
- Prolog rules live in `backend/solver/jarvis-rules.pl`; consult once at startup
- Gemini API key comes from `.env` via `python-dotenv` — never hardcode keys
- Virtual env is `backend/venv/` — never edit files inside it
- pip install goes inside the venv: `backend/venv/bin/pip install <pkg>` and update `requirements.txt`
