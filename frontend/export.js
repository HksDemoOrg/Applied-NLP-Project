// ─────────────────────────────────────────────
// export.js — render the loop offline and download as 16-bit PCM WAV.
//
// Why not Tone.Recorder?
//   Tone.Recorder wraps MediaRecorder, which produces webm/opus blobs in
//   Chrome. Users expect .wav for DAW import. Offline rendering also
//   completes far faster than realtime (no need to wait 16 wall-seconds
//   for a 16-second loop).
//
// Why is this so long?
//   Tone.Offline gets its own context; live `toneNodes` and `kickSynth`/
//   etc. are bound to the main context and can't be used directly. We
//   rebuild the entire signal graph inside the offline callback, mirroring
//   audio.js initSynths + createFxChain, then replay each plugin's stored
//   _values into the offline nodes. The plugin-param replay duplicates
//   math from each PluginStub's _applyToTone — keep these in sync if the
//   live versions ever change.
//
// Limitations of v1 (v0.8.13)
//   - Sample channels (loaded WAVs via drag-drop) exported silent. RESOLVED
//     in v0.8.16: we now capture the live sample AudioBuffer, build a
//     fresh Tone.Player inside the offline context, and dispatch hits
//     through it (mirroring live samples.js behavior with velocity-aware
//     dB scaling).
//   - Master-bus effects (none yet) and pattern playback are not in the
//     export — just the free-time hitLog. Pattern bake is a future item.
// ─────────────────────────────────────────────

