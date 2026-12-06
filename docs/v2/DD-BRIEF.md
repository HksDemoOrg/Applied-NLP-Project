# Jarvis v2 — Due-Diligence Brief

> Prepared 2026-07-09 as the attachment for an external due-diligence research run.
> How to read this document: §§1–7 describe the vision, product, users, and founder
> situation. §8 is a numbered register of assumptions we are explicitly asking you to
> attack. §9 is the founder's own prior research — dated claims with sources, to be
> **verified or refuted, not trusted**. §10 lists the questions we most want answered
> critically. Nothing in this document should be treated as established fact unless
> you independently confirm it.

---

## §1. Vision

**Core vision.** Jarvis is *the producer in the box*: an AI that operates a real
digital audio workstation **with** the artist. It hears the session, discusses
arrangement and sound choices in natural language (typed or spoken), executes mixing
and editing moves the artist can see, question, and undo, teaches while it works, and
remembers the artist's taste across sessions. The artist remains the author. The AI
replaces the *hired hands* in the studio — the engineer, the mix assistant, the
session programmer — never the artist.

**Explicit anti-goal:** Jarvis is not a song generator. No type-a-prompt-get-a-song.
We consider full-song generation a different product for a different customer, and
(per our claims in §9) one that our target customer actively distrusts.

**Long-term vision (5-year).** The AI-native production platform whose typed,
undoable **command schema** becomes the standard interface between AI models and
music-production software — the layer every model must speak to touch a session, and
the dataset (which AI-proposed moves real producers accept or reject) that nobody
operating a generator or a legacy DAW can collect.

**One-line positioning:** *You make the music. It runs the studio.*

---

## §2. Problem & who it's for

The gap between "I can hear what I want" and "I know how to get it" is where most
music dies. Producers stall not on creativity but on craft mechanics: why a mix
sounds amateur, how to make drums hit like the reference, what a bridge needs.
Human answers to those questions currently cost either years of learning or an
engineer's hourly rate.

**Personas (target):**
1. **The bedroom producer** — makes beats/songs nights and weekends; can hear that
   their mix is worse than the references but can't diagnose why; can't afford an
   engineer; watches tutorials that don't transfer to *their* session.
2. **The content-creator / semi-pro** — produces music or music-adjacent audio on a
   deadline (artists self-producing, YouTube/TikTok creators, small-label producers);
   values speed and "good enough, fast" over craft mastery; will pay for anything
   that collapses hours into minutes.
3. **The small studio / working producer** — competent, but wants a tireless
   assistant for the mechanical 80% (gain staging, cleanup, comping, first-pass
   mixes) so their attention goes to taste decisions.

**Explicit non-target:** consumers who want finished songs from a text prompt
(the Suno/Udio market). Also out of scope initially: film/game post-production and
live performance.

---

## §3. A session with Jarvis (the product, concretely)

Maya, persona 1, opens Jarvis in a browser tab. Her half-finished track is there —
a normal multitrack DAW: timeline, mixer, piano roll, clips.

She drags in a commercial track she loves and says: **"make my drums hit like the
drums in this."** Jarvis separates the reference into stems locally (nothing is
uploaded), analyzes its drum character — spectral balance, transient snap,
compression feel, ambience — against hers, and answers: *"Your kick is soft at
55–90 Hz and your transients are rounder than the reference. I'm proposing: +2.5 dB
low shelf on the kick, faster compressor attack on the drum bus, and a 12% shorter
room decay. Applying — press play, or undo any move."* Each move appears in the
session as a visible, labeled, individually undoable action — not a bounced "AI'd"
audio file.

She hums a bassline into the mic; it lands as an editable MIDI clip on a bass track.
She asks *"what's this section missing?"* and gets an arrangement observation tied to
her actual project, not generic advice. When she overrides a move — she always can —
Jarvis remembers the preference: next session, it proposes brighter hats without
being asked, because she always pushes hats brighter.

Forty minutes later she exports stems and a mix. Every AI contribution is listed in a
provenance panel. The project file records that a human authored every decision —
the AI only ever *proposed and executed reviewable moves*.

