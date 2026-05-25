// subjective_dataset.js — 100 natural-language subjective commands.
// Sessions 1-8 (40 commands): known Jarvis descriptors → Tier 1 Prolog path.
//   Ground truth from jarvis-rules.pl via PROLOG_TO_PLUGIN (backend/api/server.py).
//   13 commands marked socialfx:true are cross-validated by SocialFX crowd medians.
// Sessions 9-20 (60 commands): novel SocialFX descriptors absent from DESCRIPTOR_PATTERNS.
//   Expected path: Tier 2 (LLM Prolog) or Tier 3 (Gemini fallback), annotated tier_target:2.
//   Ground truth from SocialFX medians: all 6 words (echo, distant, hollow, muffled, smooth,
//   heavy) show comb_delay_1 > 0.03 and comb_gain_1 > 15 baseline → reverb increase.
//
// Run: node -e "const {SUBJECTIVE_SESSIONS}=require('./subjective_dataset'); console.log(SUBJECTIVE_SESSIONS.flat().length)"
// Expected: 100

// ─── Descriptor rules (mirrors jarvis-rules.pl) ────────────────────────────
// Each rule: [effect, param, direction, ?absoluteValue]
// direction: 'increase' | 'decrease' | 'set_absolute'
const _RULES = {
  darker: [
    ["eq", "highCut", "decrease"],
    ["eq", "lowShelf", "increase"],
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
    ["channel", "velocity", "decrease"],
  ],
  brighter: [
    ["eq", "highCut", "increase"],
    ["eq", "lowShelf", "decrease"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 6000],
    ["reverb", "wet", "decrease"],
    ["channel", "velocity", "increase"],
  ],
  shinier: [
    ["eq", "highCut", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 8000],
    ["compressor", "attack", "decrease"],
  ],
  warmer: [
    ["eq", "highCut", "decrease"],
    ["eq", "lowShelf", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 400],
    ["reverb", "wet", "decrease"],
  ],
  lighter: [
    ["eq", "highCut", "increase"],
    ["eq", "lowShelf", "decrease"],
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
    ["channel", "velocity", "increase"],
  ],
  punchier: [
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["compressor", "threshold", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 2500],
    ["channel", "velocity", "increase"],
  ],
  softer: [
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["eq", "highCut", "decrease"],
    ["channel", "velocity", "decrease"],
    ["reverb", "wet", "increase"],
  ],
  louder: [["channel", "volume", "increase"]],
  quieter: [["channel", "volume", "decrease"]],
  crispy: [
    ["eq", "highCut", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 8000],
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
  ],
  crunchy: [
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 1500],
    ["compressor", "ratio", "increase"],
  ],
  distorted: [
    ["compressor", "ratio", "increase"],
    ["compressor", "threshold", "decrease"],
  ],
  muddy: [
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 300],
    ["eq", "highCut", "decrease"],
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
  ],
  cleaner: [
    ["eq", "midGain", "decrease"],
    ["eq", "midFreq", "set_absolute", 300],
    ["eq", "highCut", "increase"],
    ["reverb", "wet", "decrease"],
    ["reverb", "decay", "decrease"],
    ["compressor", "ratio", "decrease"],
  ],
  noisy: [["reverb", "wet", "increase"]],
  crackling: [["eq", "highCut", "decrease"]],
  more_reverb: [
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
  ],
  drier: [
    ["reverb", "wet", "decrease"],
    ["reverb", "decay", "decrease"],
  ],
  spacious: [
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
    ["eq", "highCut", "increase"],
  ],
  tighter: [
    ["reverb", "wet", "decrease"],
    ["reverb", "decay", "decrease"],
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
  ],
  slower: [["global", "bpm", "decrease"]],
  quicker: [["global", "bpm", "increase"]],
  higher_pitch: [
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 4000],
    ["eq", "lowShelf", "decrease"],
  ],
  lower_pitch: [
    ["eq", "lowShelf", "increase"],
    ["eq", "highCut", "decrease"],
  ],
  boomy: [
    ["eq", "lowShelf", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 200],
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["reverb", "decay", "increase"],
  ],
  murder: [
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["compressor", "threshold", "increase"],
    ["eq", "highCut", "decrease"],
    ["eq", "lowShelf", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 2000],
    ["channel", "velocity", "increase"],
  ],
  boom_bap: [
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 2000],
    ["eq", "lowShelf", "increase"],
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
    ["channel", "swing", "set_absolute", 0.35],
    ["channel", "velocity", "increase"],
    ["global", "bpm", "set_absolute", 90],
  ],
  lo_fi: [
    ["eq", "highCut", "decrease"],
    ["eq", "lowShelf", "increase"],
    ["channel", "velocity", "decrease"],
    ["reverb", "wet", "increase"],
  ],
  sound_808: [
    ["eq", "lowShelf", "increase"],
    ["eq", "highCut", "decrease"],
    ["eq", "midGain", "decrease"],
    ["eq", "midFreq", "set_absolute", 800],
    ["compressor", "attack", "increase"],
    ["compressor", "release", "increase"],
    ["reverb", "decay", "increase"],
    ["reverb", "wet", "increase"],
  ],
  like_king_krule: [
    ["eq", "highCut", "decrease"],
    ["eq", "lowShelf", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 500],
    ["reverb", "wet", "increase"],
    ["reverb", "decay", "increase"],
    ["channel", "velocity", "decrease"],
    ["channel", "swing", "increase"],
  ],
  like_kanye: [
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 3000],
    ["eq", "lowShelf", "increase"],
    ["reverb", "wet", "increase"],
    ["channel", "velocity", "increase"],
  ],
  like_timbaland: [
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 2500],
    ["eq", "lowShelf", "increase"],
    ["channel", "swing", "increase"],
    ["channel", "velocity", "increase"],
  ],
  like_pharrell: [
    ["eq", "highCut", "increase"],
    ["eq", "midGain", "increase"],
    ["eq", "midFreq", "set_absolute", 5000],
    ["compressor", "attack", "decrease"],
    ["compressor", "ratio", "increase"],
    ["channel", "swing", "increase"],
    ["channel", "velocity", "increase"],
    ["reverb", "wet", "decrease"],
  ],
};