async function _renderLoopOffline() {
  const loopMusicalSec = TIMELINE_S;
  // hitLog is stored at reference BPM 120. Wall-clock duration scales:
  // at bpm=120 it's 16s, at bpm=200 it's 9.6s. We render exactly one loop.
  const wallClockDur = loopMusicalSec * 120 / bpm;
  const exportBpm = bpm;

  // v0.8.16: Capture sample buffers BEFORE entering Tone.Offline so the
  // closure inside can reference them. channelSource[ch].buffer is a
  // Tone.ToneAudioBuffer; .get() unwraps to the underlying AudioBuffer.
  // AudioBuffers are conceptually context-bound but modern browsers allow
  // them to be replayed via a new BufferSource (or new Tone.Player) in
  // any context, which is what we rely on here.
  const sampleBuffers = {};
  TRACKS.forEach(ch => {
    const src = (typeof channelSource !== 'undefined') ? channelSource[ch] : null;
    if (src && src.mode === 'sample' && src.buffer) {
      try {
        const ab = src.buffer.get();
        if (ab) sampleBuffers[ch] = ab;
      } catch (e) { /* ignore — channel falls back to synth */ }
    }
  });

  const tab = await Tone.Offline(() => {
    // Mirror audio.js initSynths inside the offline context.
    const kick  = new Tone.MembraneSynth({
      pitchDecay: 0.07, octaves: 6,
      envelope: { attack:0.001, decay:0.28, sustain:0, release:0.1 }
    });
    const snare = new Tone.NoiseSynth({
      noise: { type:'white' },
      envelope: { attack:0.001, decay:0.13, sustain:0, release:0.05 }
    });
    const hihat = new Tone.MetalSynth({
      frequency:400, harmonicity:5.1, modulationIndex:32,
      resonance:4000, octaves:1.5,
      envelope: { attack:0.001, decay:0.035, release:0.01 }
    });
    const clap  = new Tone.NoiseSynth({
      noise: { type:'pink' },
      // Match the live clap (audio.js): decay = tail; triggerClapBurst shapes it. (v2)
      envelope: { attack:0.001, decay:0.13, sustain:0, release:0.04 }
    });
    const synthByName = { kick, snare, hihat, clap };

    // v0.8.15: mirror the live master bus (comp → limiter → Destination)
    // so the export sounds like playback, not a dry premix. Read the live
    // node values into the offline copies. If the live master nodes don't
    // exist yet (export called before init — shouldn't happen, but guard),
    // fall back to identity routing.
    let offlineMasterIn;
    if (masterCompressor && masterLimiter) {
      const mComp = new Tone.Compressor({
        threshold: masterCompressor.threshold.value,
        ratio:     masterCompressor.ratio.value,
        attack:    masterCompressor.attack.value,
        release:   masterCompressor.release.value,
        knee:      masterCompressor.knee.value,
      });
      const mLim = new Tone.Limiter(masterLimiter.threshold.value);
      mComp.connect(mLim);
      mLim.toDestination();
      offlineMasterIn = mComp;
    } else {
      offlineMasterIn = Tone.Destination;
    }

    // Build FX chain per channel — mirrors createFxChain in audio.js.
    const offNodes = {};
    function buildChain(name, synth, vol) {
      const eq        = new Tone.EQ3({ low: 0, mid: 0, high: 0, lowFrequency: 400, highFrequency: 2500 });
      const filter    = new Tone.Filter({ frequency: 20000, type: 'lowpass' });
      const comp      = new Tone.Compressor({ threshold: -24, ratio: 2, attack: 0.02, release: 0.25 });
      const dist      = new Tone.Distortion({ distortion: 0 });
      dist.wet.value  = 1; // v0.8.7 — explicit
      const reverb    = new Tone.Freeverb({ roomSize: 0.5, dampening: 3000 });
      reverb.wet.value = 0;
      const gain      = new Tone.Gain(volumeToGain(vol));
      // v0.8.15: terminate at the offline master bus, not Destination.
      // v3: mirror the live clap "smack" bandpass (audio.js) — a pre-FX filter
      // that shapes the noise into a crack before the user FX chain, so a
      // rendered WAV matches playback.
      if (name === 'clap') {
        const smack = new Tone.Filter({ frequency: 1500, type: 'bandpass', Q: 1.2 });
        smack.frequency.value = 1500;
        smack.Q.value = 1.2;
        synth.chain(smack, eq, filter, comp, dist, reverb, gain, offlineMasterIn);
      } else {
        synth.chain(eq, filter, comp, dist, reverb, gain, offlineMasterIn);
      }
      offNodes[name] = { eq, filter, compressor: comp, distortion: dist, reverb, gain };
    }
    TRACKS.forEach(ch => buildChain(ch, synthByName[ch], projectState.channels[ch].volume));

    // v0.8.16: For each channel that has a sample loaded, create an
    // offline Tone.Player from the captured AudioBuffer and wire it into
    // the same FX chain entry (the EQ). Live samples.js wires `player →
    // nodes.eq` — we mirror that exactly. Players coexist with the synth
    // on the same chain; the schedule dispatches to one or the other
    // based on channelSource[ch].mode at export time.
    const offlinePlayers = {};
    TRACKS.forEach(ch => {
      const buf = sampleBuffers[ch];
      if (!buf) return;
      const p = new Tone.Player({
        url: buf, // Tone.Player accepts an AudioBuffer here
        autostart: false,
        fadeOut: 0.01,
      });
      p.connect(offNodes[ch].eq);
      offlinePlayers[ch] = p;
    });

    // Replay plugin _values onto the offline nodes. Mirrors the
    // _applyToTone implementations in plugins.js; keep in sync.
    TRACKS.forEach(ch => {
      const pState = projectState.plugins && projectState.plugins[ch];
      if (!pState) return;
      const n = offNodes[ch];

      // ValhallaRoom
      const r = pState.reverb && pState.reverb.params;
      if (r) {
        if (typeof r.Mix === 'number') n.reverb.wet.value = r.Mix / 100;
        const size = typeof r.Size === 'number' ? r.Size : 50;
        const dec  = typeof r.DecayTime === 'number' ? r.DecayTime : 1.5;
        n.reverb.roomSize.value = clamp(size / 100 * 0.5 + (dec / 10) * 0.5, 0, 1);
        const damp = typeof r.Dampening === 'number' ? r.Dampening : 50;
        const hc   = typeof r.HiCut === 'number' ? r.HiCut : 12000;
        n.reverb.dampening.value = clamp(damp / 100 * 10000 + (20000 - hc) * 0.5, 200, 15000);
      }

      // FabFilter Pro-C
      const cp = pState.compressor && pState.compressor.params;
      if (cp) {
        if (typeof cp.Threshold === 'number') n.compressor.threshold.value = cp.Threshold;
        if (typeof cp.Ratio === 'number')     n.compressor.ratio.value     = Math.min(cp.Ratio, 20);
        if (typeof cp.Attack === 'number')    n.compressor.attack.value    = cp.Attack / 1000;
        if (typeof cp.Release === 'number')   n.compressor.release.value   = cp.Release / 1000;
      }

      // Decapitator
      const s = pState.saturation && pState.saturation.params;
      if (s) {
        const driveN = (s.Drive || 0) / 100;
        const punishB = s.Punish ? 0.3 : 0;
        n.distortion.distortion = clamp(driveN + punishB, 0, 1);
        if (typeof s.Mix === 'number')     n.distortion.wet.value = s.Mix / 100;
        if (typeof s.HighCut === 'number') n.filter.frequency.value = s.HighCut;
      }

      // Ableton EQ Eight
      const eq = pState.eq && pState.eq.params;
      if (eq) {
        const scale = (eq.Scale || 100) / 100;
        if (typeof eq.Band2_Gain === 'number')      n.eq.low.value  = eq.Band2_Gain * scale;
        if (typeof eq.Band4_Gain === 'number')      n.eq.mid.value  = eq.Band4_Gain * scale;
        if (typeof eq.Band7_Gain === 'number')      n.eq.high.value = eq.Band7_Gain * scale;
        if (typeof eq.Band8_Frequency === 'number') n.filter.frequency.value = eq.Band8_Frequency;
      }
    });

    // Apply mute state via gain
    TRACKS.forEach(ch => {
      if (projectState.channels[ch].mute) offNodes[ch].gain.gain.value = 0;
    });

    // Schedule hits — same reference-120 tick math as the live engine.
    // v0.8.16: dispatch to offlinePlayer (sample mode) or synth (default).
    const refTicksPerSec = Tone.Transport.PPQ * 120 / 60; // 384
    TRACKS.forEach(type => {
      const usingSample = !!offlinePlayers[type];
      hitLog[type].forEach(h => {
        const t = hitT(h);
        const v = hitV(h);
        const tickPos = Math.round(t * refTicksPerSec);
        Tone.Transport.schedule((time) => {
          if (usingSample) {
            const player = offlinePlayers[type];
            // Velocity → dB. setValueAtTime at `time` so the value is in
            // place before restart's BufferSource hits the output.
            const dB = Tone.gainToDb(Math.max(0.001, v));
            try { player.volume.cancelScheduledValues(time); } catch(e) {}
            player.volume.setValueAtTime(dB, time);
            // restart() choke-replays from the start; matches live samples.js
            // behavior so a 16th-note pattern with a long sample chops as
            // expected rather than overlapping.
            try { player.restart(time); }
            catch(e) {
              try { player.start(time); } catch(e2) {}
            }
            return;
          }
          switch (type) {
            case 'kick':  synthByName.kick.triggerAttackRelease('C1', '8n', time, v); break;
            case 'snare': synthByName.snare.triggerAttackRelease('16n', time, v); break;
            // Same MetalSynth fix as transport.js triggerSynthAt: re-seat the
            // frequency base at `time` before each offline trigger. Clears the
            // monotonic-schedule timeline (avoids the throw) AND restores audible
            // pitch (Signal can drift toward ~16 Hz from repeated triggers).
            // 400 mirrors the constructor value in audio.js.
            case 'hihat':
              try {
                synthByName.hihat.frequency.cancelScheduledValues(time);
                synthByName.hihat.frequency.setValueAtTime(400, time);
              } catch (e) {}
              synthByName.hihat.triggerAttackRelease('32n', time, v);
              break;
            case 'clap':  triggerClapBurst(synthByName.clap, time, v); break;
          }
        }, `${tickPos}i`);
      });
    });

    Tone.Transport.bpm.value = exportBpm;
    Tone.Transport.start(0);
  }, wallClockDur);

  // Tone.Offline returns a ToneAudioBuffer; unwrap to AudioBuffer.
  return tab.get();
}

