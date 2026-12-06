# Jarvis v2 — AI-First DAW Strategy

> Written 2026-07-09. Research current as of this date; sources linked inline.
> Outward-facing companion (the attachment for external due-diligence research): [DD-BRIEF.md](DD-BRIEF.md) — internal doc stays this one.
> Answers the four founding questions: (1) tear-apart/rebuild plan, (2) feasibility
> (legal / cost / build), (3) community reception, (4) startup & acquisition angle.
> The course-project app (`frontend/` + `backend/`) is **frozen** as the v1 artifact.

---

## §1. Vision & product definition

**The producer in the box.** An AI that operates a real DAW *with* you: it hears your
session, talks through arrangement and sound choices, executes mixing moves you can
see and undo, teaches while it works, and remembers your taste. The artist stays the
author; the AI replaces the *hired hands* in the room — engineer, mix assistant,
session programmer — not the artist.

**Anti-goal (say it everywhere):** we are not Suno. We do not type-a-prompt-get-a-song.
The market leader in generation already exists, is valued at
[$5.4B](https://techcrunch.com/2026/06/03/still-facing-copyright-lawsuits-ai-music-generator-suno-raises-another-400m/),
and — critically — the data in §5 shows the exact audience we want (real producers)
*rejects* that product category while *embracing* assistive AI. Full generation is
their moat and our anti-positioning.

One sentence for the landing page: **"You make the music. It runs the studio."**

---

## §2. DAW baseline — what must exist before any AI matters

The v1 lesson, felt firsthand: an AI layer on a toy transport is a demo, not a tool
(v1's transport can't play unless drums were recorded; no playhead scrubbing; 4 fixed
channels — each a symptom of building AI-first without the DAW floor).

Tiers below are drawn from the common floor of Ableton/FL/Reaper. "Lib" = known
library/API exists; "Build" = custom work; "Research" = unknowns to resolve first.

### MVP (nothing ships without these)

| Feature | Notes | How |
|---|---|---|
| Free transport | Play/pause/stop from any position, empty project included; loop region; scrub + click-to-seek playhead | Build (engine core) |
| Multitrack timeline | Unlimited audio tracks; clips with trim/split/fade/gain; drag/move/duplicate | Build (UI + engine) |
| Input channels done right | Arm, live input meter, optional monitoring, measured round-trip latency compensation (v1 looper lessons: native AudioContext, echoCancellation for bleed, press-timing self-compensation) | Build; `MediaStream` + AudioWorklet |
| Mixer | Per-track gain/pan/mute/solo, ≥2 sends, insert chains, master bus | Build (engine graph) |
| Recording | Audio (mic/line) to timeline; loop-record with takes | Build on v1 capture learnings |
| MIDI tracks + piano roll (basic) | Needed early — MIDI is where low-risk AI generation lives (§3) | Build; Web MIDI API for input |
| Built-in instruments | Drum sampler + one poly synth (sample-accurate, AudioWorklet-scheduled) | Build or adapt open synths |
| Core FX | EQ, compressor, reverb, delay, saturation — parameter-addressable (the AI contract demands introspectable params) | Lib+Build: WASM DSP or Elementary |
| Undo everywhere | Command-sourced (see §7) — every mutation, human or AI, is an undoable command | Build (architecture, not feature) |
| Project persistence | Versioned JSON + audio assets (IndexedDB/OPFS locally; cloud later) | Build |
| Export | WAV bounce (offline render); stems export | Build (offline AudioContext) |

### v1.1

Automation lanes · time-stretch ([rubberband-wasm](https://www.npmjs.com/package/rubberband-wasm) exists) · full piano-roll editing · **WAM2 plugin hosting** ([Web Audio Modules 2](https://www.webaudiomodules.com/docs/intro/) is the open "VST for the web" standard; [WAM Studio](https://github.com/webaudiomodules) is an open-source reference web DAW worth reading before writing a line) · metronome/count-in · track freeze/bounce-in-place.

### Later

Real-time collab (CRDT) · video sync · hardware I/O depth (needs Electron wrapper for ASIO-class latency) · VST bridging (desktop only).

**Web platform honesty:** browser audio round-trip latency (~20–50 ms typical) is fine
for loop-building, arrangement, and mixing; it is *not* fine for monitored tracking of
tight performances. The path: web-first for reach and community, Electron wrapper when
tracking-grade latency matters. Soundtrap, BandLab, and WavTool all validated
web-DAW viability at this fidelity.

---

## §3. AI feature spec

Every feature obeys one architectural law: **AI acts only through the command bus**
(the typed, undoable, explainable command schema of §7 — the direct descendant of
v1's `buildApi()`). No hidden audio mutations, ever. That single rule is what makes
the product legally safe (§4), community-acceptable (§5), and defensible (§6).

| # | Feature | What it is | Model/Lib | Build vs API | Research needed | Cost class |
|---|---|---|---|---|---|---|
| A1 | **NL producer chat** (flagship) | Conversation → tool calls over the full DAW schema; multi-step ("give me a darker bridge") plans decompose into visible commands | Flash-class LLM w/ tool use; frontier model for hard planning | API | DAW-state→context serialization (what does the model *see*?); eval harness | ¢-level/cmd (§4) |
| A2 | Mixing/mastering assistant | Analysis (LUFS, spectral balance, masking between tracks) → *explained* parameter moves ("kick and bass fight at 60–90 Hz; I cut the bass 2 dB there — undo if you disagree") | DSP analysis local; LLM reasons over features, not raw audio | Build analysis + API reasoning | Feature-vector design; "did the move help" eval | ¢¢/pass |
| A3 | **Reference matching**: "make these drums sound like *that* song's drums" | Two explicit modes. **(a) In-context**: compare user's drums *as currently heard* (post-FX, in the mix) vs the reference's drums-in-their-mix; move the *existing chain's* params to close the gap. **(b) Isolated**: compare the *dry* source vs the reference's Demucs-separated drum stem; shape the sound itself. Pipeline: reference stem-sep → feature extraction (spectral envelope/EQ curve, transient shape & compression character, ambience/decay estimate, saturation) → command-bus moves with per-move explanations | Demucs (local WASM) + custom DSP feature extraction + LLM narration | Build (core), LLM for narration only | EQ-curve matching is solved DSP (iZotope-style match EQ). **Transient/compression-character and ambience matching are genuine research items** — likely the deepest technical novelty in the product | Local ≈ free; one-time sep cost |
| A4 | Stem separation | Import any song → stems, fully local | [demucs-onnx / onnxruntime-web](https://github.com/StemSplit/demucs-onnx); browser WASM/WebGPU is real: [~3–5 min for a 4-min song, zero upload](https://earezki.com/ai-news/2026-04-24-i-ran-a-neural-network-in-a-browser-tab-to-split-a-song-into-stems/) | Local (free, private) | WebGPU speedup; UX for long jobs | Free after model DL |
| A5 | Hum/beatbox → MIDI | Sing a bassline → MIDI clip; v1's beatbox-transcription idea done properly | [Spotify basic-pitch](https://github.com/spotify/basic-pitch) — runs in-browser, ~900 KB model; melodic only — **drum transcription needs a separate onset/classify model (v1's detection work is prior art)** | Local | Drum-specific transcription | Free |
| A6 | MIDI generation (copyright-tiered) | Drums/chords/melody suggestions *as editable MIDI*, genre-conditioned — the legally-clean generation tier | Small local/hosted symbolic models (Magenta-class); fine-tune later | Local or cheap API | Model choice; conditioning on the user's existing project | Free–¢ |
| A7 | Audio generation (opt-in, licensed only) | One-shots/textures. Explicitly gated, provenance-labeled, off by default | Licensed APIs only (post-settlement Suno/Udio APIs, Stable Audio) | API | Licensing terms; watermark/provenance | $$ — priced through |
| A8 | Arrangement critique | "Verse 2 is empty — the reference tracks in this genre add a counter-melody or percussion here" | LLM over project-structure serialization + genre priors | API | Structure-summary representation | ¢/query |
| A9 | Taste memory | v1's plugin-memory scaled: per-artist preference store (moves accepted/rejected, sonic vocabulary → param mappings) feeding every prompt | Store local/cloud; injected as context | Build | Schema; privacy story (opt-in, exportable, deletable) | ~free |
| A10 | Voice control | v1's speech path, kept — but as an *input mode* to A1, with the push-to-talk discipline v1 taught us | Web Speech / Whisper-class local | Local/API | — | free–¢ |

**Underlying things that must be BUILT (no library exists):**
1. The **AI-native DAW command schema** itself — typed, versioned, undo-safe,
   self-describing (so models discover it like v1's error-driven schema discovery).
   This is the moat seed (§6).
2. **DAW-state → LLM context serialization** — what a "session summary" looks like at
   each zoom level (project / track / clip / chain) within token budgets.
3. **The mix-move evaluation harness** — regression tests for "the AI's EQ move
   improved masking without gutting the kick." Nobody has published this. Research.
4. **Reference-matching DSP** beyond EQ curves (A3): transient-shape distance,
   compression-character estimation, ambience decomposition. Research; publishable.

---

## §4. Feasibility

### Legal (the load-bearing facts, sourced)

- **Human authorship rule:** the US Copyright Office's
  [Part 2 report (Jan 2025)](https://www.jonesday.com/en/insights/2025/02/copyrightability-of-ai-outputs-us-copyright-office-analyzes-human-authorship-requirement)
  holds that purely AI-generated output is not copyrightable and *prompting alone is
  insufficient* — but **AI used as a tool within a human creative process does not
  taint the work** ([Perkins Coie summary](https://perkinscoie.com/insights/update/copyright-office-solidifies-stance-copyrightability-ai-generated-works)).
  → Our architecture is literally shaped like the safe harbor: human project, human
  decisions, AI executes reviewable/undoable *moves*. Users keep full copyright in a
  way Suno-style output arguably cannot. **This is a marketing weapon, not just
  compliance.**
- **Training-data war, current state:** WMG settled with
  [Suno (Nov 2025)](https://www.musicbusinessworldwide.com/warner-music-group-settles-with-suno-strikes-first-of-its-kind-deal-with-ai-song-generator/)
  and [Udio](https://www.musicbusinessworldwide.com/warner-music-settles-udio-lawsuit-strikes-licensing-deal-with-ai-platform/);
  UMG settled with Udio (Oct 2025, joint licensed platform);
  **Sony's fair-use cases against both are still live with a pivotal ruling expected
  summer 2026** ([tracker](https://www.chartlex.com/blog/business/music-industry-ai-lawsuits-tracker-2026));
  independent-artist class actions continue. → Generation-model economics remain
  legally volatile; *our* core product (assistant over the user's own audio) has no
  training-data exposure at all. Audio generation stays opt-in via licensed APIs (A7).
- **Timbre/mix-character matching (A3) is not sampling** — no copyrighted audio is
  copied into the user's work; features (EQ curves, dynamics character) are
  unprotectable style facts. (Confirm with counsel before launch marketing; document
  that reference audio is analyzed locally and discarded.)
- **Product rules derived:** provenance metadata on every AI-touched asset; AI acts
  only via visible undoable commands (authorship trail); no training on user projects
  without explicit opt-in; generation features labeled and separated.

### Cost economics (arithmetic shown; re-runnable with different assumptions)

Current prices ([July 2026 tables](https://benchlm.ai/llm-pricing),
[comparison](https://www.cloudzero.com/blog/llm-api-pricing-comparison/)):
Gemini 3.1 Flash-Lite **$0.10/M in · $0.40/M out** · GPT-4.1-mini $0.40/$1.60 ·
Claude Haiku 4.5 $1/$5 · frontier (Gemini 3.1 Pro $2/$12, Claude Opus-class $5/$25).

| Call type | Tokens (in/out) | Model | Cost/call |
|---|---|---|---|
| Chat/voice command (A1) | ~3,000 / 300 | Flash-Lite-class | **$0.00042** |
| Mix-assistant pass (A2) | ~10,000 / 1,500 | Pro-class | **$0.038** |
| Arrangement critique (A8) | ~6,000 / 800 | Pro-class | $0.022 |
| Stem sep / hum-to-MIDI / meters | local WASM | — | $0 |

Heavy-user month: 25 sessions × (40 commands + 3 mix passes + 2 critiques)
= 1,000 cmds ($0.42) + 75 passes ($2.85) + 50 critiques ($1.10) ≈ **$4.4/mo COGS** —
comfortably inside a $15–25/mo pro tier; median users land under $1.
Levers: prompt caching (state prefix is highly cacheable), local small models
(WebGPU Gemma-class) for command parsing → near-zero marginal cost on the
highest-volume call type; frontier models reserved for planning/mix reasoning.
**AI COGS is not the risk. The risk is build cost (below).**

### Build feasibility (honest sizing)

- **Solo-buildable:** MVP timeline/mixer/recording core (months of focused work — v1
  proves the velocity), A1 command bus + chat, A4/A5 local models (integration work),
  A9 memory. WAM Studio and Elementary mean the engine isn't from-zero.
- **Team-scale:** pro-grade editing depth (comping, stretch-everywhere), plugin
  ecosystem, collab, A3's research DSP done *well*, mobile.
- **Platform ceilings:** tracking-latency (Electron path), VST hosting (desktop only),
  very large sessions (memory). None block the MVP thesis.

---

## §5. Reception & community strategy

### The asymmetry (now well-measured, and it IS the strategy)

- [Muse Group survey](https://www.mu.se/posts/muse-group-ai-survey): **78% of
  musicians are open to AI — but 82% don't want it generating their music**; 92%
  demand transparency about training sources.
- [Sonarworks' 1,100-producer survey (2026)](https://www.sonarworks.com/blog/research/future-music-production-human-producer-survey-2026):
  producers cleanly split *assistive* AI (stem separation, EQ, workflow — widely
  accepted; ~[87% already use some AI tool](https://aristake.com/ai-tools-musicians-study/))
  from *generative* AI (sharp skepticism); only ~7% say AI has no place at all.
- Meanwhile [listeners increasingly dislike AI-generated music (NPR, May 2026)](https://www.npr.org/2026/05/02/nx-s1-5804489/music-listeners-dislike-ai-music-study)
  and [79% of musicians worry about competing with it](https://www.digitalmusicnews.com/2026/01/29/who-is-worried-about-ai-study/).

→ We are building the *loved* half of the split, positioned against the *hated* half.
The backlash isn't an obstacle — properly handled it's the marketing.

### Positioning & trust mechanics

"**AI engineer, human artist.**" Every AI action visible, explained, undoable
(command bus = trust UI). Provenance panel per project. Public pledge: no training on
user audio without opt-in; reference analysis stays local. These aren't compliance
features — they're the demo.

### The community question (the user's idea, assessed)

Can one community both *pre-empt* AI-music hate and *recruit the haters to use it on
their own terms*? **Split it into two jobs:**
1. **Producers who fear replacement** — convertible. They already use assistive AI;
   their anger targets consent, training theft, and slop. A community around
   "AI that answers to you" — build-in-public, open command schema, feature votes,
   transparency reports — recruits exactly them. This is the community to found
   (Discord + build-in-public posts; seed with the tools they already accept, e.g.
   free stem-sep/reference-analysis utilities).
2. **Listeners/artists who hate AI slop** — not convertible by community; addressed by
   *product stance* (provenance, human-authorship preservation, anti-Suno
   positioning) rather than by trying to gather them. Don't build a "debate club";
   it would centralize the backlash on you.

Launch order: useful free tool → community around it → DAW beta to that community.

---

## §6. Startup / acquisition angle

### Market reality

- Suno: [$5.4B valuation, $400M Series D (June 2026), 2M+ subscribers, ~$300M ARR projected](https://variety.com/2026/digital/news/ai-music-suno-funding-round-400-million-5-4-billion-valuation-1236765727/) —
  and it [bought WavTool (June 2025)](https://www.musicbusinessworldwide.com/ai-music-platform-suno-acquires-wavtool-moving-into-daw-market/)
  then [launched Suno Studio, a "generative audio workstation"](https://www.prnewswire.com/news-releases/suno-introduces-suno-studio-a-generative-audio-workstation-built-for-all-creatives-from-seasoned-pros-to-aspiring-artists-302567486.html).
  The gen-first giants are moving down-stack into production tools. Validation *and* clock.
- Incumbents bolt AI on: FL Studio ships [Demucs-based stem separation + AI mastering](https://djmag.com/tech/fl-studio-adds-stem-separation-and-ai-mastering-new-beta);
  Logic has AI session players. But these are *features*, not an AI-native architecture.
- The open-source probe [ableton-mcp (~2.8k stars)](https://github.com/ahujasid/ableton-mcp)
  proves demand for "Claude operates my DAW" — and proves the ceiling of retrofitting:
  socket-scripted remote control, default devices only, no undo-safe transactional
  model, no deep state awareness. **That gap — AI bolted on vs AI-native — is the company.**

### Moat candidates, ranked

1. **The AI-native command schema + interaction-data flywheel.** Every accepted or
   rejected AI move is labeled training data for "what real producers actually want"
   — data neither Suno (no production workflow) nor Ableton (no AI loop) is
   collecting. Compounds with usage; hardest to copy.
2. **Taste memory (A9)** — switching cost that grows with every session.
3. **Reference-matching DSP (A3)** — genuine research edge, publishable, demo-able.
4. Neuro-symbolic reliability layer (v1 heritage: deterministic tier answers fast,
   free, and predictably) — a cost/latency story more than a moat, but a real one.

**Anti-moat risks, honestly:** Ableton/FL adding a chat layer (mitigation: their
plugin/param models weren't built to be machine-operated; retrofit is years);
Suno Studio adding real editing (mitigation: their brand is radioactive to exactly
our audience — §5); frontier-model tool-use commoditizing A1 (true — which is why the
moat is the schema + data, not the LLM call).

**Plausible acquirers:** Suno/Udio (production UX + producer trust they can't buy
otherwise — see WavTool precedent), Ableton/NI, BandLab, Spotify, Adobe.
**What an acquirable v1 must show:** weekly-retained *producers* (not demo-video
virality), sessions >30 min, AI-move acceptance rate trending up, a community that
defends the product.

---

## §7. v2 architecture sketch & phased roadmap

**Stack:** TypeScript monorepo (pnpm + Vite): `packages/engine` (headless audio:
AudioWorklet graph, sample-accurate scheduler, offline render), `packages/state`
(typed `ProjectState`, **command bus** — single source of mutation for UI, undo/redo,
and AI; commands are serializable = the AI tool schema *is* the undo log),
`packages/ai` (context serialization, tool registry, model routing, taste memory),
`packages/ui` (React), `packages/dsp` (WASM: meters, analysis, match-DSP).

**Engine decision = first spike, not a doc decision.** Build the same 8-track
play/record/mix demo three ways — (a) [Elementary Audio](https://www.elementary.audio/)
(declarative, closest fit to command-driven state), (b) hand-rolled AudioWorklet
graph (max control, most work), (c) Tone.js 15 (fastest start, v1 taught us its
ceilings) — and judge on: CPU headroom @ 16 tracks, scheduling accuracy under load,
offline-render support, WAM2 interop, testability. Read WAM Studio's source first.

**Phases:** 0) engine spike + command-bus skeleton (exit: 8 tracks play/record/mix,
every mutation an undoable command, headless tests) → 1) DAW MVP (§2 table) →
2) A1 chat + A4 stem-sep + A5 (ship to community) → 3) A2 mix assistant + A3
reference matching (the wow) → 4) A6 MIDI gen, A9 memory, WAM2, Electron.

---

## Open decisions for the user

1. **Engine spike go/no-go** — greenlight Phase 0 as the first build work?
2. **Name/branding** — "Jarvis" won't survive trademark contact (Marvel). Needs a real name before community launch.
3. **Community-first tool** — which free utility seeds the community: local stem-splitter, reference-analyzer, or hum-to-MIDI?
4. **Legal counsel checkpoint** — before any public claim about copyright preservation or reference matching.
5. **v1 salvage** — keep the Prolog tier as a v2 component or as narrative-only heritage?
