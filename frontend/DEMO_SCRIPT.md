# Jarvis — Demo Script (June 1)

> Order: **research/course-heavy first → app functionality (build & shape a beat) → layering finale (the big wow)**.
> Built from phrases **verified 2026-05-30** (headless Gemini test + Tier-1 cascade) and UI actions
> grounded in the actual `index.html`/`main.js`/`llm.js`.

### Two hard rules (the free-tier key allows only **5 Gemini requests/minute**)
- **[FREE]** beats cost no request: subjective Tier-1 Prolog phrases, pad presses, ▶/stop, tab switches, the Code Output tab, sliders, the Sequencer grid + **PLAY PATTERN** + **BAKE TO TIMELINE**, and any `make808/removeStem/bake` call you run from the **Code editor**. Fire freely.
- **[GEMINI]** beats cost 1 request (plugin retries cost more): functional/song/pitch/plugin/808/remove commands spoken or typed in the chat. **Talk ~15s between any two of these.** Never fire two back-to-back.

### How to drive the UI (memorize these)
- **Type a command:** on the **◉ Voice Log** tab (default), click the text box (bottom, placeholder *"Type a command or click 🎤 for voice..."*), type, press **Enter** (or click **↑**). ← *default; most reliable.*
- **Speak a command:** click the **🎤 orb** (left of the text box) → it highlights → say **one** command → **click 🎤 again to stop.** (It listens continuously and fires *every* utterance, so turn it off before you narrate.)
- **Play / stop:** top-bar **▶**, or **Spacebar** (only when not typing in the box).
- **Pads:** click **KICK / SNARE / HI-HAT / CLAP** (left panel) or keys **Q / W / E / A**.
- **Bottom tabs:** **◉ Voice Log** · **▦ Sequencer** · **⌥ Code Output** · **⟳ STE Trace** · **◆ Plugin Memory**.
- The **Voice Log** prints the routing label for every command: `[SUBJECTIVE] → …` or `[FUNCTIONAL] → …`, plus, for coreference, a line showing the **whole rewritten command** — e.g. `(resolved "now make it muddy" → "now make the snare muddy")` (not just `it → the snare`).

---

## 0. Pre-flight (before the audience)
- [ ] Backend up: `GET http://127.0.0.1:5000/health` → `{"status":"ok"}` (the subjective cascade needs it).
- [ ] `python -m http.server 8000` in `frontend/`; app open in **Chrome**, **full screen**.
- [ ] 🔑 KEY shows green / "SET". Voice Log says *"Library loaded: N songs ready."*
- [ ] **Click any pad once** to wake the audio engine. (A pad press *or* ▶ both wake it now — a pad is just the simplest pre-flight check.)
- [ ] **Start from a fresh page load** (F5). ⏹ clears the beat/effects but does NOT unload song stems — so refresh between rehearsal run-throughs to guarantee a clean slate.
- [ ] Mic tested **through the stage speakers**; OS notifications off; other audio tabs closed.
- [ ] On the desktop: a pre-saved project **`.json`** (rebuilds the Part A/B beat) + a backup **`.wav`** of the full layered finale. *(How to make them: see "Safety assets" below. The `.json` does NOT save loaded song stems — only the `.wav` preserves the finale.)*
- [ ] Ear-check `good_morning`'s synth stem (`other.mp3`) sounds clean (used in the finale).

---

## 1. Opening line (no commands)
> "Jarvis is a voice-controlled music assistant built on two NLP papers. It classifies each utterance and
> routes it two ways: subjective, musical language goes down a **Logic-LM** pipeline — the request is
> formulated into symbolic logic that a deterministic **Prolog solver** executes; concrete commands go down
> an **STE — Simulated Trial-and-Error** loop that learns each tool by trial, error, and memory. Let me
> start with the reasoning, then the app, then build a track."

