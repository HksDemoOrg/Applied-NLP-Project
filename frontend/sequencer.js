// ─────────────────────────────────────────────
// sequencer.js — 1-bar step sequencer + hit quantization
//
// State model: each channel has a 16-step pattern array (already in
// projectState.channels[ch].pattern). The sequencer renders a clickable
// grid for each channel and schedules pattern playback synced to BPM.
//
// Lives ALONGSIDE the existing free-time hit log. Both can play together:
// the hitLog plays once-through, the pattern loops every bar.
//
// v0.8.10 additions
//   quantizeHits / quantizeAllHits / setQuantizeGrid — snap hitLog
//   positions to a grid in place (preserves multi-bar timing). Distinct
//   from quantizeChannelToPattern below, which folds hits into a single
//   16-step pattern.
//
// v0.8.9 additions
//   toggleStep / setPatternForChannel / clearPattern now snapshot for
//   undo before mutating the pattern.
//
// v0.8.1 change: stopPatternPlayback now also clears Tone.Transport.loop
// if hit playback isn't using it (previously left it true, which was
// harmless but inconsistent with stopPlayback's behavior).
// ─────────────────────────────────────────────

let patternPlaying = false;
let patternLoopId = null;

// Toggle a single step in a channel's pattern
function toggleStep(channel, stepIdx) {
  if (!projectState.channels[channel]) return;
  if (typeof pushUndo === 'function') pushUndo(); // v0.8.9 undo
  const pat = projectState.channels[channel].pattern;
  pat[stepIdx] = pat[stepIdx] ? 0 : 1;
  updateStepCell(channel, stepIdx);
  emitCode(`// step ${stepIdx} on ${channel}: ${pat[stepIdx] ? 'on' : 'off'}`);
}

// Set entire pattern (used by binary entry, quantize, voice cmds)
function setPatternForChannel(channel, steps) {
  if (!projectState.channels[channel]) return;
  if (!Array.isArray(steps) || steps.length !== 16) return;
  if (typeof pushUndo === 'function') pushUndo(); // v0.8.9 undo
  projectState.channels[channel].pattern = steps.map(s => s ? 1 : 0);
  renderSequencerRow(channel);
}

// Clear a channel's pattern
function clearPattern(channel) {
  if (!projectState.channels[channel]) return;
  if (typeof pushUndo === 'function') pushUndo(); // v0.8.9 undo
  projectState.channels[channel].pattern = new Array(16).fill(0);
  renderSequencerRow(channel);
  emitCode(`clearPattern('${channel}')`);
}

// ─────────────────────────────────────────────
// RENDER — builds the grid into #sequencerArea
// ─────────────────────────────────────────────
function renderSequencer() {
  const area = document.getElementById('sequencerArea');
  if (!area) return;
  area.innerHTML = '';

  TRACKS.forEach(channel => {
    const row = document.createElement('div');
    row.className = 'seq-row';
    row.id = `seq-row-${channel}`;

    const label = document.createElement('div');
    label.className = 'seq-label';
    label.style.color = COLORS[channel];
    label.textContent = channel.toUpperCase();
    row.appendChild(label);

    const cells = document.createElement('div');
    cells.className = 'seq-cells';
    cells.id = `seq-cells-${channel}`;

    for (let i = 0; i < 16; i++) {
      const cell = document.createElement('div');
      cell.className = 'seq-cell';
      cell.dataset.channel = channel;
      cell.dataset.step = i;
      // Visual emphasis on beat 1 of each quarter
      if (i % 4 === 0) cell.classList.add('seq-beat');
      cell.addEventListener('click', () => toggleStep(channel, i));
      cells.appendChild(cell);
    }
    row.appendChild(cells);

    const clearBtn = document.createElement('button');
    clearBtn.className = 'seq-clear-btn';
    clearBtn.textContent = '⌫';
    clearBtn.title = `Clear ${channel} pattern`;
    clearBtn.addEventListener('click', () => clearPattern(channel));
    row.appendChild(clearBtn);

    area.appendChild(row);
    renderSequencerRow(channel);
  });
}