// ─── (effect/param) → (plugin, apiParam, defaultValue) ────────────────────
const _PLUGIN_MAP = {
  "eq/highCut": { plugin: "eq", param: "Band8_Frequency", default: 18000 },
  "eq/lowShelf": { plugin: "eq", param: "Band2_Gain", default: 0 },
  "eq/midGain": { plugin: "eq", param: "Band4_Gain", default: 0 },
  "eq/midFreq": { plugin: "eq", param: "Band4_Frequency", default: 1000 },
  "reverb/wet": { plugin: "reverb", param: "Mix", default: 0 },
  "reverb/decay": { plugin: "reverb", param: "DecayTime", default: 1.5 },
  "compressor/attack": { plugin: "compressor", param: "Attack", default: 10 },
  "compressor/release": {
    plugin: "compressor",
    param: "Release",
    default: 250,
  },
  "compressor/ratio": { plugin: "compressor", param: "Ratio", default: 2 },
  "compressor/threshold": {
    plugin: "compressor",
    param: "Threshold",
    default: -24,
  },
};

// ─── (effect/param) → utility fn name ─────────────────────────────────────
const _UTILITY_FN = {
  "channel/velocity": "setVelocity",
  "channel/volume": "setVol",
  "channel/swing": "setSwing",
  "global/bpm": "setBpm",
};

// SocialFX crowd-sourced validation covers these 13 descriptors
const SOCIALFX_VALIDATED = new Set([
  "louder",
  "spacious",
  "distorted",
  "softer",
  "quieter",
  "crispy",
  "lighter",
  "muddy",
  "boomy",
  "noisy",
  "slower",
  "darker",
  "warmer",
]);

