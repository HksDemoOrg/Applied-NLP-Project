---
description: Resume a Jarvis session — load the last HANDOFF.md, summarize, and wait for confirmation before starting work.
---

Read `./HANDOFF.md` and give me:

1. **Where we left off** — one paragraph, plain prose, no bullets
2. **The single next step** from the handoff, quoted verbatim
3. **Sanity checks before starting** — anything you'd want to verify is still true (e.g., is the partner still blocking the Logic-LM path, has the bug repro changed, is there uncommitted work in the tree from `!`git status --short`)

Then **stop and wait** for me to confirm or redirect. Do not start editing files, do not run the next step yet, do not investigate anything further.

If `HANDOFF.md` doesn't exist, say so and ask what I'm working on today. Do not invent context.
