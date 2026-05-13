// ─────────────────────────────────────────────
// state.js — global state, constants, shared utilities
// ─────────────────────────────────────────────

// Session-scoped flags
let audioCtx = null, analyser = null, micStream = null;
let animFrameId = null, detectIntervalId = null;
let isRecording = false, isPlaying = false;
let recordingPaused = false; // v0.8.5: true when stopPlayback ran while BEATBOX was on. Detection short-circuits and triggerDrum won't append to hitLog. Cleared on startPlayback or BEATBOX toggle.
let sensitivity = 5;
let bpm = 120;
let focusMode = 'all'; // 'all' | 'kick' | 'snare' | 'hihat' | 'clap'
let recordStart = null;
let voiceEnabled = false;
let speechRec = null;
let synthsReady = false;

// Hit logs per channel (timeline positions in seconds)
const hitLog  = { kick: [], snare: [], hihat: [], clap: [] };
const lastHit = { kick: 0, snare: 0, hihat: 0, clap: 0 };
const COOLDOWN = { kick: 130, snare: 110, hihat: 65, clap: 110 };
const muted    = { kick: false, snare: false, hihat: false, clap: false };

// UI constants
const COLORS = { kick: '#FF6B35', snare: '#FFD23F', hihat: '#06FFA5', clap: '#7B61FF' };
const TRACKS = ['kick', 'snare', 'hihat', 'clap'];
const TIMELINE_S = 16;

// Frequency bands for ALL-mode detection
const BANDS = {
  kick:  { low: 50,   high: 160  },
  snare: { low: 180,  high: 800  },
  hihat: { low: 7000, high: 18000 },
  clap:  { low: 900,  high: 4000 },
};

// Shared utilities
function clamp(val, min, max) { return Math.min(max, Math.max(min, val)); }
function volumeToGain(vol) { return Math.pow(clamp(vol, 0, 100) / 100, 1.5); }

// v0.8.12: hitLog entries are {t, v} objects. Helpers below tolerate the
// legacy bare-number format so a pre-v0.8.12 in-memory hitLog (or any
// snapshot from earlier in this session) still works on read — the next
// write to that entry normalizes it to object form via makeHit().
function hitT(h)        { return typeof h === 'number' ? h : h.t; }
function hitV(h)        { return typeof h === 'number' ? 1 : (typeof h.v === 'number' ? h.v : 1); }
function makeHit(t, v)  { return { t: t, v: (v == null ? 1 : clamp(v, 0, 1)) }; }

// Which instruments to detect given focus mode
function getActiveInstruments() {
  return focusMode === 'all' ? TRACKS : [focusMode];
}

// ─────────────────────────────────────────────
// Centralized project state (matches jarvis-types.ts)
// ─────────────────────────────────────────────
const defaultChannel = () => ({
  volume: 80, mute: false, solo: false,
  pattern: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  swing: 0.0, velocity: 0.8,
  eq: { highCut: 20000, lowShelf: 0, midFreq: 1000, midGain: 0 },
  compressor: { attack: 20, release: 250, ratio: 2, threshold: -24 },
  reverb: { wet: 0.0, roomSize: 0.5 },
  distortion: { amount: 0.0, type: 'overdrive' },
  saturation: { amount: 0.0 },
  noise: { amount: 0.0 },
});

const CHANNEL_INIT_VOLS = { kick: 80, snare: 75, hihat: 65, clap: 70 };

const projectState = {
  bpm: 120,
  channels: {
    kick:  { ...defaultChannel(), volume: 80 },
    snare: { ...defaultChannel(), volume: 75 },
    hihat: { ...defaultChannel(), volume: 65 },
    clap:  { ...defaultChannel(), volume: 70 },
  }
};