// ─── Ground-truth generator ────────────────────────────────────────────────
function makeExpected(descriptor, channels) {
  const rules = _RULES[descriptor] || [];
  const expectedPluginCalls = [];
  const expectedUtility = [];

  for (const rule of rules) {
    const [effect, param, direction, absValue] = rule;
    const key = `${effect}/${param}`;

    if (effect === "global") {
      const e = { channel: null, fn: _UTILITY_FN[key], direction };
      if (direction === "set_absolute") e.value = absValue;
      expectedUtility.push(e);
    } else if (_UTILITY_FN[key]) {
      for (const ch of channels) {
        const e = { channel: ch, fn: _UTILITY_FN[key], direction };
        if (direction === "set_absolute") e.value = absValue;
        expectedUtility.push(e);
      }
    } else if (_PLUGIN_MAP[key]) {
      const { plugin, param: apiParam, default: def } = _PLUGIN_MAP[key];
      for (const ch of channels) {
        const e = {
          channel: ch,
          plugin,
          param: apiParam,
          direction,
          default: def,
        };
        if (direction === "set_absolute") e.value = absValue;
        expectedPluginCalls.push(e);
      }
    }
  }

  return { expectedPluginCalls, expectedUtility };
}

function c(text, descriptor, channels) {
  return {
    cmd: text,
    descriptor,
    channels,
    socialfx: SOCIALFX_VALIDATED.has(descriptor),
    ...makeExpected(descriptor, channels),
  };
}

// Tier-2/3 command factory — ground truth from SocialFX reverb medians only.
// All 6 novel descriptors (echo, distant, hollow, muffled, smooth, heavy) show
// comb_delay_1 > 0.03 baseline and comb_gain_1 > 15 baseline → reverb increase.
function c2(text, descriptor, channels) {
  const ch = channels.length > 0 ? channels : ALL;
  return {
    cmd: text,
    descriptor,
    channels: ch,
    socialfx: true,
    tier_target: 2,
    expectedPluginCalls: ch.flatMap((channel) => [
      {
        channel,
        plugin: "reverb",
        param: "Mix",
        direction: "increase",
        default: 0,
      },
      {
        channel,
        plugin: "reverb",
        param: "DecayTime",
        direction: "increase",
        default: 1.5,
      },
    ]),
    expectedUtility: [],
  };
}

const ALL = ["kick", "snare", "hihat", "clap"];

