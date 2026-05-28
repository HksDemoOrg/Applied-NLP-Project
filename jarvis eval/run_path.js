#!/usr/bin/env node
// ─────────────────────────────────────────────
// run_path.js — run ONE eval path and write JSONL results.
//
// Replaces run_dual_eval.js with a non-redundant design: each unique
// (dataset × endpoint) pair runs exactly once. Use compare_dual_results.js
// to merge path files into Table 1 conditions.
//
// CLI:
//   --path       func-baseline | func-ste | subj-baseline | subj-prolog  (required)
//   --out        <path.jsonl>                                              (required)
//   --no-memory  disable plugin memory for func-ste (Table 2 ablation)
//   --backend    http://localhost:5000
//   --max        N            (default: all)
//   --rate-limit-ms N         (default: 500)
//   --src        <frontend>   (default: ../frontend)
//
// Path mapping:
//   func-baseline  → /command-baseline  on functional dataset (dataset.js)
//   func-ste       → /functional (STE)  on functional dataset
//   subj-baseline  → /command-baseline  on subjective dataset (subjective_dataset.js)
//   subj-prolog    → /command (3-tier)  on subjective dataset
// ─────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');
const { buildContext }                          = require('./eval-loader');
const { SESSIONS }                              = require('./dataset');
const { SUBJECTIVE_SESSIONS }                   = require('./subjective_dataset');
const { scoreCommand, aggregate, attemptsByPosition, extractCalls } = require('./score');
const { scoreSubjective, aggregateSubjective }  = require('./score_subjective');

const PATHS = {
  'func-baseline': { type: 'functional', endpoint: '/command-baseline' },
  'func-ste':      { type: 'functional', endpoint: '/functional'       },
  'subj-baseline': { type: 'subjective', endpoint: '/command-baseline' },
  'subj-logicml':  { type: 'subjective', endpoint: '/command-logicml'  },
  'subj-prolog':   { type: 'subjective', endpoint: '/command'          },
};

// ─── Arg parsing ──────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {
    path:        null,
    out:         null,
    backend:     'http://localhost:5000',
    max:         Infinity,
    rateLimitMs: 500,
    noMemory:    false,
    discovery:   'verbose',
    src:         path.join(__dirname, '..', 'frontend'),
    verbose:     false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], next = argv[i + 1];
    if      (a === '--path')          { args.path        = next;           i++; }
    else if (a === '--out')           { args.out         = next;           i++; }
    else if (a === '--backend')       { args.backend     = next;           i++; }
    else if (a === '--max')           { args.max         = parseInt(next); i++; }
    else if (a === '--rate-limit-ms') { args.rateLimitMs = parseInt(next); i++; }
    else if (a === '--no-memory')     { args.noMemory    = true;                }
    else if (a === '--discovery')     { args.discovery   = next;           i++; }
    else if (a === '--src')           { args.src         = next;           i++; }
    else if (a === '--verbose')       { args.verbose     = true;                }
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else { console.error(`Unknown flag: ${a}`); printHelp(); process.exit(1); }
  }
  if (!args.path || !PATHS[args.path]) {
    console.error('--path must be one of: ' + Object.keys(PATHS).join(' | '));
    printHelp(); process.exit(1);
  }
  if (!args.out) { console.error('--out is required'); process.exit(1); }
  return args;
}

function printHelp() {
  console.log(`
Usage: node run_path.js --path <path> --out <file.jsonl>
                         [--no-memory] [--backend http://localhost:5000]
                         [--max N] [--rate-limit-ms N] [--src <dir>]

Paths:
  func-baseline  /command-baseline  on functional dataset (100 commands)
  func-ste       /functional (STE)  on functional dataset
  subj-baseline  /command-baseline  on subjective dataset (100 commands)
  subj-logicml   /command-logicml   on subjective dataset (Logic-LM baseline)
  subj-prolog    /command (3-tier)  on subjective dataset

--no-memory  disables plugin memory for func-ste (functional ablation)

Backend must be running: cd backend && python api/server.py
`);
}

// ─── HTTP helpers ─────────────────────────────────────────────────────────────

async function backendPost(url, body) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ─── Functional runners ───────────────────────────────────────────────────────

async function runFunctionalSte(cmd, backendUrl, handles, verbose = false) {
  const MAX_ATTEMPTS = 3;
  let attempt = 0, executionError = null, previousCalls = null, lastCode = '';

  while (attempt < MAX_ATTEMPTS) {
    const body = { text: cmd, state: {}, attempt, plugin_memory: handles.pluginMemory.data || {} };
    if (executionError && previousCalls) {
      body.execution_error = executionError;
      body.previous_calls  = previousCalls;
    }

    if (verbose) {
      console.log(`\n  [att${attempt}] MEMORY: ${JSON.stringify(handles.pluginMemory.data)}`);
    }

    let data;
    try {
      data = await backendPost(backendUrl + '/functional', body);
    } catch (err) {
      return { ok: false, code: lastCode, attempts: attempt + 1, error: 'network: ' + err.message };
    }
    if (data.status !== 'ok' || !data.calls?.length) {
      return { ok: false, code: lastCode, attempts: attempt + 1, error: data.message || 'backend failed' };
    }

    if (verbose) {
      console.log(`  [att${attempt}] LLM → ${data.calls.join(' | ')}`);
    }

    lastCode = handles.sanitizeCode(data.calls.join('\n'));
    const execResult = handles.executeCode(lastCode);
    if (execResult.ok) return { ok: true, code: lastCode, attempts: attempt + 1, error: null };

    const execError = execResult.error || 'execution failed';
    if (verbose) {
      console.log(`  [att${attempt}] EXEC ERROR: ${execError}`);
    }

    handles.pluginMemory.harvestSchemaFromError?.(execError);
    const badParam = execError.match(/Unknown parameter '([^']+)'/);
    if (badParam) {
      const pluginName = handles.pluginMemory.extractPluginFromError?.(execError);
      if (pluginName) handles.pluginMemory.recordFailure(pluginName, badParam[1], 'not a valid parameter');
    }
    previousCalls  = data.calls;
    executionError = execError;
    attempt++;
  }
  return { ok: false, code: lastCode, attempts: attempt, error: 'max retries exceeded' };
}