The mechanism under all of this: **AI acts only through the command bus** — the same
typed, undoable command schema the UI itself uses. No hidden audio mutations. That
single architectural rule is our claimed basis for legal safety, community trust,
and defensibility (§5, challenge it).

---

## §4. Feature spec (condensed)

Foundation first: a real browser DAW (free transport/scrub, multitrack audio+MIDI,
recording with latency compensation, mixer with sends/inserts, parameter-addressable
FX, undo-everywhere, offline export). AI features on top:

| # | Feature | What it is | Basis |
|---|---|---|---|
| A1 | **NL producer chat** (flagship) | Conversation (text/voice) → tool calls over the full DAW command schema; multi-step requests decompose into visible commands | Flash-class LLM w/ tool use; frontier model for planning |
| A2 | Mixing/mastering assistant | Local audio analysis (LUFS, spectral, masking) → *explained*, undoable parameter moves | Local DSP + LLM reasoning over features |
| A3 | **Reference matching** | "Make X sound like the X in that song" — (a) in-context: match the sound *as heard in the mix* by moving the existing chain's params; (b) isolated: match the dry source against the reference's separated stem | Local stem-sep + custom match-DSP; EQ matching is known art, transient/ambience matching is our research |
| A4 | Stem separation | Any imported song → stems, fully local in-browser (privacy: unreleased material never leaves the machine) | Demucs via ONNX/WASM |
| A5 | Hum/beatbox → MIDI | Sing an idea → editable MIDI | Spotify basic-pitch (in-browser) + custom drum transcription |
| A6 | MIDI generation | Drums/chords/melody suggestions as *editable MIDI* — the legally clean generation tier | Small symbolic models, local/cheap |
| A7 | Audio generation | One-shots/textures — opt-in, provenance-labeled, licensed APIs only, off by default | Licensed third-party APIs |
| A8 | Arrangement critique | Project-aware structural feedback | LLM over project-structure serialization |
| A9 | **Taste memory** | Accepted/rejected moves + the artist's vocabulary→parameter mappings, fed into every prompt; grows per artist | Preference store |
| A10 | Voice control | Push-to-talk input mode to A1 | Web Speech / local ASR |

**The four things no library provides (our claimed novel work):**
1. The AI-native DAW **command schema** — typed, versioned, undo-safe, self-describing.
2. **DAW-state → LLM context serialization** — token-budgeted session summaries at project/track/clip/chain zoom.
3. A **mix-move evaluation harness** — measuring whether an AI's mixing move objectively helped (unpublished territory, we believe).
4. **Reference-matching DSP beyond EQ curves** — transient-shape distance, compression-character estimation, ambience decomposition.

Prototype heritage: v1 exists — a voice-controlled browser drum machine with an
LLM tool-calling layer (~40-function typed API), a self-correcting retry loop that
discovers plugin schemas from error messages, a neuro-symbolic fallback cascade
(Prolog rules answer common "subjective" commands deterministically at zero cost),
and 14 headless test suites. Built as a university NLP course project; it proved the
interaction model and taught the audio-platform constraints.

---

## §5. Differentiation hypotheses — claims to challenge

We believe each of the following. Your job includes telling us where we're wrong.

- **H1 — The AI-native gap is real.** Incumbent DAWs bolt AI on as features (stem
  separation, mastering presets); their parameter models and undo systems were never
  built to be machine-operated, so a genuine "AI operates the whole DAW" retrofit is
  a multi-year rebuild for them. A command-bus-first architecture is the moat seed.
- **H2 — The data flywheel is collectible only here.** Every accepted/rejected AI
  move is labeled training data on what real producers want. Generators (no
  production workflow) and legacy DAWs (no AI loop) can't collect it.
- **H3 — Taste memory compounds into switching cost.**
- **H4 — Reference matching (A3) is a wow-feature with real research depth** and no
  direct equivalent shipping today.
- **H5 — Copyright-preserving-by-architecture is a marketing weapon.** Human project,
  human decisions, AI executes reviewable moves → outputs stay human-authored works
  in a way generator output arguably doesn't.
- **H6 — The sentiment asymmetry is our tailwind:** producers embrace assistive AI
  and reject generative AI, so anti-AI backlash hurts generators and *helps* a
  control-first assistant — if positioning is disciplined.

