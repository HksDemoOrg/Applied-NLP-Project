# Jarvis v0.8 — samples, sequencer, quantize, live-code

Five things on top of v0.7. Drop-in replacement: same folder structure plus
three new files (`samples.js`, `sequencer.js`, `live-code.js`).

## What's new

### 1. Sample loading (drag-drop)

Drag a `.wav`, `.mp3`, `.ogg`, `.m4a`, or `.flac` onto any pad. That channel
plays the sample instead of the synth. The sample sits upstream of the
existing FX chain, so all your voice commands still work — "add reverb to
kick" reverbs the loaded sample, EQ commands EQ it, etc.

Right-click any pad to reset back to its synth. A green badge with the
truncated filename appears at the bottom of pads with a sample loaded.

### 2. Step sequencer

New tab in the bottom panel: **▦ Sequencer**. Four rows, 16 cells each.
Click cells to toggle. Beat 1 of each quarter is visually emphasized.
Each row has a `⌫` button to clear it. The PLAY PATTERN button starts a
1-bar tempo-synced loop that triggers samples (or synths) on the steps
you've toggled on. Current step highlights as it plays.

The pattern playback is **separate** from the existing free-time hit
playback. You can have both running together: the recorded hits play through
once over 16 seconds, the pattern loops every bar.

### 3. Quantize

In the sequencer toolbar: **⌗ QUANTIZE HITS**. Takes whatever's in `hitLog`
(stuff you beatboxed/recorded) and folds it into a 16-step pattern by
snapping each hit to the nearest 16th note at the current BPM. Every hit
maps into the first bar via modulo, so 4 bars of beatboxed kick → one bar
of pattern.

This is the "hum a rhythm and turn it into a pattern" feature. Beatbox a
groove with your existing record button, then click QUANTIZE, then click
PLAY PATTERN — the rhythm you hummed now loops perfectly in time.

### 4. Binary pattern entry

Type a 16-step pattern into the chat input — bypasses the LLM entirely,
goes straight to the sequencer. Several formats accepted:

- `1 0 0 1 0 0 1 1 1 0 0 1 0 0 1 1` (with focus set to a channel)
- `kick: 1 0 0 1 0 0 1 1 1 0 0 1 0 0 1 1`
- `snare 1001001011001100` (compact)
- `hihat 1010 1010 1010 1010` (groups of 4)

Pattern lands on the sequencer grid, ready to play. (Behavior was wrong
in the earlier v0.8 build I gave you — it spread 16 steps across 16
seconds. Now it correctly uses the 1-bar sequencer.)

### 5. Live-code mode

In the Code Output tab, there's now a **○ LIVE** button next to RUN. Click
it: the editor pulses green, and any new statement you finish typing runs
automatically (250ms after you stop typing). Edit a line in place — the
new version runs, replacing the old.

The implementation only fires syntactically-valid statements, so typing
`setBpm(14` mid-keystroke doesn't error. Comments are skipped. If a line
errors when run, the snapshot doesn't update — your next valid edit retries.

This is the "code becomes music" demo flex. Type `setBpm(140)`, hear it.
Change to `setBpm(180)`, hear it instantly. Type `setVol("kick", 30)`,
hear that. No buttons in between.

## Files changed/added vs v0.7

**New:**
- `samples.js` — channel source abstraction, drag-drop, sample badges
- `sequencer.js` — pattern grid, click handlers, Tone.Sequence playback, quantize
- `live-code.js` — live-mode editor with debounced statement firing

**Modified:**
- `audio.js` — `triggerDrum` checks for loaded sample first
- `transport.js` — `triggerSynthAt` does the same; `clearSession` stops pattern playback
- `api.js` — `setPattern` updates the sequencer grid when called
- `ui.js` — `switchTab` renders sequencer when its tab opens
- `llm.js` — `routeCmd` has the binary-pattern fast-path
- `main.js` — startup hooks for sample drag-drop and sequencer render
- `index.html` — new Sequencer tab, LIVE button, 3 new script tags, version V0.8
- `styles.css` — sample badges, sequencer grid, live-mode pulse

## Try it

1. Open `index.html` in Chrome.
2. **Sample loading:** drag any `.wav` onto a pad. Click the pad to play it.
   Right-click to reset.
3. **Sequencer:** click the ▦ Sequencer tab. Click cells to make a pattern.
   Hit PLAY PATTERN. (No samples needed — synths still work.)
4. **Quantize:** set focus to KICK, hit BEATBOX, beatbox a kick rhythm for
   a few seconds, stop. Open Sequencer tab, hit QUANTIZE HITS. Pattern
   appears.
5. **Binary entry:** in the chat, type `kick: 1 0 0 1 0 0 1 1 1 0 0 1 0 0 1 1`.
   Pattern appears. Open sequencer tab, PLAY PATTERN.
6. **Live code:** click the ⌥ Code Output tab, click ○ LIVE (button turns
   green and pulses). Type `setBpm(140)` — hear BPM change instantly.
   Edit it to `setBpm(180)` — hear that. Try
   `pluginSetParam('kick', 'reverb', 'Mix', 30)`.

## Design notes & open questions for tomorrow

Two things were on the list but I deliberately didn't build them:

### Second instrument family
You said this matters for the demo. I want to talk through the input model
before building it — drum pads have a clean "trigger" semantic, but a synth
needs pitch. Options I'm thinking through:
- A small piano keyboard widget (mouse/keyboard input, very direct)
- Voice notes ("play C minor for 4 bars" → MIDI note pattern)
- Step sequencer extended to pitched notes (each cell holds a note)
- Sample-only — no synth, just load melodic samples and pitch-shift them

These have very different feels and complexity. Worth picking one before
committing.

### Multi-step plans
You initially said this sounded nice in option 2. Then later you said you
*don't* want Jarvis taking initiative, you want hands-on control. Multi-step
plans pull toward the first ("Jarvis: here's a 4-step plan, executing now")
which conflicts with the second. Want to talk through what the right shape
looks like — maybe it's "Jarvis suggests, user approves each step" rather
than "Jarvis plans + executes."

### Other things to figure out tomorrow
- Sample loading from URLs / past projects: right now everything's session-
  local. Do you want a "save this kit" feature?
- The Tone.Player one-shot vs loop question I flagged last time (longer
  samples ringing out vs cutting off on next trigger). Especially relevant
  now that the sequencer fires fast — a loaded snare sample at every 16th
  step would overlap on itself.
- Keyboard shortcut for QUANTIZE? `Q` is already kick-pad. `Shift+Q`?

## Inherited from v0.7 (still true, not regressions)

- Classifier still routes `set kick reverb wet to 25` to the subjective
  path because `wet` is in `SUBJECTIVE_KEYWORDS`. Both paths execute
  correctly but it costs an extra LLM round trip.
- Voice (speech recognition) routes through `routeCmd` so binary pattern
  entry works via voice — but speech recognizers hear "1 0 0 1" as "one
  zero zero one." Future tweak: number-word normalization.

## Compatibility

The eval rig (`jarvis-eval/`) loads only the unchanged STE/plugin/api files
(`state.js`, `config.js`, `plugin-memory.js`, `plugins.js`, `api.js`,
`llm.js`). v0.8 changes `llm.js` to add the binary-pattern fast-path. The
fast-path returns early *before* `classifyCommand` is called, so eval input
(which is never a binary pattern) routes identically. Eval still works
against v0.8 src — verified.
