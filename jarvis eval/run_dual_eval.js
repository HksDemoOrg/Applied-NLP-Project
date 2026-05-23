#!/usr/bin/env node
// ─────────────────────────────────────────────
// run_dual_eval.js — Table 1 runner
//
// Hits the Flask backend for both functional (100 commands) and subjective
// (100 commands) paths. Backend must be running: cd backend && python api/server.py
//
// CLI:
//   --condition  a|b|c|d             (required)
//   --out        <path>              (required — JSONL output path)
//   --backend    <url>               (default: http://localhost:5000)
//   --max-functional N               (default: all 100)
//   --max-subjective N               (default: all 100)
//   --rate-limit-ms  N               (default: 500)
//   --src        <path>              (default: ../frontend)
//
// Conditions (Table 1):
//   a  functional=baseline   subjective=baseline
//   b  functional=ste        subjective=baseline
//   c  functional=baseline   subjective=logic_lm
//   d  functional=ste        subjective=logic_lm
// ─────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');
const { buildContext }                        = require('./eval-loader');
const { SESSIONS }                            = require('./dataset');
const { SUBJECTIVE_SESSIONS }                 = require('./subjective_dataset');
const { scoreCommand, aggregate, attemptsByPosition } = require('./score');
const { scoreSubjective, aggregateSubjective }        = require('./score_subjective');

// ─── Condition routing ────────────────────────────────────────────────────

const CONDITION_PATHS = {
  a: { func: '/command-baseline', subj: '/command-baseline' },
  b: { func: '/functional',       subj: '/command-baseline' },
  c: { func: '/command-baseline', subj: '/command'          },
  d: { func: '/functional',       subj: '/command'          },
};

// ─── Arg parsing ──────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {
    condition:    null,
    out:          null,
    backend:      'http://localhost:5000',
    maxFunctional: Infinity,
    maxSubjective: Infinity,
    rateLimitMs:  500,
    src:          path.join(__dirname, '..', 'frontend'),
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], next = argv[i + 1];
    if      (a === '--condition')       { args.condition      = next;           i++; }
    else if (a === '--out')             { args.out            = next;           i++; }
    else if (a === '--backend')         { args.backend        = next;           i++; }
    else if (a === '--max-functional')  { args.maxFunctional  = parseInt(next); i++; }
    else if (a === '--max-subjective')  { args.maxSubjective  = parseInt(next); i++; }
    else if (a === '--rate-limit-ms')   { args.rateLimitMs    = parseInt(next); i++; }
    else if (a === '--src')             { args.src            = next;           i++; }
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else { console.error(`Unknown flag: ${a}`); printHelp(); process.exit(1); }
  }
  if (!args.condition || !CONDITION_PATHS[args.condition]) {
    console.error('--condition a|b|c|d is required'); printHelp(); process.exit(1);
  }
  if (!args.out) { console.error('--out is required'); process.exit(1); }
  return args;
}

function printHelp() {
  console.log(`
Usage: node run_dual_eval.js --condition a|b|c|d --out <path.jsonl>
                              [--backend http://localhost:5000]
                              [--max-functional N] [--max-subjective N]
                              [--rate-limit-ms N] [--src <frontend-path>]

Conditions (Table 1 — 4 ablation cells):
  a  functional=baseline   subjective=baseline          (LLM only, no STE, no Prolog)
  b  functional=ste        subjective=baseline          (STE on func, LLM only on subj)
  c  functional=baseline   subjective=logic_lm          (LLM only on func, Tier1/2/3 on subj)
  d  functional=ste        subjective=logic_lm          (full pipeline on both)

Backend must be running: cd backend && python api/server.py
`);
}

// ─── HTTP helper ──────────────────────────────────────────────────────────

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

// ─── Functional runners ───────────────────────────────────────────────────