## Paper framing (drop these terms at the right moments)
- **Part A1 — subjective cascade = Logic-LM** *(Pan et al., 2023, "Logic-LM: Empowering LLMs with Symbolic Solvers for Faithful Logical Reasoning")*.
  Map it out loud: Tier-1 is a **symbolic reasoner** — a deterministic SWI-**Prolog symbolic solver** over permanent rules → **faithful**, interpretable output (not the LLM reasoning in free text). Tier-2 is the LLM acting as **problem formulator**, writing a **symbolic formulation** (temporary `rule/5` Prolog) the solver runs, with **self-refinement** when the solver errors. The Prolog-→`pluginSetParam` mapping is the **result interpreter**. Tier-3 (raw Gemini, no solver) is the **non-symbolic baseline** the paper argues against.
- **Part A2 — plugin discovery = STE** *(Wang et al., 2024, "LLMs in the Imaginarium: Tool Learning through Simulated Trial and Error")*.
  STE's three mechanisms — say them: **imagination** (the model imagines plausible parameter names from world knowledge of the real plugin), **trial and error** (it learns the tool from its **execution feedback** — the error listing valid params), and **memory** — **short-term** (the within-command attempt history) and **long-term** (the persisted Plugin Memory panel, which feeds every future prompt).

---

# PART A — RESEARCH / COURSE-HEAVY (lead with this)

## A1. Neuro-symbolic subjective cascade + coreference — *Logic-LM*  **[FREE — all Prolog Tier-1]**

This whole section costs **zero** API requests. Use the pad to A/B each change.

1. Click the **⟳ STE Trace** tab so the cascade is on screen.
2. Press the **SNARE** pad (key **W**) once — *that's the dry snare.*
3. Type **`make the snare punchier`** → Enter.
   - In **Voice Log**: `[SUBJECTIVE] → subjective/descriptor path`. In **STE Trace**: the tier-by-tier cascade.
4. Press **SNARE** again — *now it's punchier.*
   > "That never called the LLM. This is the **Logic-LM** path: the fuzzy word 'punchier' is formulated into
   > symbolic logic, and a deterministic **Prolog symbolic solver** executes the rules and returns the
   > parameter changes. The reasoning is offloaded to the solver, so it's **faithful** and interpretable —
   > not the LLM reasoning in free text." *(If asked about coverage: unknown descriptors escalate to Tier-2,
   > where the LLM is the **problem formulator** writing temporary Prolog with **self-refinement** — then Tier-3 raw LLM as a last resort.)*
5. Type **`now make it muddy`** → Enter. Point at the resolution line in the Voice Log — it reads `(resolved "now make it muddy" → "now make the snare muddy")`.
   > "And it resolved 'it' to the snare from what I just said — that's coreference resolution."
   Press **SNARE** to hear it.
6. (Optional, all free) Press **KICK** → type **`make the kick spacious`** → press **KICK**. Then try
   **`make the hihat noisy`** (press **E**), or **`crunchy`** / **`more reverb`**.

> ⚠️ Stick to the verified Tier-1 adjectives: **punchier · muddy · spacious · noisy · crunchy · more reverb.**
> **Avoid "distorted" and "softer"** — both have Prolog rules, but from prior live testing `distorted` has been observed to yield no Tier-1 change and fall through to the Gemini fallback (slower, spends a request), and `softer`'s audible result is underwhelming (mostly reads as a volume drop). Skip them for a clean, fast before/after. *(Static rule analysis suggests both could resolve at Tier-1; the empirical behavior above is what matters on stage.)*

## A2. Self-teaching tool use — *STE / Simulated Trial-and-Error*  **[GEMINI — see budget note]**

> **Why this needs setup (and why you saw a first-try success):** if the plugin memory already knows the
> reverb parameters, the model just looks them up and succeeds immediately — that's STE's long-term memory
> *working*, but it **hides** the exploration. That's exactly what happened to you: Part A1's `spacious` /
> `more reverb` commands already populated the reverb memory through the same `pluginSetParam` path, and
> memory persists across the session. **To show the trial-and-error mechanism, reset memory first** — and
> optionally make the environment stingier (sparse mode, below).

