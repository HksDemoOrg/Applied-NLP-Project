// ─────────────────────────────────────────────
// dataset.js — 100 functional commands organized into 20 sessions of 5.
// Sessions 1–10: original set covering basics of all four plugins.
// Sessions 11–20: extended set covering advanced params (Size, HiCut, Depth,
//   Range, Hold, Lookahead, WetGain, LowCut, Output, Q values, odd EQ bands).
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
    {
      cmd: "set kick reverb wet to 25",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "Mix",
          value: 25,
          default: 0,
        },
      ],
    },
    {
      cmd: "increase snare reverb mix to 40 percent",
      calls: [
        {
          channel: "snare",
          plugin: "reverb",
          param: "Mix",
          value: 40,
          default: 0,
        },
      ],
    },
    {
      cmd: "set reverb mix to 20 on kick, snare, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "reverb", param: "Mix", value: 20, default: 0 },
        { channel: "snare", plugin: "reverb", param: "Mix", value: 20, default: 0 },
        { channel: "clap",  plugin: "reverb", param: "Mix", value: 20, default: 0 },
        { channel: "hihat", plugin: "reverb", param: "Mix", value: 20, default: 0 },
      ],
    },
    {
      cmd: "set snare reverb predelay to 50 ms",
      calls: [
        {
          channel: "snare",
          plugin: "reverb",
          param: "PreDelay",
          value: 50,
          default: 20,
        },
      ],
    },
    {
      cmd: "set kick reverb size to 70 and hiCut to 8000",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "Size",
          value: 70,
          default: 50,
        },
        {
          channel: "kick",
          plugin: "reverb",
          param: "HiCut",
          value: 8000,
          default: 12000,
        },
      ],
    },
  ],
  // ── Session 2 — Reverb advanced (clap + hihat) ──
  [
    {
      cmd: "set clap reverb hi cut to 8000 hz",
      calls: [
        {
          channel: "clap",
          plugin: "reverb",
          param: "HiCut",
          value: 8000,
          default: 12000,
        },
      ],
    },
    {
      cmd: "increase hihat reverb dampening to 60",
      calls: [
        {
          channel: "hihat",
          plugin: "reverb",
          param: "Dampening",
          value: 60,
          default: 50,
        },
      ],
    },
    {
      cmd: "set reverb hiCut to 8000 on kick, snare, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "reverb", param: "HiCut", value: 8000, default: 12000 },
        { channel: "snare", plugin: "reverb", param: "HiCut", value: 8000, default: 12000 },
        { channel: "clap",  plugin: "reverb", param: "HiCut", value: 8000, default: 12000 },
        { channel: "hihat", plugin: "reverb", param: "HiCut", value: 8000, default: 12000 },
      ],
    },
    {
      cmd: "set clap reverb decay time to 2.5",
      calls: [
        {
          channel: "clap",
          plugin: "reverb",
          param: "DecayTime",
          value: 2.5,
          default: 1.5,
        },
      ],
    },
    {
      cmd: "set hihat reverb depth to 50 and dampening to 60",
      calls: [
        {
          channel: "hihat",
          plugin: "reverb",
          param: "Depth",
          value: 50,
          default: 30,
        },
        {
          channel: "hihat",
          plugin: "reverb",
          param: "Dampening",
          value: 60,
          default: 50,
        },
      ],
    },
  ],
  // ── Session 3 — Compressor basics ──
  [
    {
      cmd: "set kick compressor threshold to -18 db",
      calls: [
        {
          channel: "kick",
          plugin: "compressor",
          param: "Threshold",
          value: -18,
          default: -24,
        },
      ],
    },
    {
      cmd: "set kick compressor ratio to 4",
      calls: [
        {
          channel: "kick",
          plugin: "compressor",
          param: "Ratio",
          value: 4,
          default: 2,
        },
      ],
    },
    {
      cmd: "set compressor ratio to 4 on kick, snare, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "compressor", param: "Ratio", value: 4, default: 2 },
        { channel: "snare", plugin: "compressor", param: "Ratio", value: 4, default: 2 },
        { channel: "clap",  plugin: "compressor", param: "Ratio", value: 4, default: 2 },
        { channel: "hihat", plugin: "compressor", param: "Ratio", value: 4, default: 2 },
      ],
    },
    {
      cmd: "set snare compressor release to 100",
      calls: [
        {
          channel: "snare",
          plugin: "compressor",
          param: "Release",
          value: 100,
          default: 250,
        },
      ],
    },
    {
      cmd: "set kick compressor threshold to -18 and knee to 6",
      calls: [
        {
          channel: "kick",
          plugin: "compressor",
          param: "Threshold",
          value: -18,
          default: -24,
        },
        {
          channel: "kick",
          plugin: "compressor",
          param: "Knee",
          value: 6,
          default: 12,
        },
      ],
    },
  ],
  // ── Session 4 — Compressor advanced (hihat + clap) ──
  [
    {
      cmd: "set hihat compressor threshold to -20",
      calls: [
        {
          channel: "hihat",
          plugin: "compressor",
          param: "Threshold",
          value: -20,
          default: -24,
        },
      ],
    },
    {
      cmd: "set hihat compressor ratio to 3",
      calls: [
        {
          channel: "hihat",
          plugin: "compressor",
          param: "Ratio",
          value: 3,
          default: 2,
        },
      ],
    },
    {
      cmd: "set all channels compressor threshold to -20",
      calls: [
        { channel: "kick",  plugin: "compressor", param: "Threshold", value: -20, default: -24 },
        { channel: "snare", plugin: "compressor", param: "Threshold", value: -20, default: -24 },
        { channel: "clap",  plugin: "compressor", param: "Threshold", value: -20, default: -24 },
        { channel: "hihat", plugin: "compressor", param: "Threshold", value: -20, default: -24 },
      ],
    },
    {
      cmd: "set clap compressor release to 200",
      calls: [
        {
          channel: "clap",
          plugin: "compressor",
          param: "Release",
          value: 200,
          default: 250,
        },
      ],
    },
    {
      cmd: "set snare compressor wet gain to 3 and release to 180",
      calls: [
        {
          channel: "snare",
          plugin: "compressor",
          param: "WetGain",
          value: 3,
          default: 0,
        },
        {
          channel: "snare",
          plugin: "compressor",
          param: "Release",
          value: 180,
          default: 250,
        },
      ],
    },
  ],
  // ── Session 5 — Saturation basics ──
  [
    {
      cmd: "set kick saturation drive to 30",
      calls: [
        {
          channel: "kick",
          plugin: "saturation",
          param: "Drive",
          value: 30,
          default: 0,
        },
      ],
    },
    {
      cmd: "set snare saturation drive to 40",
      calls: [
        {
          channel: "snare",
          plugin: "saturation",
          param: "Drive",
          value: 40,
          default: 0,
        },
      ],
    },
    {
      cmd: "set saturation drive to 30 on kick, snare, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "saturation", param: "Drive", value: 30, default: 0 },
        { channel: "snare", plugin: "saturation", param: "Drive", value: 30, default: 0 },
        { channel: "clap",  plugin: "saturation", param: "Drive", value: 30, default: 0 },
        { channel: "hihat", plugin: "saturation", param: "Drive", value: 30, default: 0 },
      ],
    },
    {
      cmd: "set kick saturation tone to 60",
      calls: [
        {
          channel: "kick",
          plugin: "saturation",
          param: "Tone",
          value: 60,
          default: 50,
        },
      ],
    },
    {
      cmd: "set snare saturation low cut to 100 and high cut to 16000",
      calls: [
        {
          channel: "snare",
          plugin: "saturation",
          param: "LowCut",
          value: 100,
          default: 20,
        },
        {
          channel: "snare",
          plugin: "saturation",
          param: "HighCut",
          value: 16000,
          default: 20000,
        },
      ],
    },
  ],
  // ── Session 6 — Saturation advanced (clap + hihat) ──
  [
    {
      cmd: "set clap saturation high cut to 8000",
      calls: [
        {
          channel: "clap",
          plugin: "saturation",
          param: "HighCut",
          value: 8000,
          default: 20000,
        },
      ],
    },
    {
      cmd: "set hihat saturation drive to 20",
      calls: [
        {
          channel: "hihat",
          plugin: "saturation",
          param: "Drive",
          value: 20,
          default: 0,
        },
      ],
    },
    {
      cmd: "reduce saturation mix to 80 on all channels",
      calls: [
        { channel: "kick",  plugin: "saturation", param: "Mix", value: 80, default: 100 },
        { channel: "snare", plugin: "saturation", param: "Mix", value: 80, default: 100 },
        { channel: "clap",  plugin: "saturation", param: "Mix", value: 80, default: 100 },
        { channel: "hihat", plugin: "saturation", param: "Mix", value: 80, default: 100 },
      ],
    },
    {
      cmd: "set snare saturation mix to 70",
      calls: [
        {
          channel: "snare",
          plugin: "saturation",
          param: "Mix",
          value: 70,
          default: 100,
        },
      ],
    },
    {
      cmd: "set hihat saturation tone to 70 and output to -3",
      calls: [
        {
          channel: "hihat",
          plugin: "saturation",
          param: "Tone",
          value: 70,
          default: 50,
        },
        {
          channel: "hihat",
          plugin: "saturation",
          param: "Output",
          value: -3,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 7 — EQ basics ──
  [
    {
      cmd: "set kick eq band 2 gain to 3 db",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band2_Gain",
          value: 3,
          default: 0,
        },
      ],
    },
    {
      cmd: "set snare eq band 4 gain to 2",
      calls: [
        {
          channel: "snare",
          plugin: "eq",
          param: "Band4_Gain",
          value: 2,
          default: 0,
        },
      ],
    },
    {
      cmd: "set eq band 2 gain to 3 on kick, snare, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "eq", param: "Band2_Gain", value: 3, default: 0 },
        { channel: "snare", plugin: "eq", param: "Band2_Gain", value: 3, default: 0 },
        { channel: "clap",  plugin: "eq", param: "Band2_Gain", value: 3, default: 0 },
        { channel: "hihat", plugin: "eq", param: "Band2_Gain", value: 3, default: 0 },
      ],
    },
    {
      cmd: "set snare eq band 4 frequency to 1500",
      calls: [
        {
          channel: "snare",
          plugin: "eq",
          param: "Band4_Frequency",
          value: 1500,
          default: 1000,
        },
      ],
    },
    {
      cmd: "set hihat eq band 8 frequency to 16000 and band 7 gain to -3",
      calls: [
        {
          channel: "hihat",
          plugin: "eq",
          param: "Band8_Frequency",
          value: 16000,
          default: 18000,
        },
        {
          channel: "hihat",
          plugin: "eq",
          param: "Band7_Gain",
          value: -3,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 8 — EQ advanced (Q + output) ──
  [
    {
      cmd: "set kick eq band 2 q to 1.5",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band2_Q",
          value: 1.5,
          default: 0.71,
        },
      ],
    },
    {
      cmd: "set clap eq band 3 gain to -3",
      calls: [
        {
          channel: "clap",
          plugin: "eq",
          param: "Band3_Gain",
          value: -3,
          default: 0,
        },
      ],
    },
    {
      cmd: "cut eq band 7 gain by 3 on all channels",
      calls: [
        { channel: "kick",  plugin: "eq", param: "Band7_Gain", value: -3, default: 0 },
        { channel: "snare", plugin: "eq", param: "Band7_Gain", value: -3, default: 0 },
        { channel: "clap",  plugin: "eq", param: "Band7_Gain", value: -3, default: 0 },
        { channel: "hihat", plugin: "eq", param: "Band7_Gain", value: -3, default: 0 },
      ],
    },
    {
      cmd: "set hihat eq band 7 q to 2",
      calls: [
        {
          channel: "hihat",
          plugin: "eq",
          param: "Band7_Q",
          value: 2,
          default: 0.71,
        },
      ],
    },
    {
      cmd: "set snare eq band 5 frequency to 3000 and band 5 gain to 2",
      calls: [
        {
          channel: "snare",
          plugin: "eq",
          param: "Band5_Frequency",
          value: 3000,
          default: 2000,
        },
        {
          channel: "snare",
          plugin: "eq",
          param: "Band5_Gain",
          value: 2,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 9 — Reverb + compressor mixed ──
  [
    {
      cmd: "set clap reverb mix to 35",
      calls: [
        {
          channel: "clap",
          plugin: "reverb",
          param: "Mix",
          value: 35,
          default: 0,
        },
      ],
    },
    {
      cmd: "set kick compressor ratio to 6",
      calls: [
        {
          channel: "kick",
          plugin: "compressor",
          param: "Ratio",
          value: 6,
          default: 2,
        },
      ],
    },
    {
      cmd: "set reverb dampening to 60 on kick, snare, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "reverb", param: "Dampening", value: 60, default: 50 },
        { channel: "snare", plugin: "reverb", param: "Dampening", value: 60, default: 50 },
        { channel: "clap",  plugin: "reverb", param: "Dampening", value: 60, default: 50 },
        { channel: "hihat", plugin: "reverb", param: "Dampening", value: 60, default: 50 },
      ],
    },
    {
      cmd: "set snare compressor threshold to -12",
      calls: [
        {
          channel: "snare",
          plugin: "compressor",
          param: "Threshold",
          value: -12,
          default: -24,
        },
      ],
    },
    {
      cmd: "set kick reverb decay to 2 and compressor attack to 5",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "DecayTime",
          value: 2,
          default: 1.5,
        },
        {
          channel: "kick",
          plugin: "compressor",
          param: "Attack",
          value: 5,
          default: 10,
        },
      ],
    },
  ],
  // ── Session 10 — Saturation + EQ mixed ──
  [
    {
      cmd: "set snare saturation drive to 50",
      calls: [
        {
          channel: "snare",
          plugin: "saturation",
          param: "Drive",
          value: 50,
          default: 0,
        },
      ],
    },
    {
      cmd: "set kick eq band 2 frequency to 80",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band2_Frequency",
          value: 80,
          default: 200,
        },
      ],
    },
    {
      cmd: "set saturation tone to 60 on all channels",
      calls: [
        { channel: "kick",  plugin: "saturation", param: "Tone", value: 60, default: 50 },
        { channel: "snare", plugin: "saturation", param: "Tone", value: 60, default: 50 },
        { channel: "clap",  plugin: "saturation", param: "Tone", value: 60, default: 50 },
        { channel: "hihat", plugin: "saturation", param: "Tone", value: 60, default: 50 },
      ],
    },
    {
      cmd: "set snare eq band 4 q to 1.2",
      calls: [
        {
          channel: "snare",
          plugin: "eq",
          param: "Band4_Q",
          value: 1.2,
          default: 0.71,
        },
      ],
    },
    {
      cmd: "set clap saturation drive to 25 and eq band 2 gain to 3",
      calls: [
        {
          channel: "clap",
          plugin: "saturation",
          param: "Drive",
          value: 25,
          default: 0,
        },
        {
          channel: "clap",
          plugin: "eq",
          param: "Band2_Gain",
          value: 3,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 11 — Reverb: Size + HiCut (kick + snare) ──
  [
    {
      cmd: "set kick reverb size to 80",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "Size",
          value: 80,
          default: 50,
        },
      ],
    },
    {
      cmd: "set reverb size to 40 on kick, snare, and clap",
      calls: [
        { channel: "kick",  plugin: "reverb", param: "Size", value: 40, default: 50 },
        { channel: "snare", plugin: "reverb", param: "Size", value: 40, default: 50 },
        { channel: "clap",  plugin: "reverb", param: "Size", value: 40, default: 50 },
      ],
    },
    {
      cmd: "set kick reverb mix to 20, size to 75, and dampening to 40",
      calls: [
        { channel: "kick", plugin: "reverb", param: "Mix",       value: 20, default: 0  },
        { channel: "kick", plugin: "reverb", param: "Size",      value: 75, default: 50 },
        { channel: "kick", plugin: "reverb", param: "Dampening", value: 40, default: 50 },
      ],
    },
    {
      cmd: "set snare reverb hiCut to 4000 hz",
      calls: [
        {
          channel: "snare",
          plugin: "reverb",
          param: "HiCut",
          value: 4000,
          default: 12000,
        },
      ],
    },
    {
      cmd: "set kick reverb depth to 70 and predelay to 35",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "Depth",
          value: 70,
          default: 30,
        },
        {
          channel: "kick",
          plugin: "reverb",
          param: "PreDelay",
          value: 35,
          default: 20,
        },
      ],
    },
  ],
  // ── Session 12 — Reverb: PreDelay + Dampening (clap + hihat) ──
  [
    {
      cmd: "set clap reverb predelay to 100 ms",
      calls: [
        {
          channel: "clap",
          plugin: "reverb",
          param: "PreDelay",
          value: 100,
          default: 20,
        },
      ],
    },
    {
      cmd: "set reverb predelay to 50 on kick, clap, and hihat",
      calls: [
        { channel: "kick",  plugin: "reverb", param: "PreDelay", value: 50, default: 20 },
        { channel: "clap",  plugin: "reverb", param: "PreDelay", value: 50, default: 20 },
        { channel: "hihat", plugin: "reverb", param: "PreDelay", value: 50, default: 20 },
      ],
    },
    {
      cmd: "set clap reverb mix to 30, predelay to 80, and dampening to 65",
      calls: [
        { channel: "clap", plugin: "reverb", param: "Mix",       value: 30, default: 0  },
        { channel: "clap", plugin: "reverb", param: "PreDelay",  value: 80, default: 20 },
        { channel: "clap", plugin: "reverb", param: "Dampening", value: 65, default: 50 },
      ],
    },
    {
      cmd: "set hihat reverb dampening to 30",
      calls: [
        {
          channel: "hihat",
          plugin: "reverb",
          param: "Dampening",
          value: 30,
          default: 50,
        },
      ],
    },
    {
      cmd: "set clap reverb depth to 50 and size to 60",
      calls: [
        {
          channel: "clap",
          plugin: "reverb",
          param: "Depth",
          value: 50,
          default: 30,
        },
        {
          channel: "clap",
          plugin: "reverb",
          param: "Size",
          value: 60,
          default: 50,
        },
      ],
    },
  ],
  // ── Session 13 — Compressor: Range + Hold (kick + snare) ──
  [
    {
      cmd: "set kick compressor range to -30 db",
      calls: [
        {
          channel: "kick",
          plugin: "compressor",
          param: "Range",
          value: -30,
          default: -60,
        },
      ],
    },
    {
      cmd: "set compressor range to -40 on kick, snare, and clap",
      calls: [
        { channel: "kick",  plugin: "compressor", param: "Range", value: -40, default: -60 },
        { channel: "snare", plugin: "compressor", param: "Range", value: -40, default: -60 },
        { channel: "clap",  plugin: "compressor", param: "Range", value: -40, default: -60 },
      ],
    },
    {
      cmd: "set kick compressor threshold to -18, ratio to 6, and hold to 80",
      calls: [
        { channel: "kick", plugin: "compressor", param: "Threshold", value: -18, default: -24 },
        { channel: "kick", plugin: "compressor", param: "Ratio",     value: 6,   default: 2   },
        { channel: "kick", plugin: "compressor", param: "Hold",      value: 80,  default: 0   },
      ],
    },
    {
      cmd: "set snare compressor attack to 3, hold to 60, and lookahead to 8",
      calls: [
        { channel: "snare", plugin: "compressor", param: "Attack",    value: 3,  default: 10 },
        { channel: "snare", plugin: "compressor", param: "Hold",      value: 60, default: 0  },
        { channel: "snare", plugin: "compressor", param: "Lookahead", value: 8,  default: 0  },
      ],
    },
    {
      cmd: "set kick compressor lookahead to 5 ms",
      calls: [
        {
          channel: "kick",
          plugin: "compressor",
          param: "Lookahead",
          value: 5,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 14 — Compressor: WetGain + Lookahead (clap + hihat) ──
  [
    {
      cmd: "set clap compressor wet gain to 3 db",
      calls: [
        {
          channel: "clap",
          plugin: "compressor",
          param: "WetGain",
          value: 3,
          default: 0,
        },
      ],
    },
    {
      cmd: "set compressor wet gain to 2 on kick, snare, and hihat",
      calls: [
        { channel: "kick",  plugin: "compressor", param: "WetGain", value: 2, default: 0 },
        { channel: "snare", plugin: "compressor", param: "WetGain", value: 2, default: 0 },
        { channel: "hihat", plugin: "compressor", param: "WetGain", value: 2, default: 0 },
      ],
    },
    {
      cmd: "set clap compressor lookahead to 5, hold to 100, and knee to 8",
      calls: [
        { channel: "clap", plugin: "compressor", param: "Lookahead", value: 5,   default: 0  },
        { channel: "clap", plugin: "compressor", param: "Hold",      value: 100, default: 0  },
        { channel: "clap", plugin: "compressor", param: "Knee",      value: 8,   default: 12 },
      ],
    },
    {
      cmd: "set hihat compressor threshold to -18, attack to 3, and release to 200",
      calls: [
        { channel: "hihat", plugin: "compressor", param: "Threshold", value: -18, default: -24  },
        { channel: "hihat", plugin: "compressor", param: "Attack",    value: 3,   default: 10   },
        { channel: "hihat", plugin: "compressor", param: "Release",   value: 200, default: 250  },
      ],
    },
    {
      cmd: "set clap compressor range to -40 db",
      calls: [
        {
          channel: "clap",
          plugin: "compressor",
          param: "Range",
          value: -40,
          default: -60,
        },
      ],
    },
  ],
  // ── Session 15 — Saturation: LowCut + HighCut (kick + snare) ──
  [
    {
      cmd: "set kick saturation low cut to 50 hz",
      calls: [
        {
          channel: "kick",
          plugin: "saturation",
          param: "LowCut",
          value: 50,
          default: 20,
        },
      ],
    },
    {
      cmd: "set snare saturation low cut to 100 hz",
      calls: [
        {
          channel: "snare",
          plugin: "saturation",
          param: "LowCut",
          value: 100,
          default: 20,
        },
      ],
    },
    {
      cmd: "set kick saturation drive to 25, low cut to 60, and high cut to 16000",
      calls: [
        { channel: "kick", plugin: "saturation", param: "Drive",   value: 25,    default: 0     },
        { channel: "kick", plugin: "saturation", param: "LowCut",  value: 60,    default: 20    },
        { channel: "kick", plugin: "saturation", param: "HighCut", value: 16000, default: 20000 },
      ],
    },
    {
      cmd: "set saturation low cut to 80 on kick, snare, and clap",
      calls: [
        { channel: "kick",  plugin: "saturation", param: "LowCut", value: 80, default: 20 },
        { channel: "snare", plugin: "saturation", param: "LowCut", value: 80, default: 20 },
        { channel: "clap",  plugin: "saturation", param: "LowCut", value: 80, default: 20 },
      ],
    },
    {
      cmd: "set kick saturation output to -6 db",
      calls: [
        {
          channel: "kick",
          plugin: "saturation",
          param: "Output",
          value: -6,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 16 — Saturation: Output + Mix (clap + hihat) ──
  [
    {
      cmd: "set clap saturation output to -3 db",
      calls: [
        {
          channel: "clap",
          plugin: "saturation",
          param: "Output",
          value: -3,
          default: 0,
        },
      ],
    },
    {
      cmd: "set hihat saturation output to -9 db",
      calls: [
        {
          channel: "hihat",
          plugin: "saturation",
          param: "Output",
          value: -9,
          default: 0,
        },
      ],
    },
    {
      cmd: "set clap saturation output to -6, tone to 65, and mix to 75",
      calls: [
        { channel: "clap", plugin: "saturation", param: "Output", value: -6,  default: 0   },
        { channel: "clap", plugin: "saturation", param: "Tone",   value: 65,  default: 50  },
        { channel: "clap", plugin: "saturation", param: "Mix",    value: 75,  default: 100 },
      ],
    },
    {
      cmd: "set hihat saturation drive to 30, high cut to 14000, and output to -3",
      calls: [
        { channel: "hihat", plugin: "saturation", param: "Drive",   value: 30,    default: 0     },
        { channel: "hihat", plugin: "saturation", param: "HighCut", value: 14000, default: 20000 },
        { channel: "hihat", plugin: "saturation", param: "Output",  value: -3,    default: 0     },
      ],
    },
    {
      cmd: "set clap saturation mix to 60",
      calls: [
        {
          channel: "clap",
          plugin: "saturation",
          param: "Mix",
          value: 60,
          default: 100,
        },
      ],
    },
  ],
  // ── Session 17 — EQ: odd-band gains + multi-band (kick + snare) ──
  [
    {
      cmd: "set kick eq band 1 gain to -4 db",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band1_Gain",
          value: -4,
          default: 0,
        },
      ],
    },
    {
      cmd: "set eq band 3 gain to 2 on kick, snare, and clap",
      calls: [
        { channel: "kick",  plugin: "eq", param: "Band3_Gain", value: 2, default: 0 },
        { channel: "snare", plugin: "eq", param: "Band3_Gain", value: 2, default: 0 },
        { channel: "clap",  plugin: "eq", param: "Band3_Gain", value: 2, default: 0 },
      ],
    },
    {
      cmd: "set kick eq band 1 gain to 4, band 3 gain to -2, and band 5 gain to 2",
      calls: [
        { channel: "kick", plugin: "eq", param: "Band1_Gain", value: 4,  default: 0 },
        { channel: "kick", plugin: "eq", param: "Band3_Gain", value: -2, default: 0 },
        { channel: "kick", plugin: "eq", param: "Band5_Gain", value: 2,  default: 0 },
      ],
    },
    {
      cmd: "boost kick eq band 1 by 3 and cut band 7 by 2",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band1_Gain",
          value: 3,
          default: 0,
        },
        {
          channel: "kick",
          plugin: "eq",
          param: "Band7_Gain",
          value: -2,
          default: 0,
        },
      ],
    },
    {
      cmd: "set snare eq band 2 gain to 4 and band 5 gain to -3",
      calls: [
        {
          channel: "snare",
          plugin: "eq",
          param: "Band2_Gain",
          value: 4,
          default: 0,
        },
        {
          channel: "snare",
          plugin: "eq",
          param: "Band5_Gain",
          value: -3,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 18 — EQ: Q values + odd-band frequency (all channels) ──
  [
    {
      cmd: "set kick eq band 3 q to 2",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band3_Q",
          value: 2,
          default: 0.71,
        },
      ],
    },
    {
      cmd: "set eq band 6 q to 2 on kick, snare, and hihat",
      calls: [
        { channel: "kick",  plugin: "eq", param: "Band6_Q", value: 2, default: 0.71 },
        { channel: "snare", plugin: "eq", param: "Band6_Q", value: 2, default: 0.71 },
        { channel: "hihat", plugin: "eq", param: "Band6_Q", value: 2, default: 0.71 },
      ],
    },
    {
      cmd: "set clap eq band 4 frequency to 1200, gain to 3, and q to 2",
      calls: [
        { channel: "clap", plugin: "eq", param: "Band4_Frequency", value: 1200, default: 1000 },
        { channel: "clap", plugin: "eq", param: "Band4_Gain",      value: 3,    default: 0    },
        { channel: "clap", plugin: "eq", param: "Band4_Q",         value: 2,    default: 0.71 },
      ],
    },
    {
      cmd: "set kick eq band 4 gain to 2 and band 4 q to 1.5",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band4_Gain",
          value: 2,
          default: 0,
        },
        {
          channel: "kick",
          plugin: "eq",
          param: "Band4_Q",
          value: 1.5,
          default: 0.71,
        },
      ],
    },
    {
      cmd: "set snare eq band 3 frequency to 450 and band 3 gain to 2",
      calls: [
        {
          channel: "snare",
          plugin: "eq",
          param: "Band3_Frequency",
          value: 450,
          default: 500,
        },
        {
          channel: "snare",
          plugin: "eq",
          param: "Band3_Gain",
          value: 2,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 19 — Cross-plugin: Reverb + Compressor (mixed channels) ──
  [
    {
      cmd: "set hihat reverb mix to 30",
      calls: [
        {
          channel: "hihat",
          plugin: "reverb",
          param: "Mix",
          value: 30,
          default: 0,
        },
      ],
    },
    {
      cmd: "set compressor wet gain to 3 on kick, snare, and clap",
      calls: [
        { channel: "kick",  plugin: "compressor", param: "WetGain", value: 3, default: 0 },
        { channel: "snare", plugin: "compressor", param: "WetGain", value: 3, default: 0 },
        { channel: "clap",  plugin: "compressor", param: "WetGain", value: 3, default: 0 },
      ],
    },
    {
      cmd: "set hihat reverb mix to 25, decay to 2 seconds, and hiCut to 9000",
      calls: [
        { channel: "hihat", plugin: "reverb", param: "Mix",       value: 25,   default: 0     },
        { channel: "hihat", plugin: "reverb", param: "DecayTime", value: 2,    default: 1.5   },
        { channel: "hihat", plugin: "reverb", param: "HiCut",     value: 9000, default: 12000 },
      ],
    },
    {
      cmd: "set kick reverb mix to 25 and compressor threshold to -18",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "Mix",
          value: 25,
          default: 0,
        },
        {
          channel: "kick",
          plugin: "compressor",
          param: "Threshold",
          value: -18,
          default: -24,
        },
      ],
    },
    {
      cmd: "set kick and snare reverb wet to 20",
      calls: [
        {
          channel: "kick",
          plugin: "reverb",
          param: "Mix",
          value: 20,
          default: 0,
        },
        {
          channel: "snare",
          plugin: "reverb",
          param: "Mix",
          value: 20,
          default: 0,
        },
      ],
    },
  ],
  // ── Session 20 — Cross-plugin: Saturation + EQ (mixed channels) ──
  [
    {
      cmd: "set hihat saturation drive to 45",
      calls: [
        {
          channel: "hihat",
          plugin: "saturation",
          param: "Drive",
          value: 45,
          default: 0,
        },
      ],
    },
    {
      cmd: "set kick eq band 1 frequency to 40 hz",
      calls: [
        {
          channel: "kick",
          plugin: "eq",
          param: "Band1_Frequency",
          value: 40,
          default: 30,
        },
      ],
    },
    {
      cmd: "set clap saturation mix to 90",
      calls: [
        {
          channel: "clap",
          plugin: "saturation",
          param: "Mix",
          value: 90,
          default: 100,
        },
      ],
    },
    {
      cmd: "set snare compressor threshold to -20 and ratio to 6 and attack to 5",
      calls: [
        {
          channel: "snare",
          plugin: "compressor",
          param: "Threshold",
          value: -20,
          default: -24,
        },
        {
          channel: "snare",
          plugin: "compressor",
          param: "Ratio",
          value: 6,
          default: 2,
        },
        {
          channel: "snare",
          plugin: "compressor",
          param: "Attack",
          value: 5,
          default: 10,
        },
      ],
    },
    {
      cmd: "set kick saturation drive to 40 and reverb mix to 30",
      calls: [
        {
          channel: "kick",
          plugin: "saturation",
          param: "Drive",
          value: 40,
          default: 0,
        },
        {
          channel: "kick",
          plugin: "reverb",
          param: "Mix",
          value: 30,
          default: 0,
        },
      ],
    },
  ],
];

module.exports = { SESSIONS };
