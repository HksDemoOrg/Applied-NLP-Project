#!/usr/bin/env node
// ─────────────────────────────────────────────
// run_eval.js — main eval runner
//
// Runs ONE condition end-to-end and writes JSONL of per-command results plus
// a summary JSON. Use run_all.sh (or your own loop) to run all five.
//
// CLI:
//   --condition  ste | baseline   (default: ste)
//   --discovery  verbose | sparse (default: verbose; only meaningful for STE)
//   --memory     on | off         (default: on; ignored for baseline)
//   --out        <path>           (required — JSONL output path)
//   --max-sessions N              (default: all sessions in dataset.js)
//   --rate-limit-ms N             (default: 250 — sleep between commands)
//   --src        <path>           (default: ./src — production JS source dir)
//
// Reads GEMINI_API_KEY from env.
// ─────────────────────────────────────────────

const fs = require('fs');
const path = require('path');
const { buildContext } = require('./eval-loader');
const { SESSIONS } = require('./dataset');
const { scoreCommand, aggregate, attemptsByPosition } = require('./score');

// ---- arg parsing ----
function parseArgs(argv) {
  const args = {
    condition: 'ste',
    discovery: 'verbose',
    memory: 'on',
    out: null,
    maxSessions: SESSIONS.length,
    rateLimitMs: 250,
    src: path.join(__dirname, '..', 'frontend'),
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--condition')          { args.condition    = next; i++; }
    else if (a === '--discovery')     { args.discovery    = next; i++; }
    else if (a === '--memory')        { args.memory       = next; i++; }
    else if (a === '--out')           { args.out          = next; i++; }
    else if (a === '--max-sessions')  { args.maxSessions  = parseInt(next); i++; }
    else if (a === '--rate-limit-ms') { args.rateLimitMs  = parseInt(next); i++; }
    else if (a === '--src')           { args.src          = next; i++; }
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else { console.error(`Unknown flag: ${a}`); printHelp(); process.exit(1); }
  }
  if (!args.out) { console.error('--out is required'); process.exit(1); }
  if (!process.env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY env var is required');
    process.exit(1);
  }
  if (!['ste', 'baseline'].includes(args.condition)) {
    console.error(`--condition must be ste|baseline`); process.exit(1);
  }
  if (!['verbose', 'sparse'].includes(args.discovery)) {
    console.error(`--discovery must be verbose|sparse`); process.exit(1);
  }
  if (!['on', 'off'].includes(args.memory)) {
    console.error(`--memory must be on|off`); process.exit(1);
  }
  return args;
}