**Setup (right before the beat):**
- Click **◆ Plugin Memory** → **CLEAR MEMORY** (wipes long-term memory so the model must explore).
- *(Recommended for the research point)* Click the **⟳ STE Trace** tab → **⇄ TOGGLE** the **STE DISCOVERY** badge to **SPARSE**.

**The beat:**
1. Press **SNARE** (dry). Type **`add reverb to the snare`** → Enter. *(Routes `[FUNCTIONAL]`.)*
   - On the **⟳ STE Trace** tab: it **imagines** a parameter name, the call fails, it reads the **execution
     feedback** and **tries again** — genuine trial and error. **◆ Plugin Memory** fills in as it learns.
2. Press **SNARE** — *now it has reverb.*
   > "This is **STE — simulated trial and error** (Wang et al., 2024). It doesn't hard-code the plugin's
   > parameter names: it **imagines** plausible names from what it knows about the real plugin, **tries** one,
   > and learns from the tool's **execution feedback**. Those tries are **short-term memory**; what it confirms
   > lands in **long-term memory** — this panel — and feeds every future prompt."
3. **⏸ talk ~15s.** Press **KICK**, type **`add a touch of reverb to the kick`** → press **KICK**.
   > "Same plugin, different drum — **first try** now, exploiting **long-term memory**. No re-exploration.
   > STE's three mechanisms — **imagination, trial-and-error, memory** — in two commands."

### The VERBOSE ↔ SPARSE toggle — and how it maps to the paper *(answer for graders)*
The **⇄ TOGGLE** (STE Trace tab) flips how much the *environment* helps when the model names a parameter wrong:
- **VERBOSE** (default, demo-safe): the error **lists every valid parameter name** → the model corrects in one
  lookup. Fast, but the error is a crutch, so you can't tell whether *memory* or the *error* did the work.
- **SPARSE**: the error only says *"unknown parameter — try another"* (no list). Now the model can improve
  **only** by genuine **trial-and-error exploration** and by **remembering** past successes — because the error
  no longer leaks the schema (`harvestSchemaFromError` returns nothing in sparse).

> **Paper tie-in:** this is your **ablation on the role of memory**, the central claim of the STE paper. Verbose
> is the lookup-style baseline; **sparse isolates memory's contribution** — once the environment stops handing
> over answers, long-term memory is the only thing that carries knowledge across commands. That's precisely the
> "memory off vs memory on" condition in your ablation table — made visible, live, with one toggle.

> ⚠️ **Rate-limit:** every trial is one Gemini request, and **sparse can take 2–4 trials** for one command. On
> the 5/min key that can sting — run A2 as its own minute, with no other Gemini commands fired in the last ~15s.
> Bulletproof fallback: stay **VERBOSE** (cleared memory still shows ~1 self-correction) and let the **first-try
> memory reuse** in step 3 be the visible STE payoff.

> 💡 Recap line for the graders: *"So far — intent classification; a **Logic-LM** cascade (LLM
> problem-formulator → deterministic **symbolic solver** → faithful output); coreference resolution; and
> **STE** — simulated trial-and-error tool learning with short- and long-term memory."*

---

# PART B — THE APP ITSELF: build & shape a beat  **[mostly FREE]**

## B1. The two-path architecture + transparency  **[FREE]**
1. Scroll the **◉ Voice Log** — point out that every command was tagged `[SUBJECTIVE]` or `[FUNCTIONAL]`.
   > "Every command was classified and routed live — you saw the labels."
