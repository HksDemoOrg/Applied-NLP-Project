# Jarvis — Demo Run-Sheet

**How to read this:** each step lists **PRESS** (buttons/pads), **COMMAND** (what you type or speak *into the app*), **EXPECT** (what the app should do — verify this; note anything different), and **SAY** (the line you say *to the room*).

**Legend:** `[FREE]` = no API request, fire freely · `[GEMINI]` = costs a request · ⚠ = built but **not yet live-verified**, watch closely.

---

## Rate limit (hard rule)
- Free-tier key = **5 Gemini requests/minute.**
- `[GEMINI]` steps cost a request — **wait ~15s between them, never two back-to-back.**
- `[FREE]` steps cost nothing.

## Driving the UI
- **Type a command:** ◉ Voice Log tab → bottom text box → type → **Enter**.
- **Speak a command:** click **🎤** orb → say **one** command → **click 🎤 again to stop** (it fires every utterance, so turn it off before narrating).
- **Play / stop:** top-bar **▶** or **Spacebar** (only when not typing).
- **Pads:** KICK / SNARE / HI-HAT / CLAP = keys **Q / W / E / A**.
- **Tabs:** ◉ Voice Log · ▦ Sequencer · ⌥ Code Output · ⟳ STE Trace · ◆ Plugin Memory.
- Every command prints a routing label in Voice Log: **`[SUBJECTIVE]`** or **`[FUNCTIONAL]`**.

---

## Pre-flight (before the audience)
- [ ] Backend health OK (running) · frontend at `localhost:8000` in **Chrome**, **full screen**.
- [ ] 🔑 KEY shows green / "SET". Voice Log says **"Library loaded: N songs ready."**
- [ ] Click any pad once to **wake the audio engine**.
- [ ] **Fresh page load (F5)** for a clean slate.
- [ ] Mic tested **through the stage speakers** · OS notifications off · other audio tabs closed.
- [ ] `DEMO_BACKUP.json` + `DEMO_FINAL.wav` on the desktop (see Safety assets).

---

## Step 0 — Begin  `[FREE]`
- **PRESS:** app **full-screen** on the **◉ Voice Log** tab; press any pad once to confirm audio is awake.
- **EXPECT:** Voice Log shows **"Library loaded: N songs ready"**; the pad press makes sound.
- **SAY:** "This is Jarvis — a voice-controlled music assistant. I talk to it in plain English and it builds and shapes music. I'll show you three things: how it reasons about vague musical language, then how it builds a beat, then how it composes a track from real songs."

---

# PART A — reasoning

## A1. Subjective language + coreference  `[FREE]`

**Step 1 — dry reference**
- **PRESS:** ⟳ STE Trace tab, then **SNARE** (W).
- **EXPECT:** snare plays dry; the tier cascade view is on screen.
- **SAY:** "First, vague musical words. Here's a plain snare — listen to it dry."

**Step 2 — "punchier"**
- **COMMAND (type):** `make the snare punchier`
- **EXPECT:** Voice Log tags **`[SUBJECTIVE]`**; STE Trace resolves at **Tier-1** instantly (no network spinner).
- **PRESS:** SNARE (W) again.
- **EXPECT:** snare is noticeably sharper / more attack.
- **SAY:** "I'll ask it to make the snare punchier… and now it's sharper — and that ran entirely on local rules, no cloud call."

**Step 3 — coreference "muddy"**
- **COMMAND (type):** `now make it muddy`
- **EXPECT:** Voice Log shows a resolution line: **`(resolved "now make it muddy" → "now make the snare muddy")`**; routes `[SUBJECTIVE]`, Tier-1.
- **PRESS:** SNARE.
- **EXPECT:** snare is darker / duller.
- **SAY:** "Notice I just said 'make IT muddy' — it resolved 'it' to the snare from what I said a second ago."

**Step 4 — (optional) more adjectives**
- **PRESS** KICK → **COMMAND:** `make the kick spacious` → **PRESS** KICK. Or `make the hihat noisy` (E), or `crunchy` / `more reverb` on a pad.
- **EXPECT:** each routes `[SUBJECTIVE]` Tier-1; change audible on the next pad press.
- ⚠ **Only these verified words:** punchier · muddy · spacious · noisy · crunchy · more reverb. **Avoid "distorted" and "softer"** (slow / weak result).
- **SAY:** "It understands a whole vocabulary of these — spacious, noisy, crunchy — all resolved instantly."

