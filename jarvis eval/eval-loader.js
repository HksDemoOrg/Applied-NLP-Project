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
  'llm.js',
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

    // LLM-only baseline (Condition 5): one shot, no retry, no memory injection,
    // no error feedback. Uses STE_SYSTEM_PROMPT so the prompt surface is the
    // same as STE conditions — only the loop and memory are stripped.
    async function runBaselineCommand(cmd) {
      const url = geminiUrl();
      if (!url) return { ok: false, error: 'No API key', code: '', attempts: 1 };
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: STE_SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: cmd }] }],
            generationConfig: { maxOutputTokens: 500, temperature: 0.1 },
          }),
        });
        const data = await response.json();
        if (data.error) return { ok: false, error: 'API: ' + data.error.message, code: '', attempts: 1 };
        if (!data.candidates || !data.candidates[0]) {
          return { ok: false, error: 'No candidates in response', code: '', attempts: 1 };
        }
        const rawCode = data.candidates[0].content.parts[0].text.trim();
        const code = rawCode.replace(/^\`\`\`[a-z]*\\n?/i, '').replace(/\\n?\`\`\`$/i, '').trim();
        const result = executeCode(code);
        return { ok: result.ok, error: result.error || null, code, attempts: 1 };
      } catch (err) {
        return { ok: false, error: 'Request: ' + err.message, code: '', attempts: 1 };
      }
    }

    // Expose handles for the Node runner
    globalThis.__handles__ = {
      processFunctionalCmd,
      processSubjectiveCmd,
      runBaselineCommand,
      classifyCommand,
      pluginMemory,
      projectState,
      executeCode,
      buildApi,
      get STE_DISCOVERY_MODE() { return STE_DISCOVERY_MODE; },
      get lastSteTrace() { return lastSteTrace; },
      setDiscoveryMode,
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