// ─── 20 sessions × 5 = 100 commands ───────────────────────────────────────
const SUBJECTIVE_SESSIONS = [
  // ── Session 1: darker×4, brighter×1 ──────────────────────────────────────
  [
    c("make the kick darker", "darker", ["kick"]),
    c("make the snare sound darker", "darker", ["snare"]),
    c("make the hihat darker", "darker", ["hihat"]),
    c("make everything darker", "darker", ALL),
    c("make the kick brighter", "brighter", ["kick"]),
  ],

  // ── Session 2: brighter×2, shinier×3 ─────────────────────────────────────
  [
    c("make the snare brighter", "brighter", ["snare"]),
    c("the hihat should sound brighter", "brighter", ["hihat"]),
    c("make the kick shinier", "shinier", ["kick"]),
    c("the snare needs to be shinier", "shinier", ["snare"]),
    c("make the clap shinier", "shinier", ["clap"]),
  ],

  // ── Session 3: warmer×3, lighter×2 ───────────────────────────────────────
  [
    c("make the kick warmer", "warmer", ["kick"]),
    c("make the snare sound warmer", "warmer", ["snare"]),
    c("the clap should be warmer", "warmer", ["clap"]),
    c("make the kick lighter", "lighter", ["kick"]),
    c("make the snare lighter", "lighter", ["snare"]),
  ],

  // ── Session 4: lighter×1, punchier×3, softer×1 ───────────────────────────
  [
    c("the hihat needs to be lighter", "lighter", ["hihat"]),
    c("make the kick punchier", "punchier", ["kick"]),
    c("make the snare punchier", "punchier", ["snare"]),
    c("the kick and snare should sound punchier", "punchier", [
      "kick",
      "snare",
    ]),
    c("make the clap softer", "softer", ["clap"]),
  ],

  // ── Session 5: softer×2, louder×3 ────────────────────────────────────────
  [
    c("make the kick softer", "softer", ["kick"]),
    c("the snare should sound softer", "softer", ["snare"]),
    c("make the kick louder", "louder", ["kick"]),
    c("make the snare louder", "louder", ["snare"]),
    c("everything should be louder", "louder", ALL),
  ],

  // ── Session 6: quieter×3, crispy×2 ───────────────────────────────────────
  [
    c("make the kick quieter", "quieter", ["kick"]),
    c("make the hihat quieter", "quieter", ["hihat"]),
    c("the snare should be quieter", "quieter", ["snare"]),
    c("make the hihat crispy", "crispy", ["hihat"]),
    c("make the snare crispy", "crispy", ["snare"]),
  ],

  // ── Session 7: crispy×1, crunchy×3, distorted×1 ──────────────────────────
  [
    c("make the clap crispy", "crispy", ["clap"]),
    c("make the kick crunchy", "crunchy", ["kick"]),
    c("the snare should sound crunchy", "crunchy", ["snare"]),
    c("make the hihat crunchy", "crunchy", ["hihat"]),
    c("make the kick distorted", "distorted", ["kick"]),
  ],

  // ── Session 8: distorted×2, muddy×3 ──────────────────────────────────────
  [
    c("make the snare more distorted", "distorted", ["snare"]),
    c("the clap should sound more distorted", "distorted", ["clap"]),
    c("make the kick muddy", "muddy", ["kick"]),
    c("make the snare muddy", "muddy", ["snare"]),
    c("the clap should sound muddy", "muddy", ["clap"]),
  ],

  // ── Session 9: echo×5 (SocialFX n=702, reverb increase) ─────────────────
  [
    c2("add some echo to the kick", "echo", ["kick"]),
    c2("give the snare more echo", "echo", ["snare"]),
    c2("make the hihat sound echo-y", "echo", ["hihat"]),
    c2("add echo to the clap", "echo", ["clap"]),
    c2("make everything sound echo-y", "echo", ALL),
  ],

  // ── Session 10: echo×3, distant×2 ────────────────────────────────────────
  [
    c2("the kick needs a stronger echo", "echo", ["kick"]),
    c2("more echo on the snare please", "echo", ["snare"]),
    c2("give the whole kit some echo", "echo", ALL),
    c2("make the kick sound distant", "distant", ["kick"]),
    c2("give the snare a distant quality", "distant", ["snare"]),
  ],

  // ── Session 11: distant×5 (SocialFX n=413) ───────────────────────────────
  [
    c2("make the hihat sound more distant", "distant", ["hihat"]),
    c2("give the clap a distant feel", "distant", ["clap"]),
    c2("make everything sound distant", "distant", ALL),
    c2("the kick should sound far away", "distant", ["kick"]),
    c2("give the snare a faraway sound", "distant", ["snare"]),
  ],

  // ── Session 12: distant×2, hollow×3 ──────────────────────────────────────
  [
    c2("make the clap sound like it is far away", "distant", ["clap"]),
    c2("give the hihat a distant feel", "distant", ["hihat"]),
    c2("make the kick sound hollow", "hollow", ["kick"]),
    c2("give the snare a hollow quality", "hollow", ["snare"]),
    c2("the clap should have a hollow sound", "hollow", ["clap"]),
  ],

  // ── Session 13: hollow×5 (SocialFX n=136) ────────────────────────────────
  [
    c2("the kick needs to sound hollow", "hollow", ["kick"]),
    c2("make the snare more hollow", "hollow", ["snare"]),
    c2("give the hihat a hollow tone", "hollow", ["hihat"]),
    c2("make the clap hollow", "hollow", ["clap"]),
    c2("everything should feel hollow", "hollow", ALL),
  ],

  // ── Session 14: hollow×1, muffled×4 ──────────────────────────────────────
  [
    c2("give the kick a hollow ring", "hollow", ["kick"]),
    c2("make the kick sound muffled", "muffled", ["kick"]),
    c2("give the snare a muffled texture", "muffled", ["snare"]),
    c2("make the hihat sound muffled", "muffled", ["hihat"]),
    c2("the clap should have a muffled sound", "muffled", ["clap"]),
  ],

  // ── Session 15: muffled×5 (SocialFX n=289) ───────────────────────────────
  [
    c2("make the kick more muffled", "muffled", ["kick"]),
    c2("the snare needs a muffled quality", "muffled", ["snare"]),
    c2("give the hihat a muffled feel", "muffled", ["hihat"]),
    c2("make everything sound muffled", "muffled", ALL),
    c2("add a muffled quality to the clap", "muffled", ["clap"]),
  ],

  // ── Session 16: muffled×1, smooth×4 ──────────────────────────────────────
  [
    c2("make the whole kit sound muffled", "muffled", ALL),
    c2("make the kick sound smoother", "smooth", ["kick"]),
    c2("give the snare a smooth quality", "smooth", ["snare"]),
    c2("make the hihat smoother", "smooth", ["hihat"]),
    c2("smooth out the clap", "smooth", ["clap"]),
  ],

  // ── Session 17: smooth×5 (SocialFX n=94) ─────────────────────────────────
  [
    c2("the kick should sound smooth", "smooth", ["kick"]),
    c2("make the snare silky smooth", "smooth", ["snare"]),
    c2("give the hihat a smooth texture", "smooth", ["hihat"]),
    c2("make everything sound smooth", "smooth", ALL),
    c2("the clap needs a smoother sound", "smooth", ["clap"]),
  ],

  // ── Session 18: smooth×1, heavy×4 ────────────────────────────────────────
  [
    c2("give the kick a smooth feel", "smooth", ["kick"]),
    c2("make the kick heavier", "heavy", ["kick"]),
    c2("give the snare a heavier sound", "heavy", ["snare"]),
    c2("make the hihat heavier", "heavy", ["hihat"]),
    c2("the clap needs more weight to it", "heavy", ["clap"]),
  ],

  // ── Session 19: heavy×5 (SocialFX n=43) ──────────────────────────────────
  [
    c2("make the kick sound heavy", "heavy", ["kick"]),
    c2("give the snare more heaviness", "heavy", ["snare"]),
    c2("make the hihat feel heavier", "heavy", ["hihat"]),
    c2("everything should sound heavier", "heavy", ALL),
    c2("add some heaviness to the clap", "heavy", ["clap"]),
  ],

  // ── Session 20: mixed novel descriptors ──────────────────────────────────
  [
    c2("give the whole kit a heavy feel", "heavy", ALL),
    c2("add an echo effect to the snare", "echo", ["snare"]),
    c2("make the hihat sound distant and far", "distant", ["hihat"]),
    c2("give the clap a hollow resonance", "hollow", ["clap"]),
    c2("the kick should have a muffled dampened quality", "muffled", ["kick"]),
  ],
];

// ─── Quick sanity check (runs when node is invoked directly) ──────────────
if (require.main === module) {
  const total = SUBJECTIVE_SESSIONS.flat().length;
  const bySocialFx = SUBJECTIVE_SESSIONS.flat().filter(
    (e) => e.socialfx
  ).length;
  const byTier2 = SUBJECTIVE_SESSIONS.flat().filter(
    (e) => e.tier_target === 2
  ).length;
  const descriptorCounts = {};
  for (const e of SUBJECTIVE_SESSIONS.flat()) {
    descriptorCounts[e.descriptor] = (descriptorCounts[e.descriptor] || 0) + 1;
  }
  console.log(`Total commands: ${total}  (expected 100)`);
  console.log(`SocialFX-validated: ${bySocialFx}`);
  console.log(`Tier-2 targeted:    ${byTier2}`);
  console.log("Descriptor distribution:");
  for (const [d, n] of Object.entries(descriptorCounts).sort()) {
    console.log(`  ${d.padEnd(18)} ${n}`);
  }
}

module.exports = { SUBJECTIVE_SESSIONS, SOCIALFX_VALIDATED, makeExpected };
