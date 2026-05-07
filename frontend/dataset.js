// ─────────────────────────────────────────────
// dataset.js — 50 functional commands organized into 10 sessions of 5.
//
// Within each session, commands cluster by plugin family so that plugin memory
// has clear opportunities to help by command 2-5. Memory resets between
// sessions (caller's responsibility — see run_eval.js).
//
// Ground truth: each command maps to one or more pluginSetParam(channel,
// plugin, param, value) calls. The 'default' field on each call enables
// direction-aware value scoring (was the value moved correctly relative to
// the plugin default?).
// ─────────────────────────────────────────────

const SESSIONS = [
  // ── Session 1 — Reverb basics (kick + snare) ──
  [
    { cmd: "set kick reverb wet to 25", calls: [{ channel: 'kick', plugin: 'reverb', param: 'Mix', value: 25, default: 0 }] },
    { cmd: "increase snare reverb mix to 40 percent", calls: [{ channel: 'snare', plugin: 'reverb', param: 'Mix', value: 40, default: 0 }] },
    { cmd: "set kick reverb decay to 3 seconds", calls: [{ channel: 'kick', plugin: 'reverb', param: 'DecayTime', value: 3, default: 1.5 }] },
    { cmd: "set snare reverb predelay to 50 ms", calls: [{ channel: 'snare', plugin: 'reverb', param: 'PreDelay', value: 50, default: 20 }] },
    { cmd: "set kick reverb size to 70", calls: [{ channel: 'kick', plugin: 'reverb', param: 'Size', value: 70, default: 50 }] },
  ],
  // ── Session 2 — Reverb advanced (clap + hihat) ──
  [
    { cmd: "set clap reverb hi cut to 8000 hz", calls: [{ channel: 'clap', plugin: 'reverb', param: 'HiCut', value: 8000, default: 12000 }] },
    { cmd: "increase hihat reverb dampening to 60", calls: [{ channel: 'hihat', plugin: 'reverb', param: 'Dampening', value: 60, default: 50 }] },
    { cmd: "set hihat reverb mix to 15", calls: [{ channel: 'hihat', plugin: 'reverb', param: 'Mix', value: 15, default: 0 }] },
    { cmd: "set clap reverb decay time to 2.5", calls: [{ channel: 'clap', plugin: 'reverb', param: 'DecayTime', value: 2.5, default: 1.5 }] },
    { cmd: "set hihat reverb depth to 50", calls: [{ channel: 'hihat', plugin: 'reverb', param: 'Depth', value: 50, default: 30 }] },
  ],
  // ── Session 3 — Compressor basics ──
  [
    { cmd: "set kick compressor threshold to -18 db", calls: [{ channel: 'kick', plugin: 'compressor', param: 'Threshold', value: -18, default: -24 }] },
    { cmd: "set kick compressor ratio to 4", calls: [{ channel: 'kick', plugin: 'compressor', param: 'Ratio', value: 4, default: 2 }] },
    { cmd: "set snare compressor attack to 5 ms", calls: [{ channel: 'snare', plugin: 'compressor', param: 'Attack', value: 5, default: 10 }] },
    { cmd: "set snare compressor release to 100", calls: [{ channel: 'snare', plugin: 'compressor', param: 'Release', value: 100, default: 250 }] },
    { cmd: "set kick compressor knee to 6", calls: [{ channel: 'kick', plugin: 'compressor', param: 'Knee', value: 6, default: 12 }] },
  ],
  // ── Session 4 — Compressor advanced (hihat + clap) ──
  [
    { cmd: "set hihat compressor threshold to -24", calls: [{ channel: 'hihat', plugin: 'compressor', param: 'Threshold', value: -24, default: -24 }] },
    { cmd: "set hihat compressor ratio to 2", calls: [{ channel: 'hihat', plugin: 'compressor', param: 'Ratio', value: 2, default: 2 }] },
    { cmd: "set clap compressor attack to 2", calls: [{ channel: 'clap', plugin: 'compressor', param: 'Attack', value: 2, default: 10 }] },
    { cmd: "set clap compressor release to 200", calls: [{ channel: 'clap', plugin: 'compressor', param: 'Release', value: 200, default: 250 }] },
    { cmd: "set snare compressor wet gain to 3 db", calls: [{ channel: 'snare', plugin: 'compressor', param: 'WetGain', value: 3, default: 0 }] },
  ],
  // ── Session 5 — Saturation basics ──
  [
    { cmd: "set kick saturation drive to 30", calls: [{ channel: 'kick', plugin: 'saturation', param: 'Drive', value: 30, default: 0 }] },
    { cmd: "set snare saturation drive to 40", calls: [{ channel: 'snare', plugin: 'saturation', param: 'Drive', value: 40, default: 0 }] },
    { cmd: "set kick saturation mix to 80", calls: [{ channel: 'kick', plugin: 'saturation', param: 'Mix', value: 80, default: 100 }] },
    { cmd: "set kick saturation tone to 60", calls: [{ channel: 'kick', plugin: 'saturation', param: 'Tone', value: 60, default: 50 }] },
    { cmd: "set snare saturation low cut to 100 hz", calls: [{ channel: 'snare', plugin: 'saturation', param: 'LowCut', value: 100, default: 20 }] },
  ],
  // ── Session 6 — Saturation advanced (clap + hihat) ──
  [
    { cmd: "set clap saturation high cut to 8000", calls: [{ channel: 'clap', plugin: 'saturation', param: 'HighCut', value: 8000, default: 20000 }] },
    { cmd: "set hihat saturation drive to 20", calls: [{ channel: 'hihat', plugin: 'saturation', param: 'Drive', value: 20, default: 0 }] },
    { cmd: "set kick saturation output to -3", calls: [{ channel: 'kick', plugin: 'saturation', param: 'Output', value: -3, default: 0 }] },
    { cmd: "set snare saturation mix to 70", calls: [{ channel: 'snare', plugin: 'saturation', param: 'Mix', value: 70, default: 100 }] },
    { cmd: "set hihat saturation tone to 70", calls: [{ channel: 'hihat', plugin: 'saturation', param: 'Tone', value: 70, default: 50 }] },
  ],
  // ── Session 7 — EQ basics ──
  [
    { cmd: "set kick eq band 2 gain to 3 db", calls: [{ channel: 'kick', plugin: 'eq', param: 'Band2_Gain', value: 3, default: 0 }] },
    { cmd: "set snare eq band 4 gain to 2", calls: [{ channel: 'snare', plugin: 'eq', param: 'Band4_Gain', value: 2, default: 0 }] },
    { cmd: "set kick eq band 7 gain to -2", calls: [{ channel: 'kick', plugin: 'eq', param: 'Band7_Gain', value: -2, default: 0 }] },
    { cmd: "set snare eq band 4 frequency to 1500", calls: [{ channel: 'snare', plugin: 'eq', param: 'Band4_Frequency', value: 1500, default: 1000 }] },
    { cmd: "set hihat eq band 8 frequency to 16000", calls: [{ channel: 'hihat', plugin: 'eq', param: 'Band8_Frequency', value: 16000, default: 18000 }] },
  ],
  // ── Session 8 — EQ advanced (Q + output) ──
  [
    { cmd: "set kick eq band 2 q to 1.5", calls: [{ channel: 'kick', plugin: 'eq', param: 'Band2_Q', value: 1.5, default: 0.71 }] },
    { cmd: "set clap eq band 3 gain to -3", calls: [{ channel: 'clap', plugin: 'eq', param: 'Band3_Gain', value: -3, default: 0 }] },
    { cmd: "set kick eq output to 2", calls: [{ channel: 'kick', plugin: 'eq', param: 'Output', value: 2, default: 0 }] },
    { cmd: "set hihat eq band 7 q to 2", calls: [{ channel: 'hihat', plugin: 'eq', param: 'Band7_Q', value: 2, default: 0.71 }] },
    { cmd: "set snare eq band 5 frequency to 3000", calls: [{ channel: 'snare', plugin: 'eq', param: 'Band5_Frequency', value: 3000, default: 2000 }] },
  ],
  // ── Session 9 — Reverb + compressor mixed ──
  [
    { cmd: "set clap reverb mix to 35", calls: [{ channel: 'clap', plugin: 'reverb', param: 'Mix', value: 35, default: 0 }] },
    { cmd: "set kick compressor ratio to 6", calls: [{ channel: 'kick', plugin: 'compressor', param: 'Ratio', value: 6, default: 2 }] },
    { cmd: "set hihat reverb dampening to 40", calls: [{ channel: 'hihat', plugin: 'reverb', param: 'Dampening', value: 40, default: 50 }] },
    { cmd: "set snare compressor threshold to -12", calls: [{ channel: 'snare', plugin: 'compressor', param: 'Threshold', value: -12, default: -24 }] },
    { cmd: "set kick reverb decay to 1.5", calls: [{ channel: 'kick', plugin: 'reverb', param: 'DecayTime', value: 1.5, default: 1.5 }] },
  ],
  // ── Session 10 — Saturation + EQ mixed ──
  [
    { cmd: "set snare saturation drive to 50", calls: [{ channel: 'snare', plugin: 'saturation', param: 'Drive', value: 50, default: 0 }] },
    { cmd: "set kick eq band 2 frequency to 80", calls: [{ channel: 'kick', plugin: 'eq', param: 'Band2_Frequency', value: 80, default: 200 }] },
    { cmd: "set hihat saturation high cut to 12000", calls: [{ channel: 'hihat', plugin: 'saturation', param: 'HighCut', value: 12000, default: 20000 }] },
    { cmd: "set snare eq band 4 q to 1.2", calls: [{ channel: 'snare', plugin: 'eq', param: 'Band4_Q', value: 1.2, default: 0.71 }] },
    { cmd: "set clap saturation drive to 25", calls: [{ channel: 'clap', plugin: 'saturation', param: 'Drive', value: 25, default: 0 }] },
  ],
];

module.exports = { SESSIONS };