## A2. Self-teaching tool use  `[GEMINI]`

**Setup**
- **PRESS:** ◆ Plugin Memory tab → **CLEAR MEMORY**.
- *(optional)* ⟳ STE Trace tab → toggle the **STE DISCOVERY** badge to **SPARSE** (makes the exploration more visible, but uses more requests).
- **SAY:** "Let me wipe its memory first, so you can watch it learn a tool from scratch."

**Step 5 — reverb on the snare**  `[GEMINI ×1+]`
- **PRESS:** SNARE (dry).
- **COMMAND (type):** `add reverb to the snare`
- **EXPECT:** routes **`[FUNCTIONAL]`**. STE Trace shows it try a parameter name → fail → read the error → retry; ◆ Plugin Memory fills in. *(Verbose ≈ 1 self-correction; Sparse can take 2–4 tries.)*
- **PRESS:** SNARE.
- **EXPECT:** snare now has an audible reverb tail.
- **SAY:** "Watch it work out a reverb plugin it's never used — it guesses a control, gets an error, tries again, and remembers what worked."

**Step 6 — reverb on the kick (memory reuse)**  `[GEMINI ×1]`
- **WAIT ~15s** (narrate).
- **PRESS:** KICK.
- **COMMAND (type):** `add a touch of reverb to the kick`
- **EXPECT:** succeeds **first try, no retries** (pulls from memory).
- **PRESS:** KICK.
- **EXPECT:** kick has a light reverb.
- **SAY:** "Same plugin, different drum — first try this time, because it remembers."

---

# PART B — build & shape a beat

