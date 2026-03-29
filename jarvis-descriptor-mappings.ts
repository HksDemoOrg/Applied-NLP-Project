// ============================================
// Jarvis Descriptor Knowledge Base — MVP Draft
// ============================================
// Each descriptor maps to parameter deltas applied against current project state.
// Deltas are relative to current values unless noted as absolute targets.
// Sources: general music production consensus, cross-referenced with
// LLM2Fx (Doh et al.), SAFE Project (Stables et al. 2014), Sabin et al. 2011.
// To be validated by producer feedback and refined with research data.

export const descriptorMappings = {

  // === TONAL DESCRIPTORS ===

  "darker": {
    "eq": { "highCut": -2000, "lowShelf": +3 },
    "reverb": { "wet": +0.15, "decay": +0.5 },
    "distortion": +0.2,
    "tape_saturation": +0.3,
    "velocity": -0.1
  },

  "brighter": {
    "eq": { "highCut": +3000, "lowShelf": -2, "midGain": +2, "midFreq_target": 6000 },
    "reverb": { "wet": -0.1 },
    "velocity": +0.1
  },

  "shinier": {
    // Similar to brighter but more focused on very high frequencies
    "eq": { "highCut": +4000, "midGain": +3, "midFreq_target": 8000 },
    "compressor": { "attack": -5 }
  },

  "warmer": {
    "eq": { "highCut": -1500, "lowShelf": +2, "midGain": +1, "midFreq_target": 400 },
    "tape_saturation": +0.2,
    "reverb": { "wet": +0.05 }
  },

  "lighter": {
    // Opposite of darker — open up highs, reduce low weight
    "eq": { "highCut": +2000, "lowShelf": -3 },
    "reverb": { "wet": -0.1, "decay": -0.3 },
    "velocity": +0.1
  },

  // === DYNAMICS DESCRIPTORS ===

  "punchier": {
    "compressor": { "attack": -10, "ratio": +2, "threshold": +4 },
    "eq": { "midGain": +3, "midFreq_target": 2500 },
    "velocity": +0.15
  },

  "softer": {
    "compressor": { "attack": +15, "ratio": -1 },
    "eq": { "highCut": -1000 },
    "velocity": -0.15,
    "reverb": { "wet": +0.1 }
  },

  "louder": {
    "volume": +15
  },

  "quieter": {
    "volume": -15
  },

  // === TEXTURE DESCRIPTORS ===

  "crispy": {
    "eq": { "highCut": +3000, "midGain": +3, "midFreq_target": 8000 },
    "compressor": { "attack": -8, "ratio": +1 },
    "distortion": +0.05
  },

  "crunchy": {
    "distortion": +0.3,
    "tape_saturation": +0.2,
    "eq": { "midGain": +2, "midFreq_target": 1500 },
    "compressor": { "ratio": +2 }
  },

  "distorted": {
    "distortion": +0.5,
    "tape_saturation": +0.3,
    "compressor": { "ratio": +3, "threshold": +6 }
  },

  "muddy": {
    // This is usually what something sounds like, not what you want.
    // If user says "it sounds muddy" → fix by doing opposite.
    // If user says "make it muddy" → these values.
    "eq": { "midGain": +4, "midFreq_target": 300, "highCut": -3000 },
    "reverb": { "wet": +0.2, "decay": +1.0 }
  },

  "cleaner": {
    // Opposite of muddy — cut low-mid buildup, open highs
    "eq": { "midGain": -3, "midFreq_target": 300, "highCut": +2000 },
    "reverb": { "wet": -0.15, "decay": -0.5 },
    "compressor": { "ratio": -1 }
  },

  "crackling": {
    "noise": +0.3,
    "tape_saturation": +0.4,
    "eq": { "highCut": -4000 },
    "bit_reduction": +0.3
  },

  "noisy": {
    "noise": +0.25,
    "tape_saturation": +0.15,
    "reverb": { "wet": +0.1 }
  },

  // === SPACE DESCRIPTORS ===

  "more reverb": {
    "reverb": { "wet": +0.2, "decay": +1.0 }
  },

  "drier": {
    "reverb": { "wet": -0.2, "decay": -0.5 }
  },

  "spacious": {
    "reverb": { "wet": +0.25, "decay": +1.5 },
    "eq": { "highCut": +2000 }
    // Note: panning/stereo width not yet in Jarvis API, add later
  },

  "tighter": {
    "reverb": { "wet": -0.15, "decay": -0.7 },
    "compressor": { "attack": -8, "ratio": +1 }
  },

  // === PITCH/SPEED DESCRIPTORS ===

  "slower": {
    "bpm": -10
  },

  "quicker": {
    "bpm": +10
  },

  "higher pitch": {
    // Would require pitch shifting — not in MVP API yet
    // Placeholder: boost high frequencies to simulate
    "eq": { "midGain": +3, "midFreq_target": 4000, "lowShelf": -3 }
  },

  "lower pitch": {
    // Same limitation — pitch shifting not in MVP
    "eq": { "lowShelf": +4, "highCut": -2000 }
  },

  // === VIBE/ENERGY DESCRIPTORS ===

  "boomy": {
    "eq": { "lowShelf": +5, "midGain": +2, "midFreq_target": 200 },
    "compressor": { "attack": -5, "ratio": +2 },
    "reverb": { "decay": +0.5 }
  },

  "murder": {
    // Aggressive, dark, hard-hitting
    "distortion": +0.4,
    "compressor": { "attack": -10, "ratio": +4, "threshold": +6 },
    "eq": { "highCut": -3000, "lowShelf": +4, "midGain": +3, "midFreq_target": 2000 },
    "tape_saturation": +0.3,
    "velocity": +0.2
  },

  // === GENRE DESCRIPTORS ===

  "boom-bap": {
    "compressor": { "attack": -8, "ratio": +3 },
    "eq": { "midGain": +2, "midFreq_target": 2000, "lowShelf": +3 },
    "reverb": { "wet": +0.15, "decay": +0.8 },
    "swing": +0.35,
    "velocity": +0.1,
    "bpm_target_range": [85, 95],
    "meta_notes": "Punchy kick, snappy snare with reverb tail, swing feel, chopped sample aesthetic"
  },

  "808 sound": {
    "eq": { "lowShelf": +6, "highCut": -4000, "midGain": -2, "midFreq_target": 800 },
    "compressor": { "attack": +20, "release": +100 },
    "reverb": { "decay": +2.0, "wet": +0.05 },
    "meta_notes": "Deep sub-bass character, long sustain/decay, sine wave quality, minimal mid-range"
  },

  "lo-fi": {
    "eq": { "highCut": -5000, "lowShelf": +2 },
    "tape_saturation": +0.4,
    "noise": +0.2,
    "bit_reduction": +0.2,
    "velocity": -0.15,
    "reverb": { "wet": +0.1 },
    "meta_notes": "Degraded quality, warm but muffled, tape character, reduced dynamics"
  },

  // === REFERENCE-BASED DESCRIPTORS ===

  "like king krule": {
    "eq": { "highCut": -4000, "lowShelf": +2, "midGain": +2, "midFreq_target": 500 },
    "tape_saturation": +0.4,
    "noise": +0.15,
    "reverb": { "wet": +0.25, "decay": +2.0 },
    "velocity": -0.2,
    "swing": +0.15,
    "meta_notes": "Lo-fi, heavy tape character, sparse patterns, everything drenched in reverb, low velocity, dark and moody"
  },

  "like kanye": {
    // Defaulting to MBDTF-era maximalist sound
    "compressor": { "attack": -5, "ratio": +3 },
    "eq": { "midGain": +2, "midFreq_target": 3000, "lowShelf": +3 },
    "distortion": +0.15,
    "reverb": { "wet": +0.1 },
    "velocity": +0.1,
    "meta_notes": "Layered and full, aggressive compression, prominent mids, soul sample aesthetic. Note: varies heavily by era — 808s is cold/minimal, Yeezus is harsh/industrial, Donda is sparse/gospel"
  },

  "like timbaland": {
    "compressor": { "attack": -10, "ratio": +3 },
    "eq": { "midGain": +3, "midFreq_target": 2500, "lowShelf": +2 },
    "swing": +0.25,
    "velocity": +0.15,
    "meta_notes": "Syncopated rhythms, tight compression, prominent mid-range percussion, unusual sound selection"
  },

  "like pharrell": {
    "eq": { "highCut": +3000, "midGain": +2, "midFreq_target": 5000 },
    "compressor": { "attack": -5, "ratio": +2 },
    "swing": +0.3,
    "velocity": +0.1,
    "reverb": { "wet": -0.1 },
    "meta_notes": "Bouncy swing feel, crisp and clean highs, minimal but punchy, dry mix"
  }

};