async function runFunctionalBaseline(cmd, backendUrl, handles) {
  try {
    const data = await backendPost(backendUrl + '/command-baseline', { text: cmd, state: {} });
    if (data.status !== 'ok' || !data.calls?.length)
      return { ok: false, code: '', attempts: 1, error: data.message || 'backend failed' };
    const code = handles.sanitizeCode((data.calls || []).join('\n'));
    const execResult = handles.executeCode(code);
    return { ok: execResult.ok, code, attempts: 1, error: execResult.error || null };
  } catch (err) {
    return { ok: false, code: '', attempts: 1, error: 'network: ' + err.message };
  }
}

// ─── Subjective runner ────────────────────────────────────────────────────────

async function runSubjective(cmd, endpoint, backendUrl) {
  try {
    return await backendPost(backendUrl + endpoint, { text: cmd, state: {} });
  } catch (err) {
    return { status: 'failed', calls: [], tier: null };
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args       = parseArgs(process.argv);
  const pathConfig = PATHS[args.path];

  try {
    const resp = await fetch(args.backend + '/health');
    if (!resp.ok) throw new Error();
  } catch {
    console.error(`Backend not reachable at ${args.backend}`);
    console.error('Start it: cd backend && python api/server.py');
    process.exit(1);
  }

  console.log(`─── ${args.path} → ${pathConfig.endpoint} ───`);
  console.log(`Output: ${args.out}\n`);

  const handles = buildContext({ srcDir: args.src, discoveryMode: args.discovery, memoryEnabled: !args.noMemory });
  fs.writeFileSync(args.out, '');
  const write = obj => fs.appendFileSync(args.out, JSON.stringify(obj) + '\n');

  write({ type: 'meta', path: args.path, endpoint: pathConfig.endpoint,
          memory: args.noMemory ? 'off' : 'on', discovery: args.discovery,
          timestamp: new Date().toISOString() });

  const results = [];
  let count = 0;

  if (pathConfig.type === 'functional') {
    for (let s = 0; s < SESSIONS.length && count < args.max; s++) {
      handles._resetState();
      for (let p = 0; p < SESSIONS[s].length && count < args.max; p++) {
        const gt     = SESSIONS[s][p];
        const tStart = Date.now();

        if (args.verbose) process.stdout.write(`\n▶ ${gt.cmd}\n`);
        const run = args.path === 'func-ste'
          ? await runFunctionalSte(gt.cmd, args.backend, handles, args.verbose)
          : await runFunctionalBaseline(gt.cmd, args.backend, handles);

        const scored      = scoreCommand(run, gt);
        scored.session    = s;
        scored.position   = p;
        scored.elapsedMs  = Date.now() - tStart;

        results.push(scored);
        write({ type: 'result', ...scored });

        process.stdout.write(
          `  S${s+1}P${p+1}: ${scored.ok ? '✓' : '✗'} ${scored.attempts}att ` +
          `J=${scored.sigJaccard.toFixed(2)} | ${gt.cmd}\n`
        );

        count++;
        if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
      }
    }
    write({ type: 'summary', aggregate: aggregate(results), byPosition: attemptsByPosition(results) });

  } else {
    for (let s = 0; s < SUBJECTIVE_SESSIONS.length && count < args.max; s++) {
      for (let p = 0; p < SUBJECTIVE_SESSIONS[s].length && count < args.max; p++) {
        const gt     = SUBJECTIVE_SESSIONS[s][p];
        const tStart = Date.now();

        const resp    = await runSubjective(gt.cmd, pathConfig.endpoint, args.backend);
        const scored  = scoreSubjective(resp, gt);
        scored.session   = s;
        scored.position  = p;
        scored.elapsedMs = Date.now() - tStart;

        results.push(scored);
        write({ type: 'result', ...scored });

        process.stdout.write(
          `  S${s+1}P${p+1}: ${scored.ok ? '✓' : '✗'} tier=${scored.tier ?? '-'} ` +
          `cov=${scored.pluginCoverage.toFixed(2)} dir=${scored.pluginDirAcc?.toFixed(2) ?? '-'} ` +
          `${scored.socialfx ? '[SFX]' : '     '} | ${gt.cmd}\n`
        );

        count++;
        if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
      }
    }
    write({ type: 'summary', aggregate: aggregateSubjective(results) });
  }

  console.log(`\nDone: ${count} commands → ${args.out}`);
}

main().catch(err => { console.error(err); process.exit(1); });