## B1. Transparency  `[FREE]`
- **PRESS:** ◉ Voice Log → scroll, then ⌥ Code Output tab.
- **EXPECT:** every command tagged `[SUBJECTIVE]` or `[FUNCTIONAL]`; Code Output shows the actual JS each command generated. *(Don't press RUN if anything was recorded — leftover take markers can choke it.)*
- **SAY:** "Nothing's hidden — every command I gave is shown here as real, runnable code."

## B2. Sequencer → bake  `[FREE]`

**Step 7 — program a beat**
- **PRESS:** ▦ Sequencer tab. Click cells: **KICK** 1·5·9·13, **SNARE** 5·13, **HI-HAT** offbeats. *(Or type in chat: `kick: 1 0 0 0 1 0 0 0 1 0 0 0 1 0 0 0` — fills the grid, no LLM.)*
- **EXPECT:** clicked cells light up.
- **SAY:** "Now let me build an actual beat on a step grid — kick, snare, hats."

**Step 8 — play the pattern**
- **PRESS:** ▶ PLAY PATTERN.
- **EXPECT:** one-bar loop plays. Press again to stop.
- **SAY:** "There's the loop."

**Step 9 — bake** ⚠
- **PRESS:** ↧ BAKE TO TIMELINE.
- **EXPECT:** the 16-step pattern is written onto the timeline as hits across the 8-bar loop.
- **PRESS:** top-bar **▶**.
- **EXPECT:** the **same beat** plays from the timeline; playhead sweeps the hit markers.
- ⚠ **not yet live-verified** — confirm the timeline actually fills and plays the same beat.
- **SAY:** "And I can bake that grid onto the timeline — now it's an editable arrangement, not just a looping pattern."

## B3. 808 kick by voice  `[GEMINI ×1, or FREE via editor]` ⚠
- *(beat playing, or A/B the KICK pad)*
- **COMMAND (say/type):** `make it more like an 808`
- **EXPECT:** routes `[FUNCTIONAL]`; kick reshaped to a deep sub boom.
- **PRESS:** KICK / let it play.
- **EXPECT:** kick is a long, deep boom.
- **COMMAND:** `normal kick` (or `make the kick normal`)
- **EXPECT:** kick restored to the original.
- **FREE alt:** `make808(true)` / `make808(false)` in ⌥ Code editor → RUN.
- ⚠ **not ear-verified** — listen: should be clearly deeper and reversible. *(808 only works while the kick is a synth — not in Part C, where the kick holds a loop.)*
- **SAY:** "I'll reshape the kick into a deep 808 just by asking — and it's fully reversible."

## B4. Hands-on  `[FREE]`
- **PRESS:** pads **Q / W / E / A** live · **▶** / **Space** play-stop · nudge a **Volume** slider · **Ctrl+Z** undoes it.
- **SAY:** "And I've got full hands-on control alongside the voice."

---

# PART C — compose from real songs  `[GEMINI — pace ~15s apart]` ⚠ centerpiece

**Reset first:** press **Space** to stop → click **⏹** to clear the Part B beat + FX. *(⏹ does NOT unload stems; if you already ran Part C in rehearsal, **refresh the page** first.)* Switch to **◉ Voice Log**. Consider **speaking** these (🎤 on → one command → 🎤 off; text box as fallback).
- **SAY:** "Now the big one — I'll build a track out of real songs, by voice."

**Step 10 — drums**
- **COMMAND (say/type):** `use the drums from good morning`
- **EXPECT:** loads the *Good Morning* drum stem onto the **kick pad at 91 BPM**; Voice Log shows it resolved the song name and loaded the stem.
- **PRESS:** ▶.
- **EXPECT:** drum loop plays.
- **SAY:** "I'll pull the drums from Kanye's Good Morning — it finds the song and loads the drum stem, beat-matched."

**Step 11 — synth**  *(wait ~15s)*
- **COMMAND:** `use the synth from good morning`
- **EXPECT:** synth stem drops onto a **free pad**, looping in sync with the drums.
- **SAY:** "Now the synth from the same song — it grabs a free pad and locks it in time with the drums."

**Step 12 — bass (optional)**  *(wait ~15s)*
- **COMMAND:** `add the bass from good morning`
- **EXPECT:** bass on another pad; drums + synth + bass play together.
- **SAY:** "And the bass — drums, synth, and bass, all composed from one track by voice."

**Step 13 — remove a layer**  *(wait ~15s)*
- **COMMAND:** `remove the synth`
- **EXPECT:** synth stem unloads, that pad goes quiet; drums (+ bass) keep playing.
- **FREE alt:** `removeStem('synth')` / `removeStem('all')` in the editor.
- **SAY:** "And I can pull a layer back out just as easily — the inverse of adding it."

**Step 14 — pitch flourish**  *(wait ~15s)*
- **COMMAND:** `pitch the kick up`
- **EXPECT:** the drum loop varispeeds **up** (higher + faster together).
- **SAY:** "And one flourish — pitch the loop up, by voice."

⚠ **Only layer stems of the SAME song** (all 91 BPM → guaranteed in sync). A different song is safe only if it's the same BPM **and** you rehearsed it.

**Step 15 — close**
- **SAY:** "So: it classifies what I say, reasons over vague musical language with local rules, teaches itself the plugins, tracks what 'it' refers to, and builds a track from real songs — adding, reshaping, and removing parts, just by talking to it."

---

## Gemini budget
~5–10 `[GEMINI]` requests across the whole show. The only dense cluster is **Part C** — pace those ~15s apart (and consider running `remove the synth` from the editor) to stay under 5/min. All of Part A1 and Part B2 are `[FREE]`.

## Safety assets (build during the last clean rehearsal)
- **`DEMO_BACKUP.json`** — at a good Part A/B state, **SAVE** (Ctrl+S) → rename → desktop. **LOAD** restores hits, patterns, volumes, mutes, plugin/master params. **Does NOT restore song stems or the 808 tweak.**
- **`DEMO_FINAL.wav`** — build the full layered loop, then **⬇ WAV** → rename → desktop. Play it if live audio dies. **Render it in rehearsal and actually play it back** — WAV export of stems is the least-reliable path.

## Panic recovery
1. Command misfires / mis-transcribed → **type it**, or run the editor equivalent (`make808(true)`, `removeStem('synth')`, `bakePatternToTimeline()` — all free).
2. No sound → click a **pad** (engine asleep), check **▶**, check the channel isn't muted.
3. Red **rate-limit** error → stop, talk ~30s, lean on `[FREE]` steps meanwhile.
4. Totally wedged → **refresh**, then **LOAD `DEMO_BACKUP.json`**. If the finale died (stems won't reload) → **play `DEMO_FINAL.wav`**.