2. Click the **⌥ Code Output** tab.
   > "And everything it did is transparent: each spoken command generated this actual, runnable JavaScript.
   > Nothing hidden behind the voice."
   *(Don't press RUN if anything was recorded — leftover take markers can choke it. Just show the code.)*

## B2. Build a beat in the Sequencer, then BAKE it to the timeline  **[FREE]**
1. Click the **▦ Sequencer** tab. Click cells to program a simple beat — e.g. **KICK** on steps 1·5·9·13, **SNARE** on 5·13, **HI-HAT** on the offbeats. *(Or type a pattern in chat — a free, no-LLM fast-path: `kick: 1 0 0 0 1 0 0 0 1 0 0 0 1 0 0 0`.)*
2. Click **▶ PLAY PATTERN** to hear the one-bar loop. Click again to stop.
3. Click **↧ BAKE TO TIMELINE** (next to QUANTIZE HITS).
   > "Bake writes that 16-step pattern onto the main timeline as real, editable hits — repeated across the 8-bar loop."
4. Press the top-bar **▶**. The same beat now plays from the **timeline** (the playhead sweeps the hit markers).
   > "Now it's an arrangement I can edit hit-by-hit, not just a looping grid — same beat, materialized."

*(All free: the grid, the binary fast-path, the BAKE button, and ▶ make no API call.)*

## B3. Reshape the kit by voice — 808 kick  **[GEMINI ×1, or FREE via editor]**
With the baked beat playing (or just A/B the **KICK** pad):
1. Say/type **`make it more like an 808`**.
   > "A functional command — it reshapes the kick *synth* into a long, deep 808-style sub boom."
2. Let the beat play / press **KICK** — *deep boom.*
3. Say/type **`normal kick`** (or `make the kick normal`) to revert.
   > "Fully reversible — it restores the exact original kick."

*(Rate-limit tip: `make808(true)` / `make808(false)` in the **⌥ Code editor** → RUN is the free, instant version.)*
*(Note: 808 mode shapes the **synth** kick — so do it here, while the kick is a synth. In Part C the kick holds a loaded drum loop, so 808 won't apply there.)*

## B4. Hands-on controls  **[FREE]**
- Pads **Q / W / E / A** for live triggering; **▶**/**Space** play/stop; nudge a **Volume** slider; **Ctrl+Z** undoes it.

---

# PART C — THE BIG WOW: compose from real songs  **[GEMINI — pace each ~15s apart]**

> Before starting: press **Space** to stop, and click **⏹** (top bar) to clear the Part B beat + effects.
> (⏹ wipes the pattern, mutes, and FX params — but it does **not** unload song stems. In a fresh run nothing's
> loaded yet so you're clean; if you already ran Part C in rehearsal, **refresh the page** first.)
> Switch back to the **◉ Voice Log** tab. This is the marquee moment — consider **speaking** these
> (🎤 on → one command → 🎤 off), with the text box as instant fallback if a transcription is off.

1. **`use the drums from good morning`** → loads Kanye's *Good Morning* drum stem onto the kick pad at 91 BPM.
   Press **▶** — the loop plays.
   > "It resolved the song name to its library entry and loaded the drum stem, beat-matched."
2. **⏸ talk ~15s.** **`use the synth from good morning`** → drops the synth stem onto an open pad, looping in sync.
   > "Same song, the synth stem — it picks a free pad and locks it to the drums. That's composing from parts, by voice."
3. **⏸ talk ~15s.** *(optional)* **`add the bass from good morning`** → bass on another pad. Now drums + synth + bass play together.
4. **⏸ talk ~15s.** Pull a layer back out: **`remove the synth`** → the synth stem unloads and that pad goes quiet; drums (+ bass) keep playing.
   > "And I can take a layer out just as easily — by voice, the inverse of adding it."
   *(Optional: `use the synth from good morning` again to bring it back, or `remove everything` to reset all the loops. `removeStem('synth')` / `removeStem('all')` in the editor are the free versions.)*
5. **⏸ talk ~15s.** Flourish: **`pitch the kick up`** → varispeeds the drum loop up.
   > "And relative pitch by voice, on the loop itself."

> ⚠️ Only layer **stems of the same song** (all 91 BPM → guaranteed in sync). A *different* song is safe only if it's
> the same BPM and you rehearsed it; otherwise skip it.

## Closing line
> "So: voice-driven intent classification; a neuro-symbolic **Logic-LM** cascade over fuzzy language —
> formulated into symbolic logic, executed by a deterministic **Prolog solver** for faithful, interpretable
> output; **STE** simulated-trial-and-error tool learning with short- and long-term memory; coreference and
> song-name entity resolution; a step sequencer you can bake into an editable arrangement; and composing a
> track from real songs — adding, reshaping, and removing parts — just by talking to it."

---

## Gemini budget (sanity check)
**[GEMINI]** beats: A2 (1–2) + B3 `make808` (0–1, free via editor) + optional B4 mute/unmute (0–2) + C drums/synth/bass/remove/pitch (3–5) ≈ **5–10 total**, spread across the talk. **All of Part A1, all of Part B2 (sequencer + bake), and the hands-on controls are [FREE]** — they carry the depth at no API cost, and `make808`/`removeStem`/`bake` can each be run **free from the Code editor** if you're near the limit. The only dense cluster is **Part C**; pace those ~15s apart (and consider doing `remove the synth` from the editor) to stay under 5/min.

## Safety assets — make these during your last clean rehearsal
Two nets for two different failures. Build both when the demo sounds right, name them obviously, put them on the **desktop**, and **test both before you walk in**.

**A) Pre-saved project `.json` — rebuilds your synth state**
- **Make it:** get the kit into a known-good state (the Part A/B beat — including a baked pattern — plus whatever effects you like), then click **SAVE** in the top bar (or **Ctrl+S**) → it downloads `jarvis_project_<timestamp>.json`. Rename it `DEMO_BACKUP.json` and move it to the desktop.
- **Restore it:** click **LOAD** in the top bar → pick the file → the hits (incl. baked ones), patterns, volumes, mutes, plugin params, and master FX snap back, and you can keep going.
- ⚠️ **It does NOT restore loaded song stems, nor the 808 synth tweak.** `SAVE` only stores symbolic state — hits, patterns, plugin/master params (project.js:17-20). Sample/stem channels revert to synth on load. So the `.json` is your net for **Parts A & B** and a clean restart point — **not** the layered finale.

**B) Backup loop `.wav` — your net for the finale / total audio failure**
- **Make it:** build the **full final layered loop** (drums + synth + bass), let it sound right, then click **⬇ WAV** in the top bar → it renders the loop offline and downloads a 16-bit WAV. Rename it `DEMO_FINAL.wav` and move it to the desktop.
- **Use it:** if live audio dies — or the finale won't layer — just **play the WAV** through the same speakers; it sounds identical to the live loop.
- ⚠️ WAV export *tries* to include loaded stems (since v0.8.16) but it's the **least-reliable path**. So **render it in rehearsal and actually play the file back** to confirm it captured the full layered loop — don't assume it did.

> Why two: the `.json` rebuilds the synth-driven parts instantly but can't bring back stems; the `.wav` is the **only** thing that preserves the layered finale (stems aren't serializable). Together they cover both halves of the show.

## Panic recovery
1. Command misfires / mis-transcribed → **type it** in the box (instant, deterministic), or run the equivalent in the **⌥ Code editor** (`make808(true)`, `removeStem('synth')`, `bakePatternToTimeline()` — all free, no LLM).
2. No sound → click a **pad** (engine asleep), check **▶**, check the channel isn't muted.
3. Red **rate-limit** error → stop, talk ~30s (the per-minute window refills), lean on **[FREE]** Part-A1 / sequencer beats meanwhile.
4. Totally wedged → **refresh the page**, then **LOAD** `DEMO_BACKUP.json` to rebuild the Part A/B beat and carry on. If the **finale** was the casualty (stems won't reload), **play `DEMO_FINAL.wav`** through the speakers instead.
