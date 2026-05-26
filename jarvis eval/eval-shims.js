// ─────────────────────────────────────────────
// eval-shims.js — browser-environment stubs for Node-side eval
//
// The production JS expects: document, window, sessionStorage, Tone, fetch,
// plus a handful of UI helpers (addLog, emitCode, codeLog, showToast,
// renderPluginMemory, renderSteTrace, etc.) that live in transport.js / ui.js.
//
// Strategy: we DON'T load audio.js, transport.js, ui.js, or main.js. We stub
// the few cross-file functions they expose, plus the browser globals. The
// rest of the production code (state, config, plugin-memory, plugins, api,
// llm) loads unchanged.
// ─────────────────────────────────────────────

// ---- Browser globals ----
class InMemoryStorage {
  constructor() { this.store = new Map(); }
  getItem(k) { return this.store.has(k) ? this.store.get(k) : null; }
  setItem(k, v) { this.store.set(k, String(v)); }
  removeItem(k) { this.store.delete(k); }
  clear() { this.store.clear(); }
}

const sessionStorage = new InMemoryStorage();
const localStorage = new InMemoryStorage();

// API key seeded from env so config.geminiUrl() works without a prompt
if (process.env.GEMINI_API_KEY) {
  sessionStorage.setItem('GEMINI_API_KEY', process.env.GEMINI_API_KEY);
}

// Document — return null for everything; ui-touching code paths short-circuit
const document = {
  getElementById() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement() { return { style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} }; },
};

const window = { SpeechRecognition: null, webkitSpeechRecognition: null };
const navigator = { mediaDevices: { getUserMedia: () => Promise.reject(new Error('no mic in eval')) } };

function prompt() { return null; }
function alert() {}
function confirm() { return false; }

// ---- Tone shim ----
// Anything that looks like a Tone audio node responds to property access
// and method calls without doing anything. Allows plugins.js's _applyToTone
// methods to execute harmlessly.
function makeToneNop() {
  const target = function() { return makeToneNop(); };
  target.value = 0;
  target.distortion = 0;
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'value' || prop === 'distortion' || prop === 'wet') {
        return t[prop] !== undefined ? t[prop] : makeToneNop();
      }
      if (prop === Symbol.toPrimitive || prop === 'then') return undefined;
      if (typeof t[prop] !== 'undefined') return t[prop];
      return makeToneNop();
    },
    set(t, prop, value) { t[prop] = value; return true; },
    apply() { return makeToneNop(); },
    construct() { return makeToneNop(); },
  });
}
const Tone = makeToneNop();

// ---- UI / cross-file function stubs ----
// These are defined in transport.js and ui.js, both of which we skip.
// Eval doesn't need any UI side-effects, so they're all no-ops EXCEPT the
// ones that maintain projectState (setBpm, setVol, toggleMute) — those need
// to update state correctly so commands like "set kick volume to 90" are
// scorable.

function addLog() {}
function emitCode() {}
function codeLog() {}
function showToast() {}
function renderPluginMemory() {}
function renderSteTrace() {}
function updateDiscoveryModeBadge() {}
function updateKeyBtn() {}
function buildTimeline() {}
function renderHitMarker() {}
function startPlayhead() {}
function stopPlayhead() {}
function clearSession() {} // commands shouldn't trigger this in eval
function setFocus() {}
function startMic() { return Promise.resolve(false); }
function stopMic() {}
function startWaveform() {}
function startDetection() {}
function scheduleAllHits() {}
function triggerSynthAt() {}
function triggerDrum() {}
function manualHit() {}
function toggleRecord() {}
function togglePlay() {}
function setSens() {}

// These three need to update state because eval scoring reads projectState
function setBpm(val) {
  const v = Math.min(300, Math.max(40, parseInt(val)));
  projectState.bpm = v;
  bpm = v;
}

function setVol(type, val) {
  if (!projectState.channels[type]) return;
  const v = Math.min(100, Math.max(0, parseInt(val)));
  projectState.channels[type].volume = v;
}

function toggleMute(type) {
  if (!projectState.channels[type]) return;
  muted[type] = !muted[type];
  projectState.channels[type].mute = muted[type];
}

// ---- Audio/synth stubs that plugins.js's _applyToTone references via toneNodes ----
// toneNodes stays as `{}` — _applyToTone bails on `if (!nodes) return`, harmless.
// synthsReady is declared in state.js (which IS loaded), so don't redeclare here.
const toneNodes = {};
async function initSynths() {
  // Skip Tone initialization, just run the plugin init that follows it
  if (typeof initPlugins === 'function') initPlugins();
  synthsReady = true;
}

// ---- Code sanitizer ----
// Qwen sometimes omits quotes around string args: pluginSetParam(kick, reverb, Mix, 40)
// JS resolves 'kick' as a variable → ReferenceError. Auto-quote bare identifiers
// in the first 3 args before execution so the error feedback is meaningful.
function _sanitizePluginCalls(code) {
  // Quote each of the first 3 args independently if they are bare identifiers.
  function quoteIfBare(s) {
    var t = s.trim();
    if (/^['"`]/.test(t)) return s;   // already quoted
    if (/^-?\d/.test(t) || t === 'true' || t === 'false' || t === 'null') return s;
    return "'" + t + "'";
  }
  return code.replace(
    /pluginSetParam\s*\(\s*([^)]+?)\s*\)/g,
    function(match, inner) {
      // Split only on top-level commas (not inside nested parens/brackets)
      var parts = [], depth = 0, cur = '';
      for (var i = 0; i < inner.length; i++) {
        var c = inner[i];
        if (c === '(' || c === '[') { depth++; cur += c; }
        else if (c === ')' || c === ']') { depth--; cur += c; }
        else if (c === ',' && depth === 0) { parts.push(cur); cur = ''; }
        else { cur += c; }
      }
      parts.push(cur);
      if (parts.length < 4) return match;
      parts[0] = quoteIfBare(parts[0]);
      parts[1] = quoteIfBare(parts[1]);
      parts[2] = quoteIfBare(parts[2]);
      return 'pluginSetParam(' + parts.join(',') + ')';
    }
  );
}

// ---- Console & timers from Node's globalThis ----
// (already available in vm context if we pass them; see eval-loader.js)
