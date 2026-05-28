// ─────────────────────────────────────────────
// samples.js — per-channel sound source: synth (default) or loaded sample.
//
// Each channel has a "source" that can be 'synth' or 'sample'. The plugin
// chain (EQ, reverb, compressor, etc.) sits downstream of whichever source
// is active, so all parameter commands keep working regardless of source.
//
// Loading: drag-drop a WAV/MP3/OGG file onto a pad. Decoded into a Tone.Player
// which feeds into the same FX chain entry point the synth was using.
//
// v0.8.1 retrigger fix
//   triggerChannel now uses Tone.Player.restart() instead of start(), so
//   rapid retriggers (e.g. 16th-note sequencer at 120 BPM = 125 ms/step
//   with samples longer than 125 ms) cut off the previous instance and
//   start fresh, instead of silently dropping via try/catch. Side effect:
//   long samples no longer ring out across step boundaries — they choke.
//   This is the right default for sequencer use; if you want ringout
//   behavior, that's the open one-shot/loop/choke design question in
//   CHANGELOG.
// ─────────────────────────────────────────────

// Per-channel source state. Default: every channel uses its synth.
const channelSource = {
  kick:  { mode: 'synth', sampleName: null, player: null, buffer: null },
  snare: { mode: 'synth', sampleName: null, player: null, buffer: null },
  hihat: { mode: 'synth', sampleName: null, player: null, buffer: null },
  clap:  { mode: 'synth', sampleName: null, player: null, buffer: null },
};

// Load a sample from a File object onto a channel.
async function loadSampleFromFile(channel, file) {
  if (!TRACKS.includes(channel)) {
    addLog('JARVIS', `Unknown channel: ${channel}`, null);
    return false;
  }
  if (!synthsReady) {
    await initSynths();
  }

  try {
    const arrayBuf = await file.arrayBuffer();
    const audioBuf = await Tone.context.decodeAudioData(arrayBuf);
    return loadSampleFromBuffer(channel, audioBuf, file.name);
  } catch (err) {
    addLog('JARVIS', `Failed to load sample: ${err.message}`, null);
    showToast('Sample load failed');
    return false;
  }
}

// Load from an already-decoded AudioBuffer (used by future auto-fetch / separation paths).
function loadSampleFromBuffer(channel, audioBuffer, displayName = 'sample') {
  const src = channelSource[channel];
  const nodes = toneNodes[channel];
  if (!nodes) return false;

  // Stop and disconnect existing player if any
  if (src.player) {
    try { src.player.stop(); src.player.disconnect(); src.player.dispose(); } catch(e) {}
    src.player = null;
  }

  // Create new player. Tone.Player accepts an AudioBuffer wrapped as Tone.ToneAudioBuffer.
  const toneBuf = new Tone.ToneAudioBuffer(audioBuffer);
  const player = new Tone.Player({ url: toneBuf, autostart: false, fadeOut: 0.01 });

  // Wire into the same FX chain entry point as the synth.
  // The synth's first downstream node is the EQ. We connect player → EQ instead.
  // Both stay connected; only one fires at a time based on src.mode.
  player.connect(nodes.eq);

  src.mode = 'sample';
  src.sampleName = displayName;
  src.player = player;
  src.buffer = toneBuf;
  src.isClip = false; // drag-drop default: sample-as-drum-voice (hit markers).
                      // loadSongDrumLoop overrides to true for waveform clips.

  updatePadVisuals(channel);
  addLog('JARVIS', `Loaded "${displayName}" → ${channel}`, null);
  emitCode(`// loaded sample: ${channel} = "${displayName}"`);
  showToast(`${channel.toUpperCase()} ← ${displayName}`);
  return true;
}

// Reset a channel back to its synth.
function resetChannelToSynth(channel) {
  const src = channelSource[channel];
  if (src.mode === 'synth') return;
  if (src.player) {
    try { src.player.stop(); src.player.disconnect(); src.player.dispose(); } catch(e) {}
  }
  src.mode = 'synth';
  src.sampleName = null;
  src.player = null;
  src.buffer = null;
  src.isClip = false;
  updatePadVisuals(channel);
  if (typeof renderAllMarkers === 'function') renderAllMarkers(channel);
  addLog('JARVIS', `${channel} reset to synth`, null);
  emitCode(`resetChannelToSynth('${channel}')`);
  showToast(`${channel.toUpperCase()} ← synth`);
}

