// ─────────────────────────────────────────────
// MAIN
// Entry point — wires everything together
// ─────────────────────────────────────────────
import "./style.css";
import { state, TRACKS, type TrackName } from "./engine/state";
import { initSynths, setBpm } from "./engine/audio-engine";
import {
  triggerDrum,
  startMic,
  stopMic,
  startPlayback,
  stopPlayback,
  clearSession,
} from "./engine/sequencer";
import { buildTimeline, scrubPlayhead } from "./components/timeline";
import {
  setFocus,
  toggleMute,
  setVol,
  setSens,
  FOCUS_COLORS,
} from "./components/mixer";
import {
  addLog,
  emitCode,
  codeLog,
  showToast,
  switchTab,
  clearCode,
  copyCode,
} from "./components/ui";
import { processCmd } from "./nlp/command-parser";

let speechRec: SpeechRecognition | null = null;

// ─────────────────────────────────────────────
// RECORD TOGGLE
// ─────────────────────────────────────────────
export async function toggleRecord() {
  await initSynths();

  if (!state.isRecording) {
    const ok = await startMic();
    state.isRecording = true;
    state.recordStart = Date.now();

    document.getElementById("recordBtn")!.classList.add("recording");
    document.getElementById("recordLabel")!.textContent = "STOP";
    document.getElementById("statusDot")!.className = "status-dot recording";

    const focusLabel = FOCUS_COLORS[state.focusMode]?.label ?? state.focusMode.toUpperCase();
    addLog("YOU", `Started recording — ${focusLabel}`, null);
    addLog(
      "JARVIS",
      ok
        ? `Listening for ${focusLabel.toLowerCase()}. Beatbox now.`
        : "Mic unavailable. Use the pads.",
      null
    );
    showToast(ok ? `◉ Recording ${focusLabel}` : "Use pads — mic denied");
    emitCode(
      `// ─── Take ${Date.now()} ───\nstartRecording('${state.focusMode}')`
    );
  } else {
    state.isRecording = false;
    stopMic();

    document.getElementById("recordBtn")!.classList.remove("recording");
    document.getElementById("recordLabel")!.textContent = "BEATBOX";
    document.getElementById("statusDot")!.className = "status-dot active";
    setTimeout(() => {
      document.getElementById("statusDot")!.className = "status-dot";
    }, 2000);

    const total = Object.values(state.hitLog).reduce((a, b) => a + b.length, 0);
    const used = TRACKS.filter((t) => state.hitLog[t].length > 0);
    addLog(
      "JARVIS",
      `Recorded ${total} hits. Tracks: ${used.join(", ") || "none"}.`,
      `${state.hitLog.kick.length}K · ${state.hitLog.snare.length}S · ${state.hitLog.hihat.length}HH · ${state.hitLog.clap.length}CL`
    );
    emitCode(`stopRecording() // ${total} hits logged`);
    showToast(`${total} hits recorded`);
  }
}

export function togglePlay() {
  state.isPlaying ? stopPlayback() : startPlayback();
}

// ─────────────────────────────────────────────
// MANUAL PAD HIT
// ─────────────────────────────────────────────
export function manualHit(type: TrackName) {
  if (!state.synthsReady) initSynths().then(() => triggerDrum(type));
  else triggerDrum(type);
}

// ─────────────────────────────────────────────
// CODE RUNNER
// ─────────────────────────────────────────────
export function runCode() {
  const code = (document.getElementById("codeEditor") as HTMLTextAreaElement)
    .value;
  codeLog("info", "// Running...");
  try {
    const api = {
      vol: (type: TrackName, v: number) => {
        setVol(type, v);
        codeLog("ok", `// vol('${type}', ${v}) ✓`);
      },
      mute: (type: TrackName, m: boolean) => {
        state.muted[type] = m;
        document.getElementById(`mute-${type}`)?.classList.toggle("muted", m);
        codeLog("ok", `// mute('${type}', ${m}) ✓`);
      },
      bpm: (v: number) => {
        setBpm(v);
        codeLog("ok", `// bpm(${v}) ✓`);
      },
      setFocus: (m: TrackName | "all") => {
        setFocus(m);
        codeLog("ok", `// setFocus('${m}') ✓`);
      },
      clearSession: () => {
        clearSession();
        codeLog("ok", "// clearSession() ✓");
      },
      pattern: (type: TrackName, steps: number[], bpmVal: number) => {
        codeLog(
          "ok",
          `// pattern('${type}', [${steps}], ${bpmVal}) — playback coming in v0.3`
        );
      },
      log: (msg: string) => codeLog("info", `// ${msg}`),
    };
    const fn = new Function(...Object.keys(api), code);
    fn(...Object.values(api));
    codeLog("ok", "// Done");
  } catch (err: any) {
    codeLog("err", `// Error: ${err.message}`);
  }
}

