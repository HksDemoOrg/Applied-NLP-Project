// ─────────────────────────────────────────────
// eval-loader.js — load production source into a Node vm context
//
// The production code uses classic <script>-style globals (let/const at file
// top-level, all sharing one global scope when loaded by the browser).
//
// vm.createContext + a single concatenated source string preserves that
// model: all top-level declarations end up in one script scope, and an
// __exports__ assignment block at the end pushes the handles we need into
// the context object so the runner can call them from outside.
// ─────────────────────────────────────────────

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Production source files we LOAD (others are stubbed in eval-shims.js)
const PROD_FILES = [
  'state.js',
  'config.js',
  'plugin-memory.js',
  'plugins.js',
  'api.js',
];

function buildContext({ srcDir, discoveryMode = 'verbose', memoryEnabled = true }) {
  const shims = fs.readFileSync(path.join(__dirname, 'eval-shims.js'), 'utf8');
  const sources = PROD_FILES.map(f => ({
    name: f,
    src: fs.readFileSync(path.join(srcDir, f), 'utf8'),
  }));

  // Suffix: pin discovery mode, optionally neuter memory, and surface handles
  const suffix = `
    // Apply eval-time configuration
    STE_DISCOVERY_MODE = ${JSON.stringify(discoveryMode)};

    // Memory disable: stub the methods that mutate or feed prompts
    if (${!memoryEnabled}) {
      pluginMemory.recordSuccess = function() {};
      pluginMemory.recordFailure = function() {};
      pluginMemory.harvestSchemaFromError = function() { return null; };
      pluginMemory.extractPluginFromError = function() { return null; };
      pluginMemory.asPromptContext = function() { return ''; };
    }

    // Initialize plugins (audio.js's initSynths normally calls this)
    initPlugins();

    // Wrap executeCode with the quote-sanitizer defined in eval-shims.js.
    // Qwen sometimes omits quotes: pluginSetParam(kick, reverb, Mix, 40) →
    // auto-quoted to pluginSetParam('kick', 'reverb', 'Mix', 40) before execution.
    const _origExecuteCode = executeCode;
    executeCode = function(codeString) {
      return _origExecuteCode(_sanitizePluginCalls(codeString));
    };

    // Expose handles for the Node runner
    globalThis.__handles__ = {
      pluginMemory,
      projectState,
      executeCode,
      sanitizeCode: _sanitizePluginCalls,
      buildApi,
      get STE_DISCOVERY_MODE() { return STE_DISCOVERY_MODE; },
      _resetState: function() {
        projectState.bpm = 120;
        bpm = 120;
        TRACKS.forEach(t => {
          projectState.channels[t] = { ...defaultChannel(), volume: CHANNEL_INIT_VOLS[t] };
          muted[t] = false;
        });
        pluginMemory.reset();
        initPlugins();
      },
    };
  `;

  const fullProgram =
    shims +
    '\n\n// ─── PROD SOURCE ───\n\n' +
    sources.map(s => `// ── ${s.name} ──\n${s.src}`).join('\n\n') +
    '\n\n// ─── EVAL SUFFIX ───\n' +
    suffix;

  // Build the context — expose Node built-ins production code expects
  const sandbox = {
    console,
    fetch: globalThis.fetch,
    setTimeout, clearTimeout, setInterval, clearInterval,
    process,
    Buffer,
    URL, URLSearchParams,
    JSON, Math, Date, RegExp, Error, Promise, Map, Set,
    Array, Object, String, Number, Boolean, Symbol,
    Function,
    parseInt, parseFloat,
  };
  vm.createContext(sandbox);

  // Run everything in one pass so cross-file references resolve
  vm.runInContext(fullProgram, sandbox, {
    filename: 'jarvis-eval-bundle.js',
    displayErrors: true,
  });

  return sandbox.__handles__;
}

module.exports = { buildContext };
