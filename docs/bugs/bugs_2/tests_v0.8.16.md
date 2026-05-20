# Jarvis — Extended Test Suite (v0.8.16)

| # | Area | Test | Expected | Result |
|---|---|---|---|---|
| 1 | Recording | Press BEATBOX, speak into mic, press BEATBOX again | Markers appear on timeline matching sound timing | |
| 2 | Recording | Press BEATBOX with CLAP focus selected, clap 5 times | Only purple markers appear, no other channels triggered | |
| 3 | Recording | Press KICK pad (Q key) 4 times while recording | 4 yellow kick markers appear evenly on timeline | |
| 4 | Recording | Press BEATBOX, immediately press BEATBOX again without making sound | No markers added, session ends cleanly | |
| 5 | Playback | Record hits then press ▶ — let loop complete twice | Hits repeat on second loop, no drift in timing | |
| 6 | Playback | During playback, change BPM slider from 120 to 160 | Playback tempo increases, hits stay at same musical positions | |
| 7 | Playback | Press ▶ with no hits recorded | Toast says "Nothing to play", no crash | |
| 8 | Undo/redo | Click empty timeline to add hit, Ctrl+Z | Hit disappears | |
| 9 | Undo/redo | Undo past the beginning of session | ↶ button greys out, no crash | |
| 10 | Undo/redo | Make 5 edits, undo 3, make a new edit | Redo stack clears, only new edit and first 2 remain | |
| 11 | Hit editing | Click empty space on SNARE row | Single snare marker appears at click position | |
| 12 | Hit editing | Click an existing marker | Marker is deleted | |
| 13 | Hit editing | Drag a marker past the right edge of the timeline | Marker clamps to end, does not disappear | |
| 14 | Hit editing | Drag a marker vertically to minimum height, press ▶ | That hit plays noticeably quieter than full-height hits | |
| 15 | Hit editing | Shift+click 3 markers, press Esc | All 3 deselect, no markers deleted | |
| 16 | Snap | Record dense hits, snap to 1/4, then snap same hits to 1/8 | 1/8 snap produces more unique positions than 1/4 | |
| 17 | Snap | Snap with no hits recorded | Toast says nothing to quantize, no crash | |
| 18 | Snap | Snap hits to 1/32, press ▶ | Hits play back with very tight grid alignment | |
| 19 | Tap tempo | Tap TAP button twice rapidly (~200ms apart) | BPM updates to ~300 (clamped to 300 max) | |
| 20 | Tap tempo | Tap TAP 8 times at 120 BPM cadence | BPM display settles at 120 ± 3 | |
| 21 | Master FX | Open MASTER, drag COMP THRESH to -40, RATIO to 20 | Playback sounds heavily compressed/pumping | |
| 22 | Master FX | Open MASTER, drag LIMITER CEIL to -12 | Overall output volume noticeably reduced | |
| 23 | Master FX | Tell LLM "tighten the kit", then open MASTER panel | Slider values reflect what the LLM changed | |
| 24 | Save/load | Record hits at BPM 140, save, reload page, load file | BPM shows 140, all markers restored | |
| 25 | Save/load | Save project, load it, press Ctrl+Z | Undo restores pre-load state | |
| 26 | Save/load | Load a project file while hits are already on timeline | Existing hits replaced by loaded hits | |
| 27 | Mute/volume | Drag KICK volume to 0, press ▶ | Kick is silent, other channels audible | |
| 28 | Mute/volume | Click mute button on SNARE, press ▶ | Snare silent, mute button visually active | |
| 29 | Clear | Record hits, press ⏹ CLEAR, press Ctrl+Z | All hits restored | |
| 30 | Clear | Press ⏹ CLEAR during playback | Playback stops, timeline clears, no crash | |
