#!/usr/bin/env node
// ─────────────────────────────────────────────
// compare_table2.js — Table 2: plugin-memory ablation on functional dataset.
//
// Usage:
//   node compare_table2.js <results-dir>
//
// Expects in <results-dir>:
//   func_baseline.jsonl      (LLM-only baseline, from Table 1 run)
//   func_ste.jsonl           (STE + memory:on,  from Table 1 run)
//   func_ste_no_memory.jsonl (STE + memory:off, extra run)
//
// All three are run_path.js format (summary.aggregate + byPosition).
// ─────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');
const { aggregate, attemptsByPosition } = require('./score');

function pad(s, n)  { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function padR(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }
function fmt(x, d = 2) {
  if (x === null || x === undefined) return 'n/a';
  return typeof x === 'number' ? x.toFixed(d) : String(x);
}
function pct(x, d = 1) {
  if (x === null || x === undefined) return 'n/a';
  return (x * 100).toFixed(d) + '%';
}

function loadPath(filepath) {
  if (!fs.existsSync(filepath)) return null;
  const lines = fs.readFileSync(filepath, 'utf8').trim().split('\n').filter(Boolean);
  const meta    = JSON.parse(lines[0]);
  const last    = JSON.parse(lines[lines.length - 1]);
  const results = lines.slice(1, -1)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(l => l?.type === 'result');
  const agg = last.aggregate || aggregate(results);
  const byPos = last.byPosition || attemptsByPosition(results);
  return { meta, agg, byPos, results };
}

function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: node compare_table2.js <results-dir>');
    process.exit(1);
  }

  const files = {
    baseline:  loadPath(path.join(dir, 'func_baseline.jsonl')),
    memOn:     loadPath(path.join(dir, 'func_ste.jsonl')),
    memOff:    loadPath(path.join(dir, 'func_ste_no_memory.jsonl')),
  };

  const rows = [
    { label: 'LLM baseline       ', data: files.baseline },
    { label: 'STE  memory:on     ', data: files.memOn    },
    { label: 'STE  memory:off    ', data: files.memOff   },
  ];

  // ─── TABLE 2 ──────────────────────────────────────────────────────────────
  console.log('\n─── TABLE 2: PLUGIN-MEMORY ABLATION ───\n');

  const hdr = [
    pad('Condition',       20),
    padR('Succ%',   7),
    padR('Jacc',    7),
    padR('Exact%',  8),
    padR('AvgAtt',  8),
    padR('ValDir',  8),
  ].join('  ');

  console.log(hdr);
  console.log('─'.repeat(hdr.length));

  for (const { label, data } of rows) {
    const a = data?.agg;
    const row = [
      pad(label, 20),
      padR(a ? pct(a.successRate) : 'n/a',        7),
      padR(a ? fmt(a.avgSigJaccard, 3) : 'n/a',   7),
      padR(a ? pct(a.sigExactRate) : 'n/a',        8),
      padR(a ? fmt(a.avgAttempts,  2) : 'n/a',     8),
      padR(a ? fmt(a.avgValueDir,  3) : 'n/a',     8),
    ].join('  ');
    console.log(row);
  }

  // ─── ATTEMPTS BY SESSION POSITION ─────────────────────────────────────────
  console.log('\n─── ATTEMPTS BY POSITION WITHIN SESSION ───\n');

  const maxPos = Math.max(
    ...[files.memOn, files.memOff].filter(Boolean)
      .flatMap(f => f.byPos.map(p => p.position))
  );

  const header2 = 'Position  ' +
    pad('STE mem:on', 13) + pad('STE mem:off', 13);
  console.log(header2);
  console.log('─'.repeat(header2.length));

  for (let p = 0; p <= maxPos; p++) {
    const onEntry  = files.memOn?.byPos.find(x => x.position === p);
    const offEntry = files.memOff?.byPos.find(x => x.position === p);
    console.log(
      `  pos ${p}:    ` +
      pad(onEntry  ? fmt(onEntry.avgAttempts,  2) : 'n/a', 13) +
      pad(offEntry ? fmt(offEntry.avgAttempts, 2) : 'n/a', 13)
    );
  }

  // ─── KEY COMPARISONS ──────────────────────────────────────────────────────
  console.log('\n─── KEY COMPARISONS ───\n');

  const on  = files.memOn?.agg;
  const off = files.memOff?.agg;
  const bl  = files.baseline?.agg;

  if (on && off) {
    const d = on.avgAttempts - off.avgAttempts;
    console.log(`  Memory benefit (mem:on vs mem:off) avg attempts: ${d > 0 ? '' : '+'}${(-d).toFixed(2)} fewer attempts with memory`);
    const jd = on.avgSigJaccard - off.avgSigJaccard;
    console.log(`  Memory benefit (mem:on vs mem:off) Jaccard:      ${jd >= 0 ? '+' : ''}${(jd).toFixed(3)}`);
  }
  if (on && bl) {
    const d = on.successRate - bl.successRate;
    console.log(`  STE vs baseline success rate:                     ${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}%`);
    const jd = on.avgSigJaccard - bl.avgSigJaccard;
    console.log(`  STE vs baseline Jaccard:                          ${jd >= 0 ? '+' : ''}${jd.toFixed(3)}`);
  }

  console.log('');
}

main();