// ─────────────────────────────────────────────
// AudioBuffer → 16-bit PCM WAV blob.
// Standard 44-byte RIFF header + interleaved little-endian Int16 samples.
// ─────────────────────────────────────────────
function audioBufferToWav(buffer) {
  const numCh        = buffer.numberOfChannels;
  const sampleRate   = buffer.sampleRate;
  const numFrames    = buffer.length;
  const bytesPerSamp = 2;
  const blockAlign   = numCh * bytesPerSamp;
  const byteRate     = sampleRate * blockAlign;
  const dataSize     = numFrames * blockAlign;

  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  let off = 0;
  const wStr = (s) => { for (let i = 0; i < s.length; i++) view.setUint8(off++, s.charCodeAt(i)); };
  const w32  = (n) => { view.setUint32(off, n, true); off += 4; };
  const w16  = (n) => { view.setUint16(off, n, true); off += 2; };

  wStr('RIFF'); w32(36 + dataSize); wStr('WAVE');
  wStr('fmt '); w32(16); w16(1); // PCM
  w16(numCh); w32(sampleRate); w32(byteRate);
  w16(blockAlign); w16(16); // 16 bits per sample
  wStr('data'); w32(dataSize);

  // Pull all channel data up front
  const chans = [];
  for (let c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));

  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      off += 2;
    }
  }

  return new Blob([ab], { type: 'audio/wav' });
}

// ─────────────────────────────────────────────
// Public entry — render, encode, download.
// ─────────────────────────────────────────────
async function exportLoopWav() {
  const totalHits = TRACKS.reduce((a, ch) => a + (hitLog[ch] || []).length, 0);
  if (totalHits === 0) {
    addLog('JARVIS', 'Nothing to export. Record or click in some hits first.', null);
    showToast('Nothing to export');
    return;
  }

  showToast('Rendering…');
  try {
    const ab = await _renderLoopOffline();
    const blob = audioBufferToWav(ab);

    // Trigger download
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.href = url;
    a.download = `jarvis_loop_${bpm}bpm_${ts}.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    const seconds = ab.duration.toFixed(2);
    addLog('JARVIS', `Exported ${seconds}s WAV (${totalHits} hits, ${bpm} BPM)`, a.download);
    emitCode(`exportLoopWav() // → ${a.download}`);
    showToast('WAV saved');
  } catch (err) {
    addLog('JARVIS', `Export failed: ${err.message}`, null);
    showToast('Export failed');
    console.error(err);
  }
}
