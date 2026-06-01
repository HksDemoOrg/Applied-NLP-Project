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

**Order:** Good Morning (full) → its drums → They Don't Care About Us vocal → Sunshine of Your Love.

**Reset first:** press **Space** to stop → click **⏹** to clear the Part B beat + FX. *(⏹ does NOT unload stems; if you already ran Part C in rehearsal, **refresh the page** first.)* Switch to **◉ Voice Log**. Consider **speaking** these (🎤 on → one command → 🎤 off; text box as fallback).
- **SAY:** "Now let me build a track out of real songs — just by talking to it."

**Step 10 — the recognition: Good Morning, the whole song**
- **COMMAND (say/type):** `play the full song from good morning`
- **EXPECT:** loads the full *Good Morning* mix (the iconic intro) onto a pad as a looping clip.
- **PRESS:** ▶ → the song plays; the room recognizes it. *(⚠ NEW — verify the loop sounds clean.)*
- **FREE alt (rehearsal):** `loadSongStem('good_morning','full')` in the editor.
- **SAY:** "You probably know this one." *(let it loop a few seconds)*

**Step 11 — strip it to just the drums**  *(wait ~15s)*
- **COMMAND:** `remove the full song`  *(then)*  `use the drums from good morning`
- **EXPECT:** the full mix unloads; the bare **Good Morning drum loop** (91 BPM) comes up on the kick pad.
- **PRESS:** ▶.
- **FREE alt:** `removeStem('full')` then `useDrumsFrom('good_morning')`.
- **SAY:** "Now let me strip it to just the drums — and build something new on top."

**Step 12 — a different song's vocal on top**  *(wait ~15s)*
- **COMMAND:** `use the vocals from they don't care about us`
- **EXPECT:** the Michael Jackson *"They Don't Care About Us"* chant drops onto a free pad, **locked at 91** over the Good Morning drums (tempo-matched; drums are keyless so no clash). *(⚠ NEW — verify it locks; nudge with ◀/▶ if the downbeat's off.)*
- **FREE alt:** `loadSongStem('they_dont_care_about_us','vocals')`.
- **SAY:** "A Michael Jackson vocal — over a Kanye beat. Two different songs, locked together by voice."

**Step 13 — the closer: Sunshine of Your Love**  *(wait ~15s)*
- ⚠ **This is a tempo SWITCH, not a layer.** Sunshine is at **117**, the groove above is **91** — they will *not* lock. **Clear the groove first**, then bring the riff in on its own.
- **COMMAND:** `remove everything`  *(then)*  `use the instrumental from sunshine of your love`
- **EXPECT:** the Good Morning drums + MJ vocal unload; the iconic **Cream riff** comes in (at 117) as its own moment.
- **FREE alt:** `removeStem('all')` then `loadSongStem('sunshine_of_your_love','other')`.
- **SAY:** "And to close — a riff you definitely know."

**Step 14 — close**
- **SAY:** "So: it classifies what I say, reasons over vague musical language with local rules, teaches itself the plugins, tracks what 'it' refers to, and builds a track from real songs — recognizing, stripping, layering, and switching, just by talking to it."

> **Alternative centerpiece (the tight mashup) — built & ready:** the **C# minor triple-lock** is the strongest *musical* moment if you want it: *The Less I Know The Better* groove → `use the instrumental from love lockdown` (808) → `use the acapella from creepin` — all verified same key (C# minor), all tempo-matched to 117, so they lock like an official remix. Use the **Align Clips ◀/▶** to line up downbeats. (Creepin got a +19% stretch — ear-check it.)

> **Tempo map (so nothing drifts):** Good Morning + TDCAU = **91** (lock). Sunshine = **117** (switch). The C#m mashup cluster (Less I Know / Love Lockdown / Creepin / Thriller) = **117**. Don't mix a 91 clip with a 117 clip — the last one loaded sets the tempo and the other will drift/cut.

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
