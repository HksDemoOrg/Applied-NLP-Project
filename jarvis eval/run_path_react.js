#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// run_path_react.js — eval runner for the ReAct STE path (/functional-react).
//
// Parallel to run_path.js but uses prior_trace (full Thought→Action→Observation
// chain) instead of execution_error + previous_calls. Stores thought strings
// in the JSONL output for error taxonomy analysis.
//
// CLI:
//   --out        <path.jsonl>           (required)
//   --backend    http://localhost:5000
//   --max        N                      (default: all)
//   --rate-limit-ms N                   (default: 500)
//   --no-memory                         disable plugin memory
//   --discovery  verbose|sparse         (default: verbose)
//   --src        <frontend dir>
// ─────────────────────────────────────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');
const { buildContext }                          = require('./eval-loader');
const { SESSIONS }                              = require('./dataset');
const { scoreCommand, aggregate, attemptsByPosition } = require('./score');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function backendPost(url, body) {
  const resp = await fetch(url, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

// ─── ReAct runner ─────────────────────────────────────────────────────────────
// Maintains prior_trace across attempts so the LLM sees the full
// Thought→Action→Observation history at each step (Yao et al. 2023).

async function runFunctionalReact(cmd, backendUrl, handles) {
  const MAX_ATTEMPTS = 3;
  let attempt = 0, lastCode = '';
  const priorTrace = [];

  while (attempt < MAX_ATTEMPTS) {
    const body = {
      text:          cmd,
      state:         {},
      attempt,
      prior_trace:   priorTrace,
      plugin_memory: handles.pluginMemory.data || {},
    };

    let data;
    try {
      data = await backendPost(backendUrl + '/functional-react', body);
    } catch (err) {
      return { ok: false, code: lastCode, attempts: attempt + 1,
               error: 'network: ' + err.message, trace: priorTrace };
    }

    if (data.status !== 'ok' || !data.calls?.length) {
      return { ok: false, code: lastCode, attempts: attempt + 1,
               error: data.message || 'backend failed', trace: priorTrace };
    }

    lastCode = handles.sanitizeCode(data.calls.join('\n'));
    const execResult = handles.executeCode(lastCode);

    // Record this step in the chain (thought + action + observation)
    priorTrace.push({
      thought:     data.thought || '',
      calls:       data.calls,
      observation: execResult.ok ? 'Success' : (execResult.error || 'execution failed'),
    });

    if (execResult.ok) {
      const execError = execResult.error;
      if (execError) {
        handles.pluginMemory.harvestSchemaFromError?.(execError);
        const badParam = execError.match(/Unknown parameter '([^']+)'/);
        if (badParam) {
          const pluginName = handles.pluginMemory.extractPluginFromError?.(execError);
          if (pluginName) handles.pluginMemory.recordFailure(pluginName, badParam[1], 'not a valid parameter');
        }
      }
      return { ok: true, code: lastCode, attempts: attempt + 1, error: null, trace: priorTrace };
    }

    // Update plugin memory on failure
    const execError = execResult.error || 'execution failed';
    handles.pluginMemory.harvestSchemaFromError?.(execError);
    const badParam = execError.match(/Unknown parameter '([^']+)'/);
    if (badParam) {
      const pluginName = handles.pluginMemory.extractPluginFromError?.(execError);
      if (pluginName) handles.pluginMemory.recordFailure(pluginName, badParam[1], 'not a valid parameter');
    }

    attempt++;
  }
  return { ok: false, code: lastCode, attempts: attempt,
           error: 'max retries exceeded', trace: priorTrace };
}