function printHelp() {
  console.log(`Usage: node run_eval.js --condition ste|baseline [--discovery verbose|sparse]
                    [--memory on|off] --out <path>
                    [--max-sessions N] [--rate-limit-ms N] [--src <path>]

Conditions:
  1. STE  + verbose + memory:on    --condition ste --discovery verbose --memory on
  2. STE  + verbose + memory:off   --condition ste --discovery verbose --memory off
  3. STE  + sparse  + memory:on    --condition ste --discovery sparse  --memory on
  4. STE  + sparse  + memory:off   --condition ste --discovery sparse  --memory off
  5. LLM-only baseline             --condition baseline
`);
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function runOneSession(handles, sessionCmds, sessionIdx, args) {
  // Reset everything: project state, plugin instances, plugin memory.
  // Memory boundary = session boundary. This is the design knob.
  handles._resetState();

  const results = [];
  for (let pos = 0; pos < sessionCmds.length; pos++) {
    const gt = sessionCmds[pos];
    const tStart = Date.now();
    let runResult;

    try {
      if (args.condition === 'baseline') {
        runResult = await handles.runBaselineCommand(gt.cmd);
      } else {
        await handles.processFunctionalCmd(gt.cmd);
        const trace = handles.lastSteTrace;
        if (!trace || !trace.attempts || trace.attempts.length === 0) {
          runResult = { ok: false, error: 'no trace', code: '', attempts: 1 };
        } else {
          const lastAttempt = trace.attempts[trace.attempts.length - 1];
          // Find the LAST attempt that succeeded (if any)
          const succeededAttempt = trace.attempts.find(a => a.ok);
          const finalCode = (succeededAttempt || lastAttempt).code || '';
          runResult = {
            ok: !!succeededAttempt,
            error: succeededAttempt ? null : (lastAttempt.error || 'unknown'),
            code: finalCode,
            attempts: trace.attempts.length,
          };
        }
      }
    } catch (err) {
      runResult = { ok: false, error: 'runner: ' + err.message, code: '', attempts: 1 };
    }

    const elapsed = Date.now() - tStart;
    const scored = scoreCommand(runResult, gt);
    scored.session = sessionIdx;
    scored.position = pos;
    scored.elapsedMs = elapsed;

    results.push(scored);
    process.stdout.write(`  S${sessionIdx} P${pos}: ${scored.ok ? '✓' : '✗'} ${scored.attempts}att ` +
                         `J=${scored.sigJaccard.toFixed(2)} val=${scored.valueExact.toFixed(2)} | ${gt.cmd}\n`);

    if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
  }
  return results;
}

async function main() {
  const args = parseArgs(process.argv);

  console.log('─── Jarvis STE Eval ───');
  console.log(`Condition:  ${args.condition}`);
  if (args.condition === 'ste') {
    console.log(`Discovery:  ${args.discovery}`);
    console.log(`Memory:     ${args.memory}`);
  }
  console.log(`Sessions:   ${args.maxSessions} × ${SESSIONS[0].length}`);
  console.log(`Output:     ${args.out}`);
  console.log('');

  // Build the eval context once. Memory toggle applies for all conditions.
  // For baseline we still build with memoryEnabled=false; the baseline path
  // doesn't touch memory anyway, but this keeps the surface clean.
  const handles = buildContext({
    srcDir: args.src,
    discoveryMode: args.discovery,
    memoryEnabled: args.condition === 'baseline' ? false : (args.memory === 'on'),
  });

  // Open output file (truncate)
  fs.writeFileSync(args.out, '');

  // Header line: condition metadata
  const header = {
    type: 'meta',
    condition: args.condition,
    discovery: args.discovery,
    memory: args.memory,
    timestamp: new Date().toISOString(),
    dataset: { sessions: args.maxSessions, commandsPerSession: SESSIONS[0].length },
  };
  fs.appendFileSync(args.out, JSON.stringify(header) + '\n');

  const allResults = [];
  for (let s = 0; s < args.maxSessions; s++) {
    console.log(`Session ${s + 1}/${args.maxSessions}:`);
    const sessionResults = await runOneSession(handles, SESSIONS[s], s, args);
    allResults.push(...sessionResults);
    // Stream out
    for (const r of sessionResults) {
      fs.appendFileSync(args.out, JSON.stringify({ type: 'result', ...r }) + '\n');
    }
  }

  // Summary
  const summary = {
    type: 'summary',
    overall: aggregate(allResults),
    byPosition: attemptsByPosition(allResults),
  };
  fs.appendFileSync(args.out, JSON.stringify(summary) + '\n');

  console.log('\n─── Summary ───');
  console.log(`Success rate:        ${(summary.overall.successRate * 100).toFixed(1)}%`);
  console.log(`Avg attempts:        ${summary.overall.avgAttempts.toFixed(2)}`);
  console.log(`Avg attempts (succ): ${summary.overall.avgAttemptsOnSuccess?.toFixed(2) ?? 'n/a'}`);
  console.log(`Avg sig Jaccard:     ${summary.overall.avgSigJaccard.toFixed(3)}`);
  console.log(`Sig exact rate:      ${(summary.overall.sigExactRate * 100).toFixed(1)}%`);
  console.log(`Avg value exact:     ${summary.overall.avgValueExact.toFixed(3)}`);
  console.log(`Avg value direction: ${summary.overall.avgValueDir.toFixed(3)}`);
  console.log(`Avg value magnitude: ${summary.overall.avgValueMag.toFixed(3)}`);
  console.log('\nAttempts by position within session:');
  for (const p of summary.byPosition) {
    console.log(`  pos ${p.position}: ${p.avgAttempts.toFixed(2)} att (n=${p.n})`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