---

## §6. Business model hypothesis

Freemium web product. Free tier: the DAW core + local AI (stem separation,
hum-to-MIDI) — which double as community-seeding standalone tools. Pro tier
(**$15–25/mo hypothesis**): the AI producer (A1/A2/A3/A8/A9).

Founder-computed COGS (July 2026 prices, arithmetic in §9): a *heavy* user
(~25 sessions/mo, 40 commands + 3 mix passes each) ≈ **$4.40/mo** in model calls;
median users well under $1. Cost levers: prompt caching, local small-model command
parsing (near-zero marginal cost on the highest-volume call), frontier models only
for planning/mix reasoning. Our claim: **AI COGS is not the existential risk; DAW
build cost and distribution are.**

---

## §7. Founder context & constraints (material to any "founder strategy" answer)

- Solo founder; university student; v1 built as a course project (with a course
  partner who is not continuing; all v2 direction is solo).
- Technical: full-stack JS/TS + Python; NLP/LLM-orchestration experience from v1;
  music producer's ear; **not** (yet) a DSP specialist.
- Funding: none; pre-incorporation; no legal counsel engaged yet.
- Product name "Jarvis" is a known trademark problem (Marvel) — a rename precedes
  any public launch.
- 10 hours available per week alongside studies and work
- can go 6 months before this must pay
- either VC-scale swing vs bootstrapped lifestyle business vs build-to-be-acquired is okay
- haven't identified potential market concretely yet

---

## §8. Assumption register — attack these

| # | Assumption | Falsified if… |
|---|---|---|
| 1 | The assistive-vs-generative sentiment asymmetry (§9: 78% open / 82% anti-generation) holds and is durable through 2027+ | newer surveys show acceptance of full generation among working producers rising fast |
| 2 | No shipping product today is an AI-*native* DAW (AI as the operating layer, not a feature) | you find one with real traction — including stealth/China/open-source |
| 3 | Browser audio latency (~20–50 ms RTT) is acceptable for the target workflow (loop-building/arrangement/mixing; tracking deferred to a desktop wrapper) | producer communities treat browser DAWs as toys regardless of feature depth |
| 4 | The USCO human-authorship framing (AI-as-tool preserves copyright) survives 2026–27 policy/litigation shifts | pending rulings or new guidance collapse the tool-vs-generator distinction |
| 5 | Personas 1–2 will pay $15–25/mo for an AI producer | willingness-to-pay evidence clusters below $10 or at one-time-purchase expectations |
| 6 | Reference-matching DSP (transient/ambience, beyond EQ) is buildable to demo quality by a solo generalist within months | literature/products show it requires specialist DSP teams or doesn't converge |
| 7 | The interaction-data flywheel (H2) is valuable enough to matter at startup scale | model providers' generic tool-use improvements erase the value of domain preference data |
| 8 | Incumbents need years to retrofit AI-native operation (H1) | evidence of Ableton/Image-Line/Apple shipping deep agentic control, or their plugin APIs proving sufficient |

---

## §9. Appendix — founder's prior research (gathered 2026-07-09). Verify, don't trust.

