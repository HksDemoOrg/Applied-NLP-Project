// ============================================
// Jarvis Project State — Type Definitions
// ============================================

// --- Effect Parameter Types ---

export interface EQParams {
  highCut: number;      // Hz, range: 1000-20000, default: 20000 (fully open)
  lowShelf: number;     // dB, range: -12 to +12, default: 0
  midFreq: number;      // Hz, range: 200-8000, default: 1000
  midGain: number;      // dB, range: -12 to +12, default: 0
}

export interface CompressorParams {
  attack: number;       // ms, range: 1-100, default: 20
  release: number;      // ms, range: 50-500, default: 250
  ratio: number;        // ratio, range: 1-20, default: 2
  threshold: number;    // dB, range: -60 to 0, default: -24
}

export interface ReverbParams {
  wet: number;          // 0.0-1.0, default: 0.0
  decay: number;        // seconds, range: 0.1-10.0, default: 1.5
}

export interface DistortionParams {
  amount: number;       // 0.0-1.0, default: 0.0 (none)
  type: 'overdrive' | 'fuzz' | 'bitcrush';  // default: 'overdrive'
}

export interface SaturationParams {
  amount: number;       // 0.0-1.0, default: 0.0 (none) — tape emulation character
}

export interface NoiseParams {
  amount: number;       // 0.0-1.0, default: 0.0 (none) — vinyl/tape hiss
}

// --- Channel Types ---

export type ChannelName = 'kick' | 'snare' | 'hihat' | 'bass' | 'synth';

export interface Channel {
  volume: number;       // 0-100, default: 80
  mute: boolean;        // default: false
  solo: boolean;        // default: false
  pattern: number[];    // array of 0s and 1s, length 16 (16-step sequencer)
  swing: number;        // 0.0-1.0, default: 0.0 (no swing)
  velocity: number;     // 0.0-1.0, default: 0.8
  eq: EQParams;
  compressor: CompressorParams;
  reverb: ReverbParams;
  distortion: DistortionParams;
  saturation: SaturationParams;
  noise: NoiseParams;
}

// --- Project State ---

export interface ProjectState {
  bpm: number;          // range: 40-300, default: 120
  channels: Record<ChannelName, Channel>;
}

// --- Default Factories ---

export const defaultEQ: EQParams = {
  highCut: 20000,
  lowShelf: 0,
  midFreq: 1000,
  midGain: 0,
};

export const defaultCompressor: CompressorParams = {
  attack: 20,
  release: 250,
  ratio: 2,
  threshold: -24,
};

export const defaultReverb: ReverbParams = {
  wet: 0.0,
  decay: 1.5,
};

export const defaultDistortion: DistortionParams = {
  amount: 0.0,
  type: 'overdrive',
};

export const defaultSaturation: SaturationParams = {
  amount: 0.0,
};

export const defaultNoise: NoiseParams = {
  amount: 0.0,
};

export const defaultChannel: Channel = {
  volume: 80,
  mute: false,
  solo: false,
  pattern: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  swing: 0.0,
  velocity: 0.8,
  eq: { ...defaultEQ },
  compressor: { ...defaultCompressor },
  reverb: { ...defaultReverb },
  distortion: { ...defaultDistortion },
  saturation: { ...defaultSaturation },
  noise: { ...defaultNoise },
};

export const defaultProjectState: ProjectState = {
  bpm: 120,
  channels: {
    kick:  { ...defaultChannel },
    snare: { ...defaultChannel },
    hihat: { ...defaultChannel },
    bass:  { ...defaultChannel },
    synth: { ...defaultChannel },
  },
};

// --- API Function Signatures ---
// These are the functions the NLP pipeline can call

export type JarvisAPI = {
  // Global
  setBpm:          (bpm: number) => void;
  
  // Per-channel controls
  setVol:          (channel: ChannelName, volume: number) => void;
  toggleMute:      (channel: ChannelName) => void;
  solo:            (channel: ChannelName) => void;
  
  // Pattern
  setPattern:      (channel: ChannelName, steps: number[]) => void;
  setSwing:        (channel: ChannelName, amount: number) => void;
  setVelocity:     (channel: ChannelName, velocity: number) => void;
  
  // Effects
  setEQ:           (channel: ChannelName, params: Partial<EQParams>) => void;
  setCompressor:   (channel: ChannelName, params: Partial<CompressorParams>) => void;
  setReverb:       (channel: ChannelName, params: Partial<ReverbParams>) => void;
  setDistortion:   (channel: ChannelName, params: Partial<DistortionParams>) => void;
  setSaturation:   (channel: ChannelName, amount: number) => void;
  setNoise:        (channel: ChannelName, amount: number) => void;
  
  // Track management
  addTrack:        (channel: ChannelName) => void;
  removeTrack:     (channel: ChannelName) => void;
  
  // Utility
  clearAll:        () => void;
  getProjectState: () => ProjectState;
};
