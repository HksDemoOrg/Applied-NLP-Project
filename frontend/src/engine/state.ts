// ─────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────

export const TRACKS = ["kick", "snare", "hihat", "clap"] as const;
export type TrackName = (typeof TRACKS)[number];

export const COLORS: Record<TrackName, string> = {
  kick: "#FF6B35",
  snare: "#FFD23F",
  hihat: "#06FFA5",
  clap: "#7B61FF",
};

export const COOLDOWN: Record<TrackName, number> = {
  kick: 130,
  snare: 110,
  hihat: 65,
  clap: 110,
};

export const BANDS = {
  kick: { low: 50, high: 160 },
  snare: { low: 180, high: 800 },
  hihat: { low: 7000, high: 18000 },
  clap: { low: 900, high: 4000 },
};

export const TIMELINE_S = 16;

export const state = {
  isRecording: false,
  isPlaying: false,
  sensitivity: 5,
  bpm: 120,
  focusMode: "all" as TrackName | "all",
  recordStart: null as number | null,
  voiceEnabled: false,
  synthsReady: false,

  hitLog: { kick: [], snare: [], hihat: [], clap: [] } as Record<
    TrackName,
    number[]
  >,
  lastHit: { kick: 0, snare: 0, hihat: 0, clap: 0 } as Record<
    TrackName,
    number
  >,
  muted: { kick: false, snare: false, hihat: false, clap: false } as Record<
    TrackName,
    boolean
  >,
};

export function getProjectState() {
  // Returns a snapshot of current project state for the Logic-LM solver.
  // This will be expanded as the Tone.js effects chain is built out.
  return {
    bpm: state.bpm,
    focusMode: state.focusMode,
    hitLog: { ...state.hitLog },
    muted: { ...state.muted },
  };
}

export function getActiveInstruments(): TrackName[] {
  return state.focusMode === "all"
    ? [...TRACKS]
    : [state.focusMode as TrackName];
}