// Update visual state of all cells in a channel's row
function renderSequencerRow(channel) {
  const pat = projectState.channels[channel]?.pattern;
  if (!pat) return;
  for (let i = 0; i < 16; i++) {
    updateStepCell(channel, i);
  }
}

function updateStepCell(channel, stepIdx) {
  const cells = document.getElementById(`seq-cells-${channel}`);
  if (!cells) return;
  const cell = cells.children[stepIdx];
  if (!cell) return;
  const on = projectState.channels[channel].pattern[stepIdx];
  cell.classList.toggle('on', !!on);
  cell.style.background = on ? COLORS[channel] : '';
}

// Highlight current step during playback (called from scheduler)
function highlightCurrentStep(stepIdx) {
  document.querySelectorAll('.seq-cell.playing').forEach(c => c.classList.remove('playing'));
  TRACKS.forEach(channel => {
    const cells = document.getElementById(`seq-cells-${channel}`);
    if (cells && cells.children[stepIdx]) {
      cells.children[stepIdx].classList.add('playing');
    }
  });
}

// ─────────────────────────────────────────────
// PATTERN PLAYBACK — uses Tone.Sequence for tempo-synced 16-step loops
// ─────────────────────────────────────────────
function startPatternPlayback() {
  if (patternPlaying) return;
  if (!synthsReady) { initSynths().then(startPatternPlayback); return; }

  Tone.Transport.bpm.value = bpm;

  // One Sequence per channel. Each fires on its own steps.
  patternLoopId = new Tone.Sequence((time, stepIdx) => {
    TRACKS.forEach(channel => {
      if (muted[channel]) return;
      const pat = projectState.channels[channel].pattern;
      if (pat[stepIdx]) {
        triggerSynthAt(channel, time);
        // UI flash via Tone.Draw to stay in sync with audio time
        Tone.getDraw().schedule(() => {
          const pad = document.getElementById('pad' + channel[0].toUpperCase() + channel.slice(1));
          if (pad) { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 60); }
        }, time);
      }
    });
    Tone.getDraw().schedule(() => highlightCurrentStep(stepIdx), time);
  }, [...Array(16).keys()], '16n');

  patternLoopId.start(0);
  if (Tone.Transport.state !== 'started') Tone.Transport.start('+0.05');

  patternPlaying = true;
  const btn = document.getElementById('seqPlayBtn');
  if (btn) { btn.textContent = '⏸ STOP PATTERN'; btn.classList.add('active'); }
  showToast('Pattern playing');
}

function stopPatternPlayback() {
  if (!patternPlaying) return;
  if (patternLoopId) { patternLoopId.stop(); patternLoopId.dispose(); patternLoopId = null; }
  // Only stop Transport / reset loop if hit-log playback isn't using it.
  if (!isPlaying) {
    Tone.Transport.stop();
    Tone.Transport.loop = false;
  }
  patternPlaying = false;
  document.querySelectorAll('.seq-cell.playing').forEach(c => c.classList.remove('playing'));
  const btn = document.getElementById('seqPlayBtn');
  if (btn) { btn.textContent = '▶ PLAY PATTERN'; btn.classList.remove('active'); }
}

function togglePatternPlayback() {
  if (patternPlaying) stopPatternPlayback();
  else startPatternPlayback();
}