// STE loop: calls /functional up to 3 times with error feedback.
// Uses handles.executeCode to actually run the calls (catches param errors)
// and handles.pluginMemory.data for in-session memory context.
async function runFunctionalSte(cmd, backendUrl, handles) {
  const MAX_ATTEMPTS = 3;
  let attempt = 0;
  let executionError = null;
  let previousCalls  = null;
  let lastCode       = '';

  while (attempt < MAX_ATTEMPTS) {
    const body = {
      text:          cmd,
      state:         {},
      attempt,
      plugin_memory: handles.pluginMemory.data || {},
    };
    if (executionError && previousCalls) {
      body.execution_error = executionError;
      body.previous_calls  = previousCalls;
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

    lastCode = data.calls.join('\n');
    const execResult = handles.executeCode(lastCode);
    if (execResult.ok) {
      return { ok: true, code: lastCode, attempts: attempt + 1, error: null };
    }

    previousCalls  = data.calls;
    executionError = execResult.error || 'execution failed';
    attempt++;
  }

  return { ok: false, code: lastCode, attempts: attempt, error: 'max retries exceeded' };
}

// One-shot call: no retry, no memory, no error feedback.
async function runFunctionalBaseline(cmd, backendUrl) {
  try {
    const data = await backendPost(backendUrl + '/command-baseline', { text: cmd, state: {} });
    const code = (data.calls || []).join('\n');
    return {
      ok:       data.status === 'ok' && (data.calls?.length > 0),
      code,
      attempts: 1,
      error:    data.status !== 'ok' ? (data.message || 'backend failed') : null,
    };
  } catch (err) {
    return { ok: false, code: '', attempts: 1, error: 'network: ' + err.message };
  }
}

// ─── Subjective runner ────────────────────────────────────────────────────

// Single POST — subjective commands don't retry (Prolog solver is deterministic).
async function runSubjective(cmd, endpoint, backendUrl) {
  try {
    return await backendPost(backendUrl + endpoint, { text: cmd, state: {} });
  } catch (err) {
    return { status: 'failed', calls: [], attempt: 1, tier: null };
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────

async function main() {
  const args  = parseArgs(process.argv);
  const paths = CONDITION_PATHS[args.condition];

  // Health check
  try {
    const resp = await fetch(args.backend + '/health');
    if (!resp.ok) throw new Error();
  } catch {
    console.error(`Backend not reachable at ${args.backend}`);
    console.error('Start it: cd backend && python api/server.py');
    process.exit(1);
  }

  console.log('─── Jarvis Dual Eval (Table 1) ───');
  console.log(`Condition:   ${args.condition}`);
  console.log(`  Functional → ${paths.func}`);
  console.log(`  Subjective → ${paths.subj}`);
  console.log(`Backend:     ${args.backend}`);
  console.log(`Output:      ${args.out}`);
  console.log('');

  // Eval sandbox — needed for functional call execution (STE error feedback loop)
  const handles = buildContext({ srcDir: args.src, discoveryMode: 'verbose', memoryEnabled: true });

  // Open output file (truncate if exists)
  fs.writeFileSync(args.out, '');
  const write = obj => fs.appendFileSync(args.out, JSON.stringify(obj) + '\n');

  write({
    type:           'meta',
    condition:      args.condition,
    functionalPath: paths.func,
    subjectivePath: paths.subj,
    backend:        args.backend,
    timestamp:      new Date().toISOString(),
    dataset: {
      functional: Math.min(args.maxFunctional, SESSIONS.length * SESSIONS[0].length),
      subjective: Math.min(args.maxSubjective, SUBJECTIVE_SESSIONS.length * SUBJECTIVE_SESSIONS[0].length),
    },
  });

  // ── Functional commands ─────────────────────────────────────────────────
  console.log(`─── Functional (${paths.func}) ───`);
  const funcResults = [];
  let funcCount = 0;

  for (let s = 0; s < SESSIONS.length && funcCount < args.maxFunctional; s++) {
    handles._resetState(); // memory boundary = session boundary
    for (let p = 0; p < SESSIONS[s].length && funcCount < args.maxFunctional; p++) {
      const gt     = SESSIONS[s][p];
      const tStart = Date.now();

      const runResult = paths.func === '/functional'
        ? await runFunctionalSte(gt.cmd, args.backend, handles)
        : await runFunctionalBaseline(gt.cmd, args.backend);

      const scored        = scoreCommand(runResult, gt);
      scored.session      = s;
      scored.position     = p;
      scored.elapsedMs    = Date.now() - tStart;
      scored.commandType  = 'functional';
      scored.path         = paths.func;

      funcResults.push(scored);
      write({ type: 'result', ...scored });

      process.stdout.write(
        `  S${s+1}P${p+1}: ${scored.ok ? '✓' : '✗'} ${scored.attempts}att ` +
        `J=${scored.sigJaccard.toFixed(2)} | ${gt.cmd}\n`
      );

      funcCount++;
      if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
    }
  }

  // ── Subjective commands ─────────────────────────────────────────────────
  console.log(`\n─── Subjective (${paths.subj}) ───`);
  const subjResults = [];
  let subjCount = 0;

  for (let s = 0; s < SUBJECTIVE_SESSIONS.length && subjCount < args.maxSubjective; s++) {
    for (let p = 0; p < SUBJECTIVE_SESSIONS[s].length && subjCount < args.maxSubjective; p++) {
      const gt     = SUBJECTIVE_SESSIONS[s][p];
      const tStart = Date.now();

      const backendResp   = await runSubjective(gt.cmd, paths.subj, args.backend);
      const scored        = scoreSubjective(backendResp, gt);
      scored.session      = s;
      scored.position     = p;
      scored.elapsedMs    = Date.now() - tStart;
      scored.commandType  = 'subjective';
      scored.path         = paths.subj;

      subjResults.push(scored);
      write({ type: 'result', ...scored });

      process.stdout.write(
        `  S${s+1}P${p+1}: ${scored.ok ? '✓' : '✗'} tier=${scored.tier ?? '-'} ` +
        `cov=${scored.pluginCoverage.toFixed(2)} dir=${scored.pluginDirAcc?.toFixed(2) ?? '-'} ` +
        `${scored.socialfx ? '[SFX]' : '     '} | ${gt.cmd}\n`
      );

      subjCount++;
      if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
    }
  }

  // ── Summary ─────────────────────────────────────────────────────────────
  const funcAgg = {
    overall:    aggregate(funcResults),
    byPosition: attemptsByPosition(funcResults),
  };
  const subjAgg = aggregateSubjective(subjResults);

  write({ type: 'summary', functional: funcAgg, subjective: subjAgg });

  console.log('\n─── Summary ───');
  console.log(`Functional (${paths.func}):`);
  console.log(`  Commands:         ${funcResults.length}`);
  console.log(`  Success rate:     ${(funcAgg.overall.successRate * 100).toFixed(1)}%`);
  console.log(`  Avg sig Jaccard:  ${funcAgg.overall.avgSigJaccard.toFixed(3)}`);
  console.log(`  Avg attempts:     ${funcAgg.overall.avgAttempts.toFixed(2)}`);
  console.log(`  Sig exact rate:   ${(funcAgg.overall.sigExactRate * 100).toFixed(1)}%`);

  console.log(`\nSubjective (${paths.subj}):`);
  console.log(`  Commands:         ${subjResults.length}`);
  const sa = subjAgg.all;
  console.log(`  Plugin coverage:  ${sa.pluginCoverage.toFixed(3)}`);
  console.log(`  Direction acc:    ${sa.pluginDirAcc.toFixed(3)}`);
  console.log(`  Param Jaccard:    ${sa.paramJaccard.toFixed(3)}`);
  console.log(`  Type Jaccard:     ${sa.typeJaccard.toFixed(3)}`);
  const sfx = subjAgg.socialfx;
  if (sfx) {
    console.log(`  [SocialFX] n=${sfx.n}: cov=${sfx.pluginCoverage.toFixed(3)} dir=${sfx.pluginDirAcc.toFixed(3)}`);
  }
  const nsfx = subjAgg.nonSocialfx;
  if (nsfx) {
    console.log(`  [non-SFX]  n=${nsfx.n}: cov=${nsfx.pluginCoverage.toFixed(3)} dir=${nsfx.pluginDirAcc.toFixed(3)}`);
  }
  console.log(`  Tier breakdown:  `, sa.tierBreakdown);

  console.log(`\nResults written to: ${args.out}`);
}

main().catch(err => { console.error(err); process.exit(1); });
