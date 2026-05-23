---
description: Investigate a Jarvis bug via the investigator subagent. Returns root cause, files to change, and shortest fix plan — no edits.
---

Use the investigator subagent to investigate this bug: $ARGUMENTS

Before investigating, read `./HANDOFF.md` if it exists — it may contain recently-applied-but-untested fixes or active hypotheses that change the search space.

Project context the subagent needs:
- Jarvis v0.8.x — browser-based NLP drum machine, Tone.js audio output
- Two command paths: STE (functional commands, mine) and Logic-LM (subjective descriptors, partner's, may not be wired up yet)
- Mock Flask backend at `backend/api/server.py`
- Frontend is plain JS modules loaded via `<script>` tags — no ES module imports, no bundler
- `jarvis-eval/` is a frozen v0.7 snapshot for paper reproducibility — flag any plan that would modify files inside it

Return only:
1. Root cause (1–2 sentences)
2. Files that need changes (paths only)
3. Shortest fix plan (bullets)
4. Whether the fix is in the STE path, Logic-LM path, or shared infrastructure
