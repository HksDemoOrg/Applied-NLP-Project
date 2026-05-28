// ─────────────────────────────────────────────
// plugins.js — simulated plugin stubs
// These model real plugins with their actual parameter names.
// Internally they map to the Tone.js nodes. The STE exploration
// loop must discover the correct parameter names through errors.
//
// v0.8.8 fix
//   ValhallaRoom._applyToTone for HiCut/Dampening was assigning a raw
//   number to nodes.reverb.dampening, which in Tone.js 14.x is a
//   Tone.Signal. That replaced the Signal object with a number — the
//   first call broke the param permanently for that channel (subsequent
//   reads of `.dampening.value` would crash). Now writes through `.value`.
// ─────────────────────────────────────────────

class PluginStub {
  constructor(name, schema, channel) {
    this._name = name;
    this._schema = schema;
    this._channel = channel;
    this._values = {};
    for (const [k, v] of Object.entries(schema)) {
      this._values[k] = v.default;
    }
  }
  getParams() { return { plugin: this._name, channel: this._channel, params: { ...this._values } }; }
  setParam(name, value) {
    if (!(name in this._schema)) {
      // STE_DISCOVERY_MODE controls how much help the error gives the LLM.
      //   'verbose' (default): error lists all available parameter names — fast, lookup-style
      //   'sparse'           : error only says the name is wrong — forces real exploration
      // Set in config.js. The mode is visible in the STE Trace UI for demos and eval.
      if (typeof STE_DISCOVERY_MODE !== 'undefined' && STE_DISCOVERY_MODE === 'sparse') {
        throw new Error(`[${this._name}] Unknown parameter '${name}'. Try a different name.`);
      }
      const available = Object.keys(this._schema).join(', ');
      throw new Error(`[${this._name}] Unknown parameter '${name}'. Available parameters: ${available}`);
    }
    const spec = this._schema[name];
    if (spec.type === 'enum') {
      if (!spec.options.includes(value)) {
        if (typeof STE_DISCOVERY_MODE !== 'undefined' && STE_DISCOVERY_MODE === 'sparse') {
          throw new Error(`[${this._name}] Invalid value '${value}' for '${name}'. Try a different value.`);
        }
        throw new Error(`[${this._name}] Invalid value '${value}' for '${name}'. Options: ${spec.options.join(', ')}`);
      }
    } else if (spec.type === 'bool') {
      if (typeof value !== 'boolean') throw new Error(`[${this._name}] '${name}' must be boolean (true/false)`);
    } else {
      if (typeof value !== 'number') throw new Error(`[${this._name}] '${name}' must be a number`);
      if (value < spec.min || value > spec.max) {
        // Range errors stay verbose in both modes — without the bound, the LLM can't
        // recover (random retry within ±50% is not exploration, it's chance).
        // The mode toggle is about parameter-name discovery, not value-range discovery.
        throw new Error(`[${this._name}] '${name}' out of range. Must be ${spec.min}–${spec.max} ${spec.unit || ''}`);
      }
    }
    this._values[name] = value;
    this._applyToTone(name, value);
    return { ok: true, param: name, value };
  }
  _applyToTone(name, value) { /* override in subclass */ }
}

// --- ValhallaRoom (reverb) ---
const VALHALLA_SCHEMA = {
  Mix:        { min: 0, max: 100, default: 0,     unit: '%',  type: 'number' },
  PreDelay:   { min: 0, max: 500, default: 20,    unit: 'ms', type: 'number' },
  DecayTime:  { min: 0.1, max: 10, default: 1.5,  unit: 's',  type: 'number' },
  Size:       { min: 0, max: 100, default: 50,    unit: '%',  type: 'number' },
  HiCut:      { min: 500, max: 20000, default: 12000, unit: 'Hz', type: 'number' },
  Dampening:  { min: 0, max: 100, default: 50,    unit: '%',  type: 'number' },
  Depth:      { min: 0, max: 100, default: 30,    unit: '%',  type: 'number' },
};
class ValhallaRoom extends PluginStub {
  constructor(ch) { super('ValhallaRoom', VALHALLA_SCHEMA, ch); }
  _applyToTone(name, value) {
    const nodes = toneNodes[this._channel];
    if (!nodes) return;
    switch (name) {
      // Demo-bias curve on reverb wet: pow(0.7) lifts low Mix values so "a touch
      // of reverb" is audibly a touch of reverb. Mix=30 → wet≈0.43 (not 0.3).
      case 'Mix':       nodes.reverb.wet.value = Math.pow(clamp(value / 100, 0, 1), 0.7); break;
      case 'DecayTime':
      case 'Size':      nodes.reverb.roomSize.value = clamp(this._values.Size / 100 * 0.5 + (this._values.DecayTime / 10) * 0.5, 0, 1); break;
      case 'HiCut':
      // v0.8.8: `nodes.reverb.dampening = X` was assigning a number to a
      // Tone.Signal property, replacing the Signal object with a plain
      // number — first call broke the param permanently for the channel
      // (subsequent reads of `.dampening.value` would crash, audio
      // unchanged). Write through `.value` like the other params.
      case 'Dampening': nodes.reverb.dampening.value = clamp(this._values.Dampening / 100 * 10000 + (20000 - this._values.HiCut) * 0.5, 200, 15000); break;
    }
  }
}

