# Jarvis — Demo Safe List

*Living document. Updated as rehearsals surface new failure modes.*
*Last update: v0.8.17 (May 2026)*

The first section is what to **not do during the demo**. Read it before
stage. The second section is the v0.9 backlog of structural fixes that
make these warnings obsolete — work to pick up after June.

---

## 🚫 BLOCKERS — would visibly break the demo

### B1. The first action on stage must be a user-gesture audio warmup

Chrome's autoplay policy locks the AudioContext until a user gesture. If
the first thing the demo touches is a voice command or auto-trigger, audio
silently won't play.

- **Do:** click ▶ (or any pad) once, hear sound, then begin the rehearsed flow.
- **Don't:** open the page, start speaking, and expect the LLM-issued
  `setMasterCompressor` / `loadSongStem` to produce audio. They'll execute,
  the state will update, but the context is still suspended.
- **Symptom if hit:** no sound, visible activity in the UI, no error in the
  console. Hardest failure mode to recover from on stage.

### B2. Don't speak the next command while the "thinking" indicator is still up

The classifier + LLM round-trip takes 500ms–2s. A new utterance during that
window can queue weirdly or get classified against stale context.

- **Do:** wait until the indicator clears and the previous command's effect
  is audible (or at least visible in the code editor).
- **Don't:** speak rapid-fire. The pacing should feel deliberate — that's
  also better stagecraft.

### B3. Don't Ctrl+Z while BEATBOX recording is active

Mid-recording undo rolls back hits but leaves the mic open. The result is a
visibly-recording-but-undoing state that's confusing on stage.

- **Do:** end the recording first (press BEATBOX again to toggle off),
  *then* undo if needed.
- **Don't:** trust that Ctrl+Z is always safe — it isn't during recording.
- **Workaround if hit:** press BEATBOX to toggle the mic off, then proceed.

---

## ⚠️ RISKY — might cause confusion or weird state

### R1. Don't manually click a knob and then voice-command the same parameter

The legacy setters (`setEQ`, `setDistortion`, `setReverb`, `setComp`) and
the plugin path (`pluginSetParam` via LLM) both write to the same Tone
node but track state in different shapes. After both fire on the same
parameter, `getProjectState()` returns one value while the audio reflects
the most recent write. The LLM's next decision based on state is then
working from drifted info.

- **Do:** for any given channel, pick a control surface and stay with it
  during a single sequence. Either tweak by hand or by voice, not both
  back-to-back.
- **Don't:** drag the kick EQ low knob, then say "lower the kick low end"
  in the next breath.
- **Symptom if hit:** the LLM's response sounds confused about the current
  state, or its "raise it slightly" makes a bigger-than-expected change.

### R2. Don't open the MASTER popover and drag sliders before any other click

The standalone `setMasterCompressor` / `setMasterLimiter` silently no-op
if synth init hasn't completed (which gates on the first user gesture per
B1). Slider thumbs move, audio doesn't change.

- **Do:** click ▶ first (which also resolves B1), then open MASTER.
- **Don't:** make MASTER the first thing you touch.

### R3. Don't expect sample mode to survive a project save/load roundtrip

`channelSource[ch].mode` (synth vs sample) lives outside `projectState`,
so save/load doesn't preserve it. A project saved while the kick channel
was playing a loaded sample will load back in synth mode for that
channel.

- **Do:** if you're going to save the project from stage, save before
  loading any library stems, or accept that reload brings synth mode back.
- **Don't:** plan a flow where you save mid-demo, reload, and expect the
  library-loaded samples to still be on the pads.

### R4. Don't rely on `exportLoopWav` for sample channels live

Per HANDOFF_v0.8.16, sample-channel WAV export is the highest-risk path
in the codebase. The offline render uses fresh Tone.Player instances on
the offline context — the cross-context buffer reference is the failure
point. Sample-synth-mixed loops have been tested less.

- **Do:** if export is part of the demo, render the loop once *before
  stage* and have the file ready. Hit "EXPORT" on stage as a UI gesture,
  but the actual file you hand someone was pre-baked.
- **Don't:** click EXPORT on stage and trust that the resulting WAV will
  be clean if the kit has a mix of sample-mode and synth-mode channels.

### R5. Don't change BPM mid-loop while playback is running

`setBpm` retriggers `scheduleAllHits` which clears existing scheduled
events and re-adds them. There's a brief audible discontinuity. Smooth
enough at 90→100 BPM, less so at 90→160.

- **Do:** stop playback briefly, change BPM, then start. Or change BPM
  before pressing ▶ in the first place.
- **Don't:** issue "match the tempo" while the audience is hearing the
  current loop — there's a half-second of muddle.
- **Workaround if hit:** it self-corrects within one loop cycle. Talk
  over the muddle: "...and now in the tempo of the original..."

---

## 💡 DISCIPLINE — best practices, not hard fails

### D1. Use a USB or external mic, not the laptop mic

The laptop mic picks up room reflections and audience noise, both of
which the BEATBOX classifier will treat as transients. A USB mic with
even basic directionality cuts the false-positive rate dramatically.

### D2. Chrome only

Tone.js 14.x and the BEATBOX detection path are most-tested in Chrome.
Firefox has different AudioContext suspension semantics; Safari has its
own MediaStreamSource quirks. Stick to Chrome for stage.

### D3. Close other audio tabs and notification apps

Other Web Audio contexts share scheduling resources. Slack/Discord
notifications can grab audio focus mid-demo. Mute everything; close
unused tabs. Full screen if possible.

### D4. Have the project pre-loaded before the audience walks in