// ─────────────────────────────────────────────
// QUANTIZE — turns hitLog (free-time hits) into a 16-step pattern.
// This is the "hum/beatbox a rhythm and turn it into a sequencer pattern"
// feature. Takes hits from the first bar's worth of recording and snaps
// each one to the nearest 16th note.
// ─────────────────────────────────────────────
function quantizeChannelToPattern(channel) {
  const hits = hitLog[channel] || [];
  if (hits.length === 0) {
    addLog('JARVIS', `No ${channel} hits to quantize. Record some first.`, null);
    return false;
  }

  // Bar duration at current BPM. 4 beats per bar, 60/bpm seconds per beat.
  const beatSec = 60 / bpm;
  const barSec = beatSec * 4;
  const stepSec = barSec / 16;

  // Take all hits and fold them into a single bar (mod barSec).
  // For typical recordings (the user beatboxed for 4-8 bars), this captures
  // the recurring rhythm pattern.
  const pattern = new Array(16).fill(0);
  for (const h of hits) {
    const t = hitT(h); // v0.8.12: tolerate {t, v} object form
    const tInBar = ((t % barSec) + barSec) % barSec;
    const stepIdx = Math.round(tInBar / stepSec) % 16;
    pattern[stepIdx] = 1;
  }

  setPatternForChannel(channel, pattern);
  addLog('JARVIS', `Quantized ${hits.length} ${channel} hits → ${pattern.join('')}`, null);
  emitCode(`// quantized ${channel}: ${pattern.join('')}`);
  showToast(`${channel.toUpperCase()} quantized`);
  return true;
}

function quantizeAllToPattern() {
  let any = false;
  TRACKS.forEach(ch => {
    if ((hitLog[ch] || []).length > 0) {
      quantizeChannelToPattern(ch);
      any = true;
    }
  });
  if (!any) addLog('JARVIS', 'No hits recorded yet. Beatbox a rhythm first, then click QUANTIZE.', null);
}