**Market:** Suno raised $400M at a $5.4B valuation (June 2026), 2M+ subscribers,
~$300M projected ARR ([Variety](https://variety.com/2026/digital/news/ai-music-suno-funding-round-400-million-5-4-billion-valuation-1236765727/),
[TechCrunch](https://techcrunch.com/2026/06/03/still-facing-copyright-lawsuits-ai-music-generator-suno-raises-another-400m/));
acquired browser AI-DAW WavTool (June 2025) ([MBW](https://www.musicbusinessworldwide.com/ai-music-platform-suno-acquires-wavtool-moving-into-daw-market/))
and launched "Suno Studio," a generative audio workstation ([PR](https://www.prnewswire.com/news-releases/suno-introduces-suno-studio-a-generative-audio-workstation-built-for-all-creatives-from-seasoned-pros-to-aspiring-artists-302567486.html)).
FL Studio ships Demucs-based stem separation + AI mastering ([DJ Mag](https://djmag.com/tech/fl-studio-adds-stem-separation-and-ai-mastering-new-beta)).
Open-source probe: [ahujasid/ableton-mcp](https://github.com/ahujasid/ableton-mcp)
(~2.8k stars) — Claude operates Ableton via MCP + socket remote script; shallow
state model, default devices only, no undo-safe transactions.

**Legal:** USCO Part 2 report (Jan 2025): purely AI-generated output uncopyrightable;
prompting alone insufficient; AI-as-tool within human process does not taint the work
([Jones Day](https://www.jonesday.com/en/insights/2025/02/copyrightability-of-ai-outputs-us-copyright-office-analyzes-human-authorship-requirement),
[Perkins Coie](https://perkinscoie.com/insights/update/copyright-office-solidifies-stance-copyrightability-ai-generated-works)).
WMG settled with Suno (Nov 2025) and Udio; UMG settled with Udio (Oct 2025); Sony's
fair-use cases live, pivotal ruling expected summer 2026
([MBW](https://www.musicbusinessworldwide.com/warner-music-group-settles-with-suno-strikes-first-of-its-kind-deal-with-ai-song-generator/),
[tracker](https://www.chartlex.com/blog/business/music-industry-ai-lawsuits-tracker-2026)).

**Sentiment:** Muse Group survey: 78% of musicians open to AI, 82% against it
generating their music, 92% demand training transparency ([Muse](https://www.mu.se/posts/muse-group-ai-survey)).
Sonarworks 1,100-producer survey (2026): assistive accepted, generation rejected
([Sonarworks](https://www.sonarworks.com/blog/research/future-music-production-human-producer-survey-2026));
~87% of producers already use some AI tool ([Ari's Take](https://aristake.com/ai-tools-musicians-study/));
listeners increasingly dislike AI music ([NPR, May 2026](https://www.npr.org/2026/05/02/nx-s1-5804489/music-listeners-dislike-ai-music-study)).

**Costs (July 2026):** Gemini 3.1 Flash-Lite $0.10/M in · $0.40/M out; GPT-4.1-mini
$0.40/$1.60; Claude Haiku 4.5 $1/$5; Gemini 3.1 Pro $2/$12
([pricing tables](https://benchlm.ai/llm-pricing), [comparison](https://www.cloudzero.com/blog/llm-api-pricing-comparison/)).
Per-call math: chat command ~3.3k tokens ≈ $0.00042 (Flash-Lite); mix pass ~11.5k
tokens ≈ $0.038 (Pro-class). Local/free: in-browser Demucs stem separation is real
(~3–5 min per song, WASM/WebGPU — [demucs-onnx](https://github.com/StemSplit/demucs-onnx),
[write-up](https://earezki.com/ai-news/2026-04-24-i-ran-a-neural-network-in-a-browser-tab-to-split-a-song-into-stems/));
[basic-pitch](https://github.com/spotify/basic-pitch) runs in-browser (~900 KB model).

**Web-DAW tech:** [Web Audio Modules 2](https://www.webaudiomodules.com/docs/intro/)
(open web plugin standard) + open-source WAM Studio DAW;
[Elementary Audio](https://www.elementary.audio/) (declarative JS/WASM engine);
rubberband-wasm for time-stretch.

---

## §10. What we most want challenged

1. **Is the moat real?** Attack H1/H2 specifically — is "AI-native command bus + preference data" defensible, or is it a feature any incumbent replicates the quarter it matters?
2. **Who kills this first** — Ableton adding agents, Suno Studio adding real editing, an unknown startup already at seed, or open-source MCP tooling becoming good enough for free?
3. **Is the wedge right?** DAW-first vs free-local-tools-first (stem splitter / reference analyzer / hum-to-MIDI) vs plugin/extension-into-existing-DAWs-first — which GTM actually reaches persona 1 and 2?
4. **Solo feasibility, honestly.** Given §7, what scope is realistic in 6/12/24 months, and what should be cut, bought, or open-sourced?
5. **Build vs join.** Is the highest-EV path building this company, or building the command-schema/agent layer as a product for (or an acqui-hire into) an incumbent or a generator moving down-stack?