// --- FabFilter Pro-C (compressor) ---
const PROPC_SCHEMA = {
  Threshold:  { min: -60, max: 0,    default: -24,  unit: 'dB', type: 'number' },
  Ratio:      { min: 1,   max: 100,  default: 2,    unit: ':1', type: 'number' },
  Attack:     { min: 0.005, max: 250, default: 10,  unit: 'ms', type: 'number' },
  Release:    { min: 1,   max: 2500, default: 250,  unit: 'ms', type: 'number' },
  Knee:       { min: 0,   max: 72,   default: 12,   unit: 'dB', type: 'number' },
  Range:      { min: -60, max: 0,    default: -60,  unit: 'dB', type: 'number' },
  Lookahead:  { min: 0,   max: 20,   default: 0,    unit: 'ms', type: 'number' },
  Hold:       { min: 0,   max: 500,  default: 0,    unit: 'ms', type: 'number' },
  WetGain:    { min: -12, max: 36,   default: 0,    unit: 'dB', type: 'number' },
  Style:      { type: 'enum', default: 'Clean', options: ['Clean','Classic','Opto','Vocal','Mastering','Bus','Punch','Pumping'] },
};
class FabFilterProC extends PluginStub {
  constructor(ch) { super('FabFilter Pro-C', PROPC_SCHEMA, ch); }
  _applyToTone(name, value) {
    const nodes = toneNodes[this._channel];
    if (!nodes) return;
    switch (name) {
      case 'Threshold': nodes.compressor.threshold.value = value; break;
      case 'Ratio':     nodes.compressor.ratio.value = Math.min(value, 20); break;
      case 'Attack':    nodes.compressor.attack.value = value / 1000; break;
      case 'Release':   nodes.compressor.release.value = value / 1000; break;
      // Knee, Range, Lookahead, Hold, WetGain, Style — stored in state but
      // Tone.Compressor doesn't support them. Values tracked for projectState.
    }
  }
}

// --- Soundtoys Decapitator (saturation/distortion) ---
const DECAP_SCHEMA = {
  Drive:    { min: 0, max: 100, default: 0,     unit: '%',  type: 'number' },
  Style:    { type: 'enum', default: 'A', options: ['A','E','N','T','P'] },
  Tone:     { min: 0, max: 100, default: 50,    unit: '%',  type: 'number' },
  LowCut:   { min: 20, max: 2000, default: 20,  unit: 'Hz', type: 'number' },
  HighCut:  { min: 1000, max: 20000, default: 20000, unit: 'Hz', type: 'number' },
  Punish:   { type: 'bool', default: false },
  Steep:    { type: 'bool', default: false },
  Thump:    { type: 'bool', default: false },
  Output:   { min: -60, max: 0, default: 0,     unit: 'dB', type: 'number' },
  Mix:      { min: 0, max: 100, default: 100,   unit: '%',  type: 'number' },
};
class Decapitator extends PluginStub {
  constructor(ch) { super('Decapitator', DECAP_SCHEMA, ch); }
  _applyToTone(name, value) {
    const nodes = toneNodes[this._channel];
    if (!nodes) return;
    switch (name) {
      case 'Drive':
        // Demo-bias curve: sqrt() pushes low Drive values up so "a little drive"
        // sounds like real drive on stage. Drive=30% → distortion≈0.55 (not 0.3).
        // Drive=100% still maxes at 1.0.
        const driveNorm = Math.pow(value / 100, 0.5);
        const punishBoost = this._values.Punish ? 0.3 : 0;
        nodes.distortion.distortion = clamp(driveNorm + punishBoost, 0, 1);
        break;
      case 'Punish':
        nodes.distortion.distortion = clamp(Math.pow(this._values.Drive / 100, 0.5) + (value ? 0.3 : 0), 0, 1);
        break;
      case 'Mix':    nodes.distortion.wet.value = value / 100; break;
      case 'HighCut': nodes.filter.frequency.value = value; break;
    }
  }
}