// ─── Arg parsing ──────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {
    out:         null,
    backend:     'http://localhost:5000',
    max:         Infinity,
    rateLimitMs: 500,
    noMemory:    false,
    discovery:   'verbose',
    src:         path.join(__dirname, '..', 'frontend'),
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], next = argv[i + 1];
    if      (a === '--out')           { args.out         = next;           i++; }
    else if (a === '--backend')       { args.backend     = next;           i++; }
    else if (a === '--max')           { args.max         = parseInt(next); i++; }
    else if (a === '--rate-limit-ms') { args.rateLimitMs = parseInt(next); i++; }
    else if (a === '--no-memory')     { args.noMemory    = true;                }
    else if (a === '--discovery')     { args.discovery   = next;           i++; }
    else if (a === '--src')           { args.src         = next;           i++; }
    else { console.error(`Unknown flag: ${a}`); process.exit(1); }
  }
  if (!args.out) { console.error('--out is required'); process.exit(1); }
  return args;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);

  try {
    const resp = await fetch(args.backend + '/health');
    if (!resp.ok) throw new Error();
  } catch {
    console.error(`Backend not reachable at ${args.backend}`);
    console.error('Start it: cd backend && python api/ste_react.py');
    process.exit(1);
  }

  // Verify /functional-react exists — only present when ste_react.py is running
  try {
    const probe = await fetch(args.backend + '/functional-react', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '__probe__', state: {}, attempt: 99, max_retries: 0 }),
    });
    const data = await probe.json();
    if (data.message?.includes('404') || probe.status === 404)
      throw new Error('404');
  } catch (err) {
    if (err.message === '404') {
      console.error('ERROR: /functional-react not found.');
      console.error('Make sure you started ste_react.py, not server.py:');
      console.error('  cd backend && python api/ste_react.py');
      process.exit(1);
    }
    // non-404 errors are fine (e.g. max_retries exceeded is expected from the probe)
  }

  // Warn if output path looks like the exploration data folder
  if (args.out.includes('exploration')) {
    console.warn('WARNING: output path contains "exploration" — this is an eval result,');
    console.warn('         not exploration data. Consider: results/react_<timestamp>/func_ste_react.jsonl');
  }

  // Create output directory if needed
  const outDir = path.dirname(args.out);
  if (outDir) fs.mkdirSync(outDir, { recursive: true });

  console.log(`─── func-ste-react → /functional-react ───`);
  console.log(`Output: ${args.out}\n`);

  const handles = buildContext({
    srcDir:        args.src,
    discoveryMode: args.discovery,
    memoryEnabled: !args.noMemory,
  });

  fs.writeFileSync(args.out, '');
  const write = obj => fs.appendFileSync(args.out, JSON.stringify(obj) + '\n');

  write({
    type: 'meta', path: 'func-ste-react', endpoint: '/functional-react',
    memory: args.noMemory ? 'off' : 'on', discovery: args.discovery,
    timestamp: new Date().toISOString(),
  });

  const results = [];
  let count = 0;

  for (let s = 0; s < SESSIONS.length && count < args.max; s++) {
    handles._resetState();
    for (let p = 0; p < SESSIONS[s].length && count < args.max; p++) {
      const gt     = SESSIONS[s][p];
      const tStart = Date.now();

      const run     = await runFunctionalReact(gt.cmd, args.backend, handles);
      const scored  = scoreCommand(run, gt);
      scored.session   = s;
      scored.position  = p;
      scored.elapsedMs = Date.now() - tStart;
      scored.trace     = run.trace || [];   // thought chains stored for analysis

      results.push(scored);
      write({ type: 'result', ...scored });

      process.stdout.write(
        `  S${s+1}P${p+1}: ${scored.ok ? '✓' : '✗'} ${scored.attempts}att ` +
        `J=${scored.sigJaccard.toFixed(2)} | ${gt.cmd}\n`
      );
      if (run.trace?.length) {
        for (const step of run.trace) {
          if (step.thought)
            process.stdout.write(`    💭 ${step.thought}\n`);
        }
      }

      count++;
      if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
    }
  }

  write({ type: 'summary', aggregate: aggregate(results), byPosition: attemptsByPosition(results) });
  console.log(`\nDone: ${count} commands → ${args.out}`);
}

main().catch(err => { console.error(err); process.exit(1); });
