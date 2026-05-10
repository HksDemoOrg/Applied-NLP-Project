// ─────────────────────────────────────────────
// sequencer.js — 1-bar step sequencer
//
// State model: each channel has a 16-step pattern array (already in
// projectState.channels[ch].pattern). The sequencer renders a clickable
// grid for each channel and schedules pattern playback synced to BPM.
//
// Lives ALONGSIDE the existing free-time hit log. Both can play together:
// the hitLog plays once-through, the pattern loops every bar.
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
  const pat = projectState.channels[channel].pattern;
  pat[stepIdx] = pat[stepIdx] ? 0 : 1;
  updateStepCell(channel, stepIdx);
  emitCode(`// step ${stepIdx} on ${channel}: ${pat[stepIdx] ? 'on' : 'off'}`);
}

// Set entire pattern (used by binary entry, quantize, voice cmds)
function setPatternForChannel(channel, steps) {
  if (!projectState.channels[channel]) return;
  if (!Array.isArray(steps) || steps.length !== 16) return;
  projectState.channels[channel].pattern = steps.map(s => s ? 1 : 0);
  renderSequencerRow(channel);
}

// Clear a channel's pattern
function clearPattern(channel) {
  if (!projectState.channels[channel]) return;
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
  for (const t of hits) {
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
