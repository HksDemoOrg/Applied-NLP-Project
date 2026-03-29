// ─────────────────────────────────────────────
// AUDIO ENGINE
// Tone.js synths, trigger, volume, BPM
// ─────────────────────────────────────────────
import * as Tone from "tone";
import { state, TRACKS, type TrackName } from "./state";

let kickSynth: Tone.MembraneSynth;
let snareSynth: Tone.NoiseSynth;
let hihatSynth: Tone.MetalSynth;
let clapSynth: Tone.NoiseSynth;

export async function initSynths() {
  if (state.synthsReady) return;
  await Tone.start();

  kickSynth = new Tone.MembraneSynth({
    pitchDecay: 0.07,
    octaves: 6,
    envelope: { attack: 0.001, decay: 0.28, sustain: 0, release: 0.1 },
  }).toDestination();
  kickSynth.volume.value = -6;

  snareSynth = new Tone.NoiseSynth({
    noise: { type: "white" },
    envelope: { attack: 0.001, decay: 0.13, sustain: 0, release: 0.05 },
  }).toDestination();
  snareSynth.volume.value = -8;

  hihatSynth = new Tone.MetalSynth({
    harmonicity: 5.1,
    modulationIndex: 32,
    resonance: 4000,
    octaves: 1.5,
    envelope: { attack: 0.001, decay: 0.035, release: 0.01 },
  }).toDestination();
  hihatSynth.volume.value = -12;

  clapSynth = new Tone.NoiseSynth({
    noise: { type: "pink" },
    envelope: { attack: 0.001, decay: 0.09, sustain: 0, release: 0.04 },
  }).toDestination();
  clapSynth.volume.value = -10;

  state.synthsReady = true;
}

export function triggerSynth(type: TrackName, time?: number) {
  switch (type) {
    case "kick":
      kickSynth.triggerAttackRelease("C1", "8n", time);
      break;
    case "snare":
      snareSynth.triggerAttackRelease("16n", time);
      break;
    case "hihat":
      // hihatSynth.triggerAttackRelease("32n", time);
      snareSynth.triggerAttackRelease("16n", time);
      break;
    case "clap":
      clapSynth.triggerAttackRelease("16n", time);
      break;
  }
}

export function setVol(type: TrackName, val: number) {
  const synths = {
    kick: kickSynth,
    snare: snareSynth,
    hihat: hihatSynth,
    clap: clapSynth,
  };
  if (synths[type] && state.synthsReady) {
    synths[type].volume.value = val;
  }
}

export function adjustVol(target: TrackName | "all", delta: number) {
  const synths = {
    kick: kickSynth,
    snare: snareSynth,
    hihat: hihatSynth,
    clap: clapSynth,
  };
  const targets = target === "all" ? TRACKS : [target];
  targets.forEach((t) => {
    if (synths[t] && state.synthsReady) {
      synths[t].volume.value = Math.max(
        -40,
        Math.min(0, synths[t].volume.value + delta)
      );
    }
  });
}

export function setBpm(val: number) {
  state.bpm = val;
  Tone.Transport.bpm.value = val;
  document.getElementById("bpmDisplay")!.textContent = String(val);
  document.getElementById("bpmVal")!.textContent = String(val);
}

export function getSynths() {
  return { kickSynth, snareSynth, hihatSynth, clapSynth };
}