// Trigger a channel — dispatches to synth or sample based on mode.
// `time` is optional (Tone.Transport time for scheduled playback).
// v0.8.12: `velocity` (0..1) scales the sample player's output gain.
// Tone.Player has no per-trigger velocity arg, so we set its dB volume
// just before restart(). Because each retrigger choke-stops the prior
// instance, setting volume.value doesn't cross-contaminate playbacks.
function triggerChannel(channel, time, velocity) {
  const src = channelSource[channel];
  if (src.mode === 'sample' && src.player && src.player.loaded) {
    if (typeof velocity === 'number') {
      try {
        // Tone.gainToDb(0) is -Infinity which Tone treats fine, but we
        // clamp the lower bound to keep things sane.
        src.player.volume.value = Tone.gainToDb(clamp(velocity, 0.001, 1));
      } catch(e) {}
    }
    // v0.9: restart() is SILENT on this Tone build (14.8.49) — it neither
    // plays nor throws, so the old start() fallback in the catch never fired
    // and every sample trigger was inaudible. Do the choke manually instead:
    // stop() cuts any in-flight playback (the v0.8.1 retrigger intent) and
    // start() reliably plays. stop() first also avoids the "already playing"
    // throw that originally drove the choice of restart().
    try {
      if (time !== undefined) { src.player.stop(time); src.player.start(time); }
      else { src.player.stop(); src.player.start(); }
    } catch(e) {
      // Last-ditch: a bare start() (covers the rare stop()-threw case).
      try { (time !== undefined) ? src.player.start(time) : src.player.start(); }
      catch(e2) { /* truly silent failure — give up on this trigger */ }
    }
    return true;
  }
  return false; // caller falls back to synth
}

// Visual indicator on the pad — small badge showing sample name when loaded.
function updatePadVisuals(channel) {
  const padId = 'pad' + channel[0].toUpperCase() + channel.slice(1);
  const pad = document.getElementById(padId);
  if (!pad) return;

  const src = channelSource[channel];
  let badge = pad.querySelector('.sample-badge');

  if (src.mode === 'sample') {
    if (!badge) {
      badge = document.createElement('div');
      badge.className = 'sample-badge';
      pad.appendChild(badge);
    }
    // Show truncated filename
    const short = src.sampleName.length > 14 ? src.sampleName.slice(0, 12) + '…' : src.sampleName;
    badge.textContent = '◆ ' + short;
    badge.title = src.sampleName + ' (right-click pad to reset)';
    pad.classList.add('has-sample');
  } else {
    if (badge) badge.remove();
    pad.classList.remove('has-sample');
  }
}

// ─────────────────────────────────────────────
// Drag-drop wiring — attached to each pad in main.js after init.
// ─────────────────────────────────────────────
function initSampleDragDrop() {
  TRACKS.forEach(channel => {
    const padId = 'pad' + channel[0].toUpperCase() + channel.slice(1);
    const pad = document.getElementById(padId);
    if (!pad) return;

    pad.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      pad.classList.add('drag-over');
    });

    pad.addEventListener('dragleave', (e) => {
      pad.classList.remove('drag-over');
    });

    pad.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      pad.classList.remove('drag-over');

      const files = e.dataTransfer.files;
      if (!files || files.length === 0) return;
      const file = files[0];

      // Accept common audio formats
      if (!/\.(wav|mp3|ogg|m4a|flac)$/i.test(file.name)) {
        showToast('Drop a .wav, .mp3, .ogg, .m4a, or .flac');
        return;
      }
      await loadSampleFromFile(channel, file);
    });

    // Right-click to reset to synth
    pad.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (channelSource[channel].mode === 'sample') {
        resetChannelToSynth(channel);
      }
    });
  });

  addLog('JARVIS', 'Drag a .wav onto any pad to load it as that channel\'s sound. Right-click pad to reset to synth.', null);
}