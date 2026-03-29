// ─────────────────────────────────────────────
// SEQUENCER
// Mic input, beat detection, recording, playback
// ─────────────────────────────────────────────
import * as Tone from "tone";
import { state, TRACKS, type TrackName, BANDS, COOLDOWN } from "./state";
import { triggerSynth } from "./audio-engine";
import { renderHitMarker } from "../components/timeline";
import { flashPad, flashPill } from "../components/mixer";
import {
  addLog,
  codeLog,
  emitCode,
  showToast,
  startPlayhead,
  stopPlayhead,
} from "../components/ui";

let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let micStream: MediaStream | null = null;
let animFrameId: number | null = null;
let detectIntervalId: ReturnType<typeof setInterval> | null = null;

const prevEnergy = { kick: 0, snare: 0, hihat: 0, clap: 0 } as Record<
  TrackName,
  number
>;

// ─────────────────────────────────────────────
// MIC
// ─────────────────────────────────────────────
export async function startMic(): Promise<boolean> {
  if (audioCtx) {
    try {
      audioCtx.close();
    } catch (e) {}
    audioCtx = null;
    analyser = null;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    audioCtx = new (window.AudioContext ||
      (window as any).webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(micStream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.4;
    source.connect(analyser);
    startWaveform();
    startDetection();
    return true;
  } catch (err: any) {
    codeLog("err", `// Mic error: ${err.message}`);
    addLog(
      "JARVIS",
      "Mic access denied. Use the drum pads to test sounds.",
      null
    );
    return false;
  }
}

export function stopMic() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  if (detectIntervalId) {
    clearInterval(detectIntervalId);
    detectIntervalId = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (audioCtx) {
    try {
      audioCtx.close();
    } catch (e) {}
    audioCtx = null;
  }
  analyser = null;
}

// ─────────────────────────────────────────────
// WAVEFORM
// ─────────────────────────────────────────────
function startWaveform() {
  const canvas = document.getElementById("waveCanvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;

  function draw() {
    animFrameId = requestAnimationFrame(draw);
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    if (!analyser) return;
    const buf = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(buf);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = state.isRecording ? "#FF444488" : "#CCFF0044";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const sw = canvas.width / buf.length;
    for (let i = 0; i < buf.length; i++) {
      const y = ((buf[i] / 128.0) * canvas.height) / 2;
      i === 0 ? ctx.moveTo(0, y) : ctx.lineTo(i * sw, y);
    }
    ctx.stroke();
  }
  draw();
}

// ─────────────────────────────────────────────
// BEAT DETECTION
// ─────────────────────────────────────────────
function startDetection() {
  if (detectIntervalId) {
    clearInterval(detectIntervalId);
    detectIntervalId = null;
  }
  if (!analyser) return;

  const localAnalyser = analyser;
  const localCtx = audioCtx!;
  const bufLen = localAnalyser.frequencyBinCount;
  const sampleRate = localCtx.sampleRate;
  const freqBuf = new Float32Array(bufLen);

  Object.keys(prevEnergy).forEach((k) => (prevEnergy[k as TrackName] = 0));
  let prevOverallEnergy = 0;
  let inOnset = false;
  let onsetSilenceCounter = 0;

  function getOverallEnergy() {
    let sum = 0;
    for (let i = 0; i < bufLen; i++) {
      const lin = Math.pow(10, freqBuf[i] / 20);
      sum += lin * lin;
    }
    return Math.sqrt(sum / bufLen);
  }

  function getBandEnergy(lowHz: number, highHz: number) {
    const lo = Math.floor((lowHz / (sampleRate / 2)) * bufLen);
    const hi = Math.ceil((highHz / (sampleRate / 2)) * bufLen);
    let sum = 0,
      count = 0;
    for (let i = lo; i <= hi && i < bufLen; i++) {
      const lin = Math.pow(10, freqBuf[i] / 20);
      sum += lin * lin;
      count++;
    }
    return count > 0 ? Math.sqrt(sum / count) : 0;
  }

  detectIntervalId = setInterval(() => {
    if (!localAnalyser || localAnalyser !== analyser) {
      clearInterval(detectIntervalId!);
      detectIntervalId = null;
      return;
    }
    if (!state.isRecording) return;

    localAnalyser.getFloatFrequencyData(freqBuf);
    const now = Date.now();
    const sf = state.sensitivity / 5.0;

    if (state.focusMode === "all") {
      const BASE_THRESH = {
        kick: 0.018,
        snare: 0.012,
        hihat: 0.004,
        clap: 0.01,
      };
      for (const type of TRACKS) {
        const energy = getBandEnergy(BANDS[type].low, BANDS[type].high);
        const threshold = BASE_THRESH[type] / sf;
        const delta = energy - prevEnergy[type];
        const cooldownOk = now - state.lastHit[type] > COOLDOWN[type];
        if (delta > threshold * 0.5 && energy > threshold && cooldownOk) {
          state.lastHit[type] = now;
          triggerDrum(type, true);
        }
        prevEnergy[type] = energy * 0.6 + prevEnergy[type] * 0.4;
      }
    } else {
      const focusType = state.focusMode as TrackName;
      const overall = getOverallEnergy();
      const ONSET_THRESH = 0.025 / sf;
      const DELTA_THRESH = 0.015 / sf;
      const delta = overall - prevOverallEnergy;
      const cooldownOk = now - state.lastHit[focusType] > COOLDOWN[focusType];

      if (
        !inOnset &&
        delta > DELTA_THRESH &&
        overall > ONSET_THRESH &&
        cooldownOk
      ) {
        inOnset = true;
        onsetSilenceCounter = 0;
        state.lastHit[focusType] = now;
        triggerDrum(focusType, true);
      }
      if (inOnset) {
        if (overall < ONSET_THRESH * 0.4) {
          onsetSilenceCounter++;
          if (onsetSilenceCounter > 3) inOnset = false;
        } else {
          onsetSilenceCounter = 0;
        }
      }
      prevOverallEnergy = overall * 0.55 + prevOverallEnergy * 0.45;
    }
  }, 15);
}

// ─────────────────────────────────────────────
// TRIGGER DRUM (used by detection + manual pads)
// ─────────────────────────────────────────────
export function triggerDrum(type: TrackName, fromDetection = false) {
  if (!state.synthsReady || state.muted[type]) return;
  if (fromDetection && state.focusMode !== "all" && state.focusMode !== type)
    return;

  triggerSynth(type);
  flashPad(type);

  if (!fromDetection || state.focusMode === "all" || state.focusMode === type) {
    flashPill(type);
  }

  if (state.isRecording && state.recordStart) {
    const t = (Date.now() - state.recordStart) / 1000;
    state.hitLog[type].push(t);
    renderHitMarker(type, t);
  }
}

// ─────────────────────────────────────────────
// PLAYBACK
// ─────────────────────────────────────────────
export function startPlayback() {
  const totalHits = Object.values(state.hitLog).reduce(
    (a, b) => a + b.length,
    0
  );
  if (totalHits === 0) {
    addLog("JARVIS", "Nothing to play — record something first.", null);
    return;
  }

  Tone.Transport.cancel();
  Tone.Transport.stop();
  Tone.Transport.position = 0;

  const allTimes = Object.values(state.hitLog).flat();
  const duration = allTimes.length > 0 ? Math.max(...allTimes) + 0.5 : 4;
  const loopLen =
    Math.ceil(duration / ((60 / state.bpm) * 4)) * ((60 / state.bpm) * 4);

  TRACKS.forEach((type) => {
    state.hitLog[type].forEach((t) => {
      Tone.Transport.schedule((time) => {
        if (state.muted[type]) return;
        triggerSynth(type, time);
        Tone.getDraw().schedule(() => flashPad(type), time);
      }, t);
    });
  });

  Tone.Transport.loopStart = 0;
  Tone.Transport.loopEnd = loopLen;
  Tone.Transport.loop = true;
  Tone.Transport.bpm.value = state.bpm;
  Tone.Transport.start();

  state.isPlaying = true;
  document.getElementById("playBtn")!.textContent = "⏸";
  document.getElementById("playBtn")!.classList.add("active");
  startPlayhead(loopLen);
  addLog(
    "JARVIS",
    `Playing ${totalHits} hits, loop: ${loopLen.toFixed(1)}s`,
    null
  );
}

export function stopPlayback() {
  Tone.Transport.stop();
  Tone.Transport.cancel();
  Tone.Transport.loop = false;
  state.isPlaying = false;
  document.getElementById("playBtn")!.textContent = "▶";
  document.getElementById("playBtn")!.classList.remove("active");
  stopPlayhead();
}

// ─────────────────────────────────────────────
// CLEAR SESSION
// ─────────────────────────────────────────────
export function clearSession() {
  state.isRecording = false;
  if (state.isPlaying) stopPlayback();
  stopMic();

  document.getElementById("recordBtn")!.classList.remove("recording");
  document.getElementById("recordLabel")!.textContent = "BEATBOX";
  document.getElementById("playBtn")!.textContent = "▶";
  document.getElementById("playBtn")!.classList.remove("active");
  document.getElementById("statusDot")!.className = "status-dot";

  TRACKS.forEach((t) => {
    state.hitLog[t] = [];
    const c = document.getElementById(`clips-${t}`);
    if (c) c.innerHTML = "";
  });

  addLog(
    "JARVIS",
    "Session cleared. Choose a focus mode and hit BEATBOX.",
    null
  );
  emitCode("clearSession()");
  showToast("Cleared");
}