// ─────────────────────────────────────────────
// VOICE CONTROL
// ─────────────────────────────────────────────
export function toggleVoice() {
  state.voiceEnabled ? disableVoice() : enableVoice();
}

function enableVoice() {
  const SR =
    (window as any).SpeechRecognition ||
    (window as any).webkitSpeechRecognition;
  if (!SR) {
    addLog("JARVIS", "Voice needs Chrome. Use the text input.", null);
    return;
  }
  speechRec = new SR();
  speechRec!.continuous = true;
  speechRec!.interimResults = false;
  speechRec!.onresult = (e: SpeechRecognitionEvent) => {
    const t = e.results[e.results.length - 1][0].transcript
      .trim()
      .toLowerCase();
    addLog("YOU", t, null);
    processCmd(t);
  };
  speechRec!.onerror = (e: SpeechRecognitionErrorEvent) => {
    if (e.error !== "no-speech")
      addLog("JARVIS", `Voice error: ${e.error}`, null);
  };
  speechRec!.start();
  state.voiceEnabled = true;
  document.getElementById("voiceOrb")!.className = "voice-orb listening";
  addLog(
    "JARVIS",
    'Listening. Try: "record kick", "stop", "play", "mute snare", "louder", "clear"',
    null
  );
}

function disableVoice() {
  if (speechRec) speechRec.stop();
  state.voiceEnabled = false;
  document.getElementById("voiceOrb")!.className = "voice-orb";
}

export function sendCmd() {
  const input = document.getElementById("voiceInput") as HTMLInputElement;
  const cmd = input.value.trim().toLowerCase();
  if (!cmd) return;
  addLog("YOU", cmd, null);
  processCmd(cmd);
  input.value = "";
}

// ─────────────────────────────────────────────
// KEYBOARD SHORTCUTS
// ─────────────────────────────────────────────
document.addEventListener("keydown", (e: KeyboardEvent) => {
  if (
    (e.target as HTMLElement).tagName === "INPUT" ||
    (e.target as HTMLElement).tagName === "TEXTAREA"
  )
    return;
  switch (e.key.toLowerCase()) {
    case "r":
      toggleRecord();
      break;
    case " ":
      e.preventDefault();
      togglePlay();
      break;
    case "q":
      manualHit("kick");
      break;
    case "w":
      manualHit("snare");
      break;
    case "e":
      manualHit("hihat");
      break;
    case "a":
      manualHit("clap");
      break;
    case "1":
      setFocus("kick");
      break;
    case "2":
      setFocus("snare");
      break;
    case "3":
      setFocus("hihat");
      break;
    case "4":
      setFocus("clap");
      break;
    case "0":
      setFocus("all");
      break;
  }
});

// ─────────────────────────────────────────────
// INIT
// ─────────────────────────────────────────────
buildTimeline();
initSynths();
setFocus("all");
addLog(
  "JARVIS",
  'v0.2 ready. Pick a focus mode first (or "ALL"), then hit BEATBOX.',
  null
);
addLog(
  "JARVIS",
  "Shortcuts: 0=all 1=kick 2=snare 3=hihat 4=clap · R=record · Space=play · Q/W/E/A=pads",
  null
);
emitCode(
  "// Jarvis v0.2 — session start\n// Every action is logged here as runnable code\n// Edit and hit RUN to replay any action"
);

// ─────────────────────────────────────────────
// EXPOSE GLOBALS (for HTML inline event handlers)
// ─────────────────────────────────────────────
Object.assign(window as any, {
  toggleRecord,
  togglePlay,
  clearSession,
  manualHit,
  runCode,
  toggleVoice,
  sendCmd,
  setFocus,
  toggleMute,
  setVol,
  setSens,
  setBpm,
  switchTab,
  clearCode,
  copyCode,
  scrubPlayhead,
});