// ============================================
// NOTES FOR TEAMMATE (Logic-LM solver)
// ============================================
// 
// 1. Each descriptor triggers MULTIPLE parameter changes simultaneously.
//    The solver must output compound modifications, not single changes.
//
// 2. Deltas are relative to current state from getProjectState().
//    e.g., "darker" with highCut delta of -2000 means:
//    current highCut (8000) + delta (-2000) = new highCut (6000)
//
// 3. Values must be clamped to valid ranges after applying deltas:
//    - volume: 0-100
//    - eq.highCut: 1000-20000
//    - eq.lowShelf: -12 to +12
//    - eq.midGain: -12 to +12
//    - eq.midFreq: 200-8000
//    - compressor.attack: 1-100
//    - compressor.ratio: 1-20
//    - compressor.threshold: -60 to 0
//    - reverb.wet: 0.0-1.0
//    - reverb.decay: 0.1-10.0
//    - velocity: 0.0-1.0
//    - swing: 0.0-1.0
//    - distortion: 0.0-1.0
//    - tape_saturation: 0.0-1.0
//    - noise: 0.0-1.0
//
// 4. Some parameters (distortion, tape_saturation, noise, bit_reduction)
//    are NOT in the current Jarvis TypeScript types yet.
//    They need to be added to the Channel interface before these mappings work.
//
// 5. "meta_notes" fields are for human reference only — not consumed by solver.
//
// 6. Reference-based descriptors ("like king krule") may need decomposition
//    into simpler descriptors in the solver: 
//    "like king krule" → [lo-fi, darker, spacious, softer]
//
// 7. Context matters: "make the drums darker" vs "make the synth darker"
//    may warrant different parameter weights. MVP ignores this;
//    future version could have per-instrument modifier weights.
