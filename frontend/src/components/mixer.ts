// ─────────────────────────────────────────────
// MIXER
// Pad flashes, mute buttons, volume, focus mode
// ─────────────────────────────────────────────
import { state, TRACKS, type TrackName } from "../engine/state";
import { setVol as engineSetVol } from "../engine/audio-engine";
import { emitCode, addLog, showToast } from "./ui";

export const FOCUS_COLORS = {
  all: { color: "var(--lime)", label: "ALL INSTRUMENTS" },
  kick: { color: "var(--orange)", label: "KICK ONLY" },
  snare: { color: "var(--yellow)", label: "SNARE ONLY" },
  hihat: { color: "var(--green)", label: "HI-HAT ONLY" },
  clap: { color: "var(--purple)", label: "CLAP ONLY" },
};

export function flashPad(type: TrackName) {
  const pad = document.getElementById(
    "pad" + type[0].toUpperCase() + type.slice(1)
  );
  if (pad) {
    pad.classList.add("hit");
    setTimeout(() => pad.classList.remove("hit"), 80);
  }
}

export function flashPill(type: TrackName) {
  const pill = document.getElementById(
    "det" + type[0].toUpperCase() + type.slice(1)
  );
  if (pill) {
    pill.classList.add("active");
    setTimeout(() => pill.classList.remove("active"), 150);
  }
}

export function setFocus(mode: TrackName | "all") {
  state.focusMode = mode;

  document.querySelectorAll(".focus-btn").forEach((b) => {
    b.className = "focus-btn";
    const id = (b as HTMLElement).id.replace("focus-", "");
    if (id === mode) b.classList.add(`selected-${mode}`);
  });

  const ind = document.getElementById("focusIndicator")!;
  const fc = FOCUS_COLORS[mode];
  ind.textContent = fc.label;
  ind.style.color = fc.color;
  ind.style.borderColor = fc.color + "66";
  ind.style.background = fc.color.replace("var(--", "").replace(")", "") + "10";

  TRACKS.forEach((t) => {
    const pill = document.getElementById(
      "det" + t[0].toUpperCase() + t.slice(1)
    );
    if (pill) pill.style.opacity = mode === "all" || mode === t ? "1" : "0.2";
  });

  showToast(`Recording: ${fc.label}`);
  emitCode(`setFocus('${mode}') // detect ${fc.label.toLowerCase()} only`);
  addLog(
    "JARVIS",
    `Focused on ${fc.label.toLowerCase()}. Beatbox only that sound now.`,
    null
  );
}

export function toggleMute(type: TrackName) {
  state.muted[type] = !state.muted[type];
  document
    .getElementById(`mute-${type}`)!
    .classList.toggle("muted", state.muted[type]);
  showToast(`${type.toUpperCase()} ${state.muted[type] ? "muted" : "unmuted"}`);
  emitCode(`mute('${type}', ${state.muted[type]})`);
}

export function setVol(type: TrackName, val: number) {
  document.getElementById(
    "vol" + type[0].toUpperCase() + type.slice(1)
  )!.textContent = String(val);
  engineSetVol(type, val);
}

export function setSens(val: number) {
  state.sensitivity = val;
  document.getElementById("sensVal")!.textContent = String(val);
}