// ─────────────────────────────────────────────
// BAKE — materialize the 16-step sequencer pattern onto the main timeline
// (the "playlist"), so the sequenced beat becomes editable hits that play with
// ▶. Inverse of quantizeChannelToPattern. The grid is one bar of 16th notes;
// the timeline loop is 8 bars (TIMELINE_S at reference BPM 120), so the bar is
// repeated across all 8 bars. Positions are in reference-120 musical seconds
// (same frame as quantizeHits + scheduling), so it's correct at ANY playback
// BPM — this is the fixed version of the v0.8.1 renderPatternAsHits, which used
// a BPM-independent TIMELINE_S/16 step that rendered wrong at BPM != 60.
// Replaces hits only on channels that have a non-empty pattern; skips loaded
// loop-stems (isClip) so it never clobbers a song loop. One undo step.
// ─────────────────────────────────────────────
function bakePatternToTimeline() {
  const stepSec = _gridStepSec(16);                 // 0.125s — a 16th at ref-120
  const barSec  = stepSec * 16;                      // 2.0s — one bar
  const numBars = Math.max(1, Math.round(TIMELINE_S / barSec)); // 8

  if (typeof startBatch === 'function') startBatch();
  let baked = 0, channelsHit = 0;
  TRACKS.forEach(ch => {
    const pat = projectState.channels[ch] && projectState.channels[ch].pattern;
    if (!pat || !pat.some(s => s)) return;           // skip empty patterns
    // Never clobber a loaded loop-stem (it rides a single t=0 clip trigger).
    if (typeof channelSource !== 'undefined' && channelSource[ch] && channelSource[ch].isClip) {
      addLog('JARVIS', `Skipped ${ch} — it holds a loaded loop, not a synth.`, null);
      return;
    }
    if (typeof pushUndo === 'function') pushUndo();   // no-op inside the batch
    hitLog[ch].length = 0;                            // replace this channel's hits
    for (let b = 0; b < numBars; b++) {
      for (let i = 0; i < 16; i++) {
        if (pat[i]) { hitLog[ch].push(makeHit(b * barSec + i * stepSec, 1)); baked++; }
      }
    }
    hitLog[ch].sort((a, b2) => hitT(a) - hitT(b2));
    if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
    channelsHit++;
  });
  if (typeof endBatch === 'function') endBatch();

  if (channelsHit === 0) {
    addLog('JARVIS', 'No sequencer pattern to bake — click some steps in the Sequencer tab first.', null);
    return false;
  }
  if (typeof isPlaying !== 'undefined' && isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();
  addLog('JARVIS', `Baked the pattern onto the timeline — ${baked} hits across ${channelsHit} channel(s). Press ▶ to play it from the timeline.`, null);
  emitCode('bakePatternToTimeline()');
  showToast('Pattern → timeline');
  return true;
}

// ─────────────────────────────────────────────
// v0.8.10 — QUANTIZE HITS (snap-in-place, preserves multi-bar timing)
//
// Different from quantizeChannelToPattern above: that function folds
// multi-bar hits into a single 16-step pattern (destroys timing detail).
// quantizeHits keeps hits as hits on the timeline but snaps each one's
// t-value toward the nearest grid subdivision. amount=1 is full snap,
// amount=0 is no change, in between is linear interpolation (Ableton-
// style "soft quantize").
//
// Grid is expressed at REFERENCE BPM 120 so it stays in the same
// coordinate frame as scheduling and the playhead. 1/16 at 120 BPM =
// 60/120/4 = 0.125s. At a different playback BPM the audio wall-clock
// timing follows BPM, but the *positions on the timeline* are stable.
// ─────────────────────────────────────────────
const QUANTIZE_REFERENCE_BPM = 120;
let _quantizeGrid = 16; // 4, 8, 16, 32 — also exposed via setQuantizeGrid

function _gridStepSec(gridDiv) {
  // gridDiv = how many subdivisions per beat * 1/4. 4 = quarter, 16 = sixteenth.
  // beatSec at reference 120 = 0.5. stepSec = beatSec * 4 / gridDiv.
  const beatSec = 60 / QUANTIZE_REFERENCE_BPM;
  return beatSec * 4 / gridDiv;
}

function quantizeHits(channel, gridDiv, amount) {
  if (!TRACKS.includes(channel)) { codeLog('err', `// quantizeHits: unknown channel '${channel}'`); return 0; }
  gridDiv = gridDiv || _quantizeGrid;
  amount = (typeof amount === 'number') ? clamp(amount, 0, 1) : 1;
  const hits = hitLog[channel];
  if (!hits || hits.length === 0) return 0;

  if (typeof pushUndo === 'function') pushUndo();

  const stepSec = _gridStepSec(gridDiv);
  let moved = 0;
  for (let i = 0; i < hits.length; i++) {
    // v0.8.12: hits are {t, v} objects (tolerates legacy bare-number entries)
    const t = hitT(hits[i]);
    const v = hitV(hits[i]);
    const snapped = Math.round(t / stepSec) * stepSec;
    const newT = clamp(t + amount * (snapped - t), 0, TIMELINE_S);
    if (Math.abs(newT - t) > 1e-6) moved++;
    hits[i] = makeHit(newT, v);
  }
  hits.sort((a, b) => hitT(a) - hitT(b));
  if (typeof renderAllMarkers === 'function') renderAllMarkers(channel);
  if (isPlaying && typeof scheduleAllHits === 'function') scheduleAllHits();

  emitCode(`quantizeHits('${channel}', ${gridDiv}, ${amount.toFixed(2)}) // ${moved} of ${hits.length} moved`);
  return moved;
}

function quantizeAllHits(gridDiv, amount) {
  gridDiv = gridDiv || _quantizeGrid;
  amount = (typeof amount === 'number') ? amount : 1;
  // Batch so one click of the Q button = one undo step, not 4.
  if (typeof startBatch === 'function') startBatch();
  let totalMoved = 0, anyHits = false;
  TRACKS.forEach(ch => {
    if ((hitLog[ch] || []).length > 0) {
      anyHits = true;
      totalMoved += quantizeHits(ch, gridDiv, amount);
    }
  });
  if (typeof endBatch === 'function') endBatch();
  if (!anyHits) {
    addLog('JARVIS', 'No hits to quantize yet. Record or click some in first.', null);
    return;
  }
  addLog('JARVIS', `Snapped ${totalMoved} hits to 1/${gridDiv} at ${Math.round(amount * 100)}% strength.`, null);
  showToast(`Quantized 1/${gridDiv}`);
}

function setQuantizeGrid(div) {
  div = parseInt(div);
  if (![4, 8, 16, 32].includes(div)) return;
  _quantizeGrid = div;
  const sel = document.getElementById('quantizeGrid');
  if (sel && parseInt(sel.value) !== div) sel.value = String(div);
}