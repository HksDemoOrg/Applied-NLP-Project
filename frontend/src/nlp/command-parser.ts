// ─────────────────────────────────────────────
// COMMAND PARSER
// Current: simple regex matching (v0.2)
// Future: LLM classifier → STE path or Logic-LM path
// ─────────────────────────────────────────────
import { state, type TrackName } from "../engine/state";
import { adjustVol, setBpm } from "../engine/audio-engine";
import {
  triggerDrum,
  startPlayback,
  stopPlayback,
  clearSession,
} from "../engine/sequencer";
import { setFocus, toggleMute } from "../components/mixer";
import { addLog, emitCode, showToast } from "../components/ui";

export function processCmd(cmd: string) {
  // Focus / record mode
  const focusMatch = cmd.match(
    /record (kick|snare|hi.hat|hihat|clap|all|everything)/
  );
  if (focusMatch) {
    const m = focusMatch[1]
      .replace("hi-hat", "hihat")
      .replace("everything", "all") as TrackName | "all";
    setFocus(m);
    emitCode(`setFocus('${m}') // voice command`);
    return;
  }

  if (cmd.match(/start|beatbox|listen/) && !cmd.match(/stop/)) {
    // toggleRecord() called from main
    return;
  }
  if (cmd.match(/stop record|stop beat|stop listening/)) {
    return;
  }
  if (cmd.match(/^play$|play it|start play/)) {
    if (!state.isPlaying) startPlayback();
    return;
  }
  if (cmd.match(/^stop$|pause|stop play/)) {
    if (state.isPlaying) stopPlayback();
    return;
  }
  if (cmd.match(/clear|reset|start over/)) {
    clearSession();
    return;
  }

  const muteMatch = cmd.match(/(mute|unmute)\s+(kick|snare|hi.hat|hihat|clap)/);
  if (muteMatch) {
    const t = muteMatch[2].replace("hi-hat", "hihat") as TrackName;
    state.muted[t] = muteMatch[1] === "mute";
    document
      .getElementById(`mute-${t}`)!
      .classList.toggle("muted", state.muted[t]);
    addLog("JARVIS", `${t} ${state.muted[t] ? "muted" : "unmuted"}.`, null);
    emitCode(`mute('${t}', ${state.muted[t]})`);
    return;
  }

  if (cmd.match(/louder|turn up/)) {
    const t = (cmd
      .match(/kick|snare|hihat|hi.hat|clap/)?.[0]
      ?.replace("hi-hat", "hihat") || "all") as TrackName | "all";
    adjustVol(t, +4);
    addLog("JARVIS", `${t} louder.`, "+4dB");
    emitCode(`vol('${t}', +4) // relative`);
    return;
  }
  if (cmd.match(/quieter|turn down|lower/)) {
    const t = (cmd
      .match(/kick|snare|hihat|hi.hat|clap/)?.[0]
      ?.replace("hi-hat", "hihat") || "all") as TrackName | "all";
    adjustVol(t, -4);
    addLog("JARVIS", `${t} quieter.`, "-4dB");
    emitCode(`vol('${t}', -4) // relative`);
    return;
  }

  const bpmM = cmd.match(/(\d{2,3})\s*(bpm|tempo)/);
  if (bpmM) {
    const v = parseInt(bpmM[1]);
    if (v >= 60 && v <= 200) {
      setBpm(v);
      addLog("JARVIS", `BPM → ${v}`, null);
      emitCode(`bpm(${v})`);
    }
    return;
  }

  if (cmd.match(/help|what can/)) {
    addLog(
      "JARVIS",
      '"record kick/snare/hihat/clap/all" · "start" · "stop" · "play" · "mute [track]" · "louder/quieter [track]" · "[number] bpm" · "clear"',
      null
    );
    return;
  }

  // Unrecognized — this is where the LLM pipeline will be plugged in (Phase 2)
  addLog(
    "JARVIS",
    `I heard "${cmd}" but don't know that command yet. Phase 2 adds full AI understanding.`,
    null
  );
}