Don't refresh the page on stage. Don't open the page from a cold tab.
Load the page early, run through one warmup loop, leave it in the
"ready to demo" state.

### D5. Pre-rehearse the exact phrasing you'll use

The LLM resolves "ain't no love" to "heart_of_the_city" reliably ~95% of
the time. The other 5% is "no song matched, please try again," which is
fatal on stage. Rehearse the same words. If something only works with
one specific phrasing, write that phrasing on a notecard.

### D6. Have a panic-button plan

If Jarvis hangs or produces unexpected silence, the recovery is: refresh
the page, load a pre-saved project, resume. Know the keystroke (Ctrl+R
or Cmd+R, then drag the save file onto the page). Practice this once so
the muscle memory is there.

---

## 📌 Stage-day pre-flight checklist

Run through this in the 10 minutes before doors open:

1. ☐ Project loaded, page open, in "ready" state (warmed up once, then
     CLEAR to start fresh, then a single warmup play+stop).
2. ☐ Mic plugged in and selected in OS sound settings.
3. ☐ Browser audio output verified on the actual stage speakers.
4. ☐ `library/` folder present and populated; `library/index.json`
     loads (check console).
5. ☐ Pre-rendered backup WAV of the planned final loop, on the desktop.
6. ☐ Notecard with the song alias list visible to you (not audience).
7. ☐ All other tabs closed; notifications off.
8. ☐ Backup laptop in the bag with the same project, in case primary
     dies. (Optional but cheap insurance.)

---

# v0.9 Backlog — Post-Demo Cleanup

These are the structural fixes that make the warnings above obsolete.
Ordered by impact-to-effort ratio.

## v0.9.1 — Legacy/plugin setter unification (eliminates R1)

Make the legacy setters delegate into the plugin system:

```js
// new setDistortion delegates instead of writing parallel state
function setDistortion(channel, params) {
  if (params.amount !== undefined) {
    pluginSetParam(channel, 'distortion', 'Drive', params.amount * 100);
  }
}
```

One source of truth (`plugins[ch].xxx._values`), legacy API surface
preserved for compatibility. The Tone-node-update happens through
`_applyToTone` only. Drift becomes impossible.

Estimated effort: half a day. Touches `api.js` (4 functions) and any
test that depends on the old `projectState.channels[ch].eq/reverb/dist/comp`
shape (which currently nothing else does, per a grep).

## v0.9.2 — channelSource persistence (eliminates R3)

Add `channelSource[ch].mode` and the sample buffer reference (or at least
the library-source ref like `{songId, stem}`) to `projectState` so
save/load and undo round-trip sample assignments. Avoid embedding raw
audio bytes in the JSON — store a reference and re-fetch on load.

Estimated effort: one day. Schema bump to v0.9 with a load-time migration
for v0.8.x files.

## v0.9.3 — Mid-recording undo guard (eliminates B3)

Make Ctrl+Z while `isRecording` toggle BEATBOX off first, then undo,
atomically. Or: refuse the undo with a toast ("Stop recording first.").
Either is fine — pick whichever feels less surprising in rehearsal.

Estimated effort: 30 minutes.

## v0.9.4 — Master FX pre-init feedback (eliminates the silent half of R2)

When `setMasterCompressor` is called before init, surface a small toast
("Press play to wake the audio engine"). Currently it's silent because we
ripped out the spammy `addLog` line in v0.8.17 — fair trade for the
slider-drag spam, but a stage-day mistake is still silent now. A
one-shot toast (debounced so it fires once per page load, not per drag
event) gets the best of both.

Estimated effort: 15 minutes.

## v0.9.5 — BPM change crossfade (mitigates R5)

When `setBpm` fires mid-playback, schedule a one-cycle crossfade between
the old and new schedules instead of an instant swap. Reduces the
audible muddle to one bar.

Estimated effort: a half-day, real audio work.

## v0.9.6 — Regression test suite (prevents B1/B3/R3 from regressing again)

A `tests/regressions/` folder with a numbered Markdown file per past
fix, each containing:
- The bug description
- The version where it was first observed
- The version where it was fixed
- A 1-minute manual test that reproduces it

Run through the list before each version bump. Not CI-grade — just
institutional memory in checkable form. Suggested starter set:

- T1: Press space before any other click → should not play (B1 baseline);
      then click play → should play.
- T2: Start BEATBOX, do 4 hits, press Ctrl+Z → mic should still close
      cleanly (B3).
- T3: Load a sample on kick, save project, reload page, load project →
      kick should... [current behavior to document; fix in v0.9.2].
- T4: Drag a marker's velocity to ~0, stop playback, click the kick pad
      → should play at full volume (the v0.8.17 fix for live velocity).
- T5: LLM "tighten the kit", Ctrl+Z → master comp should reset to
      pre-tighten values (v0.8.17 fix).
- T6: Set BPM to 91, press play, change BPM to 150 mid-loop → should
      not crash, audio glitch is acceptable for now (R5).
- T7: Export a synth-only loop, verify WAV plays correctly.
- T8: Export a mixed sample+synth loop, verify WAV plays correctly (the
      R4 path).

Estimated effort: half a day to set up the folder structure and write the
first eight. Future regressions get an entry as they're fixed.

---

## How to use this document

Before each rehearsal: glance at the BLOCKERS and RISKY sections, mentally
flag anything in the planned flow that touches one of them.

Before stage: walk through the pre-flight checklist literally.

Each time a new bug is caught and fixed: add a one-line entry to the
v0.9.6 test list. The list is the safety net that prevents the bug from
returning silently the next time someone refactors the surrounding code.