// --- Ableton EQ Eight ---
const EQ8_BAND_TYPES = ['LowCut','LowShelf','Bell','Notch','HighShelf','HighCut'];
const EQ8_SCHEMA = {};
for (let i = 1; i <= 8; i++) {
  EQ8_SCHEMA[`Band${i}_Frequency`] = { min: 20, max: 20000, default: [30,200,500,1000,2000,5000,10000,18000][i-1], unit:'Hz', type:'number' };
  EQ8_SCHEMA[`Band${i}_Gain`]      = { min: -15, max: 15, default: 0, unit:'dB', type:'number' };
  EQ8_SCHEMA[`Band${i}_Q`]         = { min: 0.1, max: 18, default: 0.71, unit:'', type:'number' };
  EQ8_SCHEMA[`Band${i}_Type`]      = { type:'enum', default: i===1?'LowCut':i===8?'HighCut':'Bell', options: EQ8_BAND_TYPES };
  EQ8_SCHEMA[`Band${i}_On`]        = { type:'bool', default: i <= 3 || i === 8 };
}
EQ8_SCHEMA['Scale']  = { min: 0, max: 200, default: 100, unit: '%', type: 'number' };
EQ8_SCHEMA['Output'] = { min: -15, max: 15, default: 0, unit: 'dB', type: 'number' };

class AbletonEQ8 extends PluginStub {
  constructor(ch) { super('Ableton EQ Eight', EQ8_SCHEMA, ch); }
  _applyToTone(name, value) {
    const nodes = toneNodes[this._channel];
    if (!nodes) return;
    const scale = (this._values.Scale || 100) / 100;
    if (name === 'Band2_Gain')      nodes.eq.low.value  = this._values.Band2_Gain * scale;
    if (name === 'Band4_Gain')      nodes.eq.mid.value  = this._values.Band4_Gain * scale;
    if (name === 'Band7_Gain')      nodes.eq.high.value = this._values.Band7_Gain * scale;
    if (name === 'Band8_Frequency') nodes.filter.frequency.value = this._values.Band8_Frequency;
    if (name === 'Scale') {
      nodes.eq.low.value  = this._values.Band2_Gain * scale;
      nodes.eq.mid.value  = this._values.Band4_Gain * scale;
      nodes.eq.high.value = this._values.Band7_Gain * scale;
    }
  }
}

// Map from user-facing plugin type → real plugin class name
const PLUGIN_TYPE_TO_NAME = {
  reverb: 'ValhallaRoom',
  compressor: 'FabFilter Pro-C',
  saturation: 'Decapitator',
  eq: 'Ableton EQ Eight',
};

// Plugin instances per channel (initialized in initSynths)
const plugins = {};

function initPlugins() {
  TRACKS.forEach(ch => {
    plugins[ch] = {
      reverb:     new ValhallaRoom(ch),
      compressor: new FabFilterProC(ch),
      saturation: new Decapitator(ch),
      eq:         new AbletonEQ8(ch),
    };
  });
  projectState.plugins = {};
  TRACKS.forEach(ch => {
    projectState.plugins[ch] = {
      reverb:     plugins[ch].reverb.getParams(),
      compressor: plugins[ch].compressor.getParams(),
      saturation: plugins[ch].saturation.getParams(),
      eq:         plugins[ch].eq.getParams(),
    };
  });
}

// Plugin API — what the STE loop calls
function pluginSetParam(channel, pluginType, paramName, value) {
  if (!plugins[channel]) throw new Error(`Unknown channel '${channel}'. Available: ${TRACKS.join(', ')}`);
  if (!plugins[channel][pluginType]) {
    const available = Object.keys(plugins[channel]).join(', ');
    throw new Error(`Unknown plugin type '${pluginType}' on ${channel}. Available: ${available}`);
  }
  // v0.8.9 undo: snapshot before applying. In practice every caller is
  // wrapped in a batch (executeCode or routeCmd), so this pushUndo no-ops
  // and the batch's single pre-command snapshot is what gets stored.
  // The only path where this pushUndo actually fires is a direct console
  // call to pluginSetParam — those become individually undoable.
  // If setParam throws, the captured snapshot equals the unchanged state,
  // so undo is a harmless no-op rather than data corruption.
  if (typeof pushUndo === 'function') pushUndo();
  const result = plugins[channel][pluginType].setParam(paramName, value);
  projectState.plugins[channel][pluginType] = plugins[channel][pluginType].getParams();
  pluginMemory.recordSuccess(plugins[channel][pluginType]._name, paramName, value);
  return result;
}

function pluginGetParams(channel, pluginType) {
  if (!plugins[channel]) throw new Error(`Unknown channel '${channel}'. Available: ${TRACKS.join(', ')}`);
  if (!plugins[channel][pluginType]) {
    const available = Object.keys(plugins[channel]).join(', ');
    throw new Error(`Unknown plugin type '${pluginType}' on ${channel}. Available: ${available}`);
  }
  return plugins[channel][pluginType].getParams();
}