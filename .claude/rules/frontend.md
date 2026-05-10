---
paths:
  - "frontend/**/*.js"
  - "frontend/**/*.html"
  - "frontend/**/*.css"
---
# Frontend rules
- Plain JS only — no ES module imports, no `import`/`export` syntax
- All libraries (Tone.js, etc.) are browser globals loaded via `<script>` tags
- No build steps — files are served directly; never add webpack, vite, or bundlers
- API key lives in `sessionStorage` only (set via `ensureApiKey()` in config.js)
- Backend URL is `LOGIC_LM_URL` in config.js (default `http://localhost:5000/command`) — use that constant, don't hardcode the URL elsewhere
