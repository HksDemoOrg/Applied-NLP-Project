#!/usr/bin/env node
// ─────────────────────────────────────────────
// compare_results.js — load all 5 condition outputs from a results dir and
// print the headline comparison table the paper needs.
//
// Usage: node compare_results.js results/run-20260501-...
// ─────────────────────────────────────────────

const fs = require('fs');
const path = require('path');

function loadJsonl(filepath) {
  const lines = fs.readFileSync(filepath, 'utf8').split('\n').filter(Boolean);
  const meta = JSON.parse(lines[0]);
  const last = JSON.parse(lines[lines.length - 1]);
  // run_path.js writes summary.aggregate; run_eval.js writes summary.overall
  const isSummary = last.type === 'summary';
  if (!isSummary) return null;  // file still in progress — skip
  const results = lines.slice(1, -1).map(l => JSON.parse(l));
  const summary = { ...last, overall: last.overall ?? last.aggregate };
  return { meta, summary, results };
}

function pad(s, n) { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function padR(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }

function fmt(x, digits = 3) {
  if (x === null || x === undefined) return 'n/a';
  if (typeof x !== 'number') return String(x);
  return x.toFixed(digits);
}

function condLabel(m) {
  if (m.path === 'func-baseline'  || m.condition === 'baseline')    return 'C5 baseline (LLM-only)';
  if (m.path === 'func-ste-icl'   || m.endpoint === '/functional-icl')   return 'C6 STE-ICL';
  if (m.path === 'func-ste-react' || m.endpoint === '/functional-react')  return 'C7 ReAct (no ICL)';
  // func-ste — map disc+mem to C1–C4
  const key = `${m.discovery||'verbose'}-${m.memory||'on'}`;
  return { 'verbose-on': 'C1 STE verbose+mem', 'verbose-off': 'C2 STE verbose',
           'sparse-on':  'C3 STE sparse+mem',  'sparse-off':  'C4 STE sparse' }[key] || 'STE';
}

function shortLabel(m) {
  if (m.path === 'func-baseline'  || m.condition === 'baseline')   return 'C5-base';
  if (m.path === 'func-ste-icl'   || m.endpoint === '/functional-icl')  return 'C6-ICL';
  if (m.path === 'func-ste-react' || m.endpoint === '/functional-react') return 'C7-react';
  const key = `${m.discovery||'v'}-${m.memory||'on'}`;
  return { 'verbose-on': 'C1-v+mem', 'verbose-off': 'C2-v',
           'sparse-on':  'C3-s+mem', 'sparse-off':  'C4-s' }[key] || 'STE';
}

function iclHitRate(results) {
  if (!results?.length) return null;
  const hits = results.filter(r => r.type === 'result' && r.iclSource != null).length;
  const total = results.filter(r => r.type === 'result').length;
  return total > 0 ? hits / total : null;
}

function main() {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: node compare_results.js <results-dir>'); process.exit(1); }

  const files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort();
  if (files.length === 0) { console.error('No .jsonl files in dir'); process.exit(1); }

  const conds = files.map(f => loadJsonl(path.join(dir, f))).filter(Boolean);
  const skipped = files.length - conds.length;
  if (skipped > 0) console.warn(`(skipping ${skipped} incomplete file(s) still in progress)\n`);

  // ── Headline table ────────────────────────────────────────────────────────
  console.log('\n─── HEADLINE TABLE ───\n');
  const header = ['Condition'.padEnd(24), 'Disc.'.padEnd(8), 'Mem'.padEnd(5),
                  'Succ%'.padStart(7), 'AvgAtt'.padStart(8),
                  'Jacc'.padStart(7), 'ExactSig%'.padStart(11), 'ValExact%'.padStart(11)];
  console.log(header.join(' '));
  console.log('-'.repeat(header.join(' ').length));

  for (const c of conds) {
    const m   = c.meta;
    const s   = c.summary.overall;
    const row = [
      pad(condLabel(m), 24),
      pad(m.discovery || '—', 8),
      pad(m.memory    || '—', 5),
      padR(fmt(s.successRate * 100, 1), 7),
      padR(fmt(s.avgAttempts, 2), 8),
      padR(fmt(s.avgSigJaccard, 3), 7),
      padR(fmt(s.sigExactRate * 100, 1), 11),
      padR(fmt(s.avgValueExact * 100, 1), 11),
    ];
    console.log(row.join(' '));
  }

  // ── Per-position attempts ─────────────────────────────────────────────────
  console.log('\n─── ATTEMPTS BY POSITION WITHIN SESSION ───\n');
  console.log('         ' + conds.map(c => pad(shortLabel(c.meta), 12).padStart(12)).join(' '));

  const maxPos = Math.max(...conds.flatMap(c => c.summary.byPosition.map(p => p.position)));
  for (let p = 0; p <= maxPos; p++) {
    const row = [`pos ${p}:`.padEnd(8)];
    for (const c of conds) {
      const entry = c.summary.byPosition.find(x => x.position === p);
      row.push(padR(entry ? fmt(entry.avgAttempts, 2) : '—', 12));
    }
    console.log(row.join(' '));
  }

  // ── Key comparisons ───────────────────────────────────────────────────────
  console.log('\n─── KEY COMPARISONS ───\n');

  const findBy = (path, disc, mem) => conds.find(c => {
    if (path && c.meta.path !== path) return false;
    if (disc && c.meta.discovery !== disc) return false;
    if (mem  && c.meta.memory    !== mem)  return false;
    return true;
  });

  const c1    = findBy('func-ste',      'verbose', 'on');
  const c2    = findBy('func-ste',      'verbose', 'off');
  const c3    = findBy('func-ste',      'sparse',  'on');
  const c4    = findBy('func-ste',      'sparse',  'off');
  const c5    = findBy('func-baseline', null,      null);
  const c6    = conds.find(c => c.meta.path === 'func-ste-icl'   || c.meta.endpoint === '/functional-icl');
  const c7    = conds.find(c => c.meta.path === 'func-ste-react' || c.meta.endpoint === '/functional-react');

  function jacc(c) { return c?.summary.overall.avgSigJaccard; }
  function jdelta(a, b, label) {
    if (!a || !b) return;
    const d = jacc(a) - jacc(b);
    console.log(`  ${label}: ${jacc(a).toFixed(3)} vs ${jacc(b).toFixed(3)} = ${d >= 0 ? '+' : ''}${d.toFixed(3)} Jacc`);
  }

  console.log('  — Memory effect (same verbose discovery) —');
  jdelta(c2, c1, 'C2 vs C1  mem-off vs mem-on');

  console.log('  — Discovery effect (same memory setting) —');
  jdelta(c1, c3, 'C1 vs C3  verbose vs sparse  (mem-on)');
  jdelta(c2, c4, 'C2 vs C4  verbose vs sparse  (mem-off)');

  console.log('  — STE vs baseline —');
  jdelta(c2, c5, 'C2 vs C5  best-STE vs LLM-only');

  if (c6 || c7) {
    console.log('  — ReAct & ICL decomposition —');
    if (c7 && c1) jdelta(c7, c1, 'C7 vs C1  ReAct format vs simple retry');
    if (c6 && c7) jdelta(c6, c7, 'C6 vs C7  ICL injection vs no-ICL      (pure ICL benefit)');
    if (c6 && c2) jdelta(c6, c2, 'C6 vs C2  STE-ICL vs best non-ICL');
    if (c6 && c5) jdelta(c6, c5, 'C6 vs C5  STE-ICL vs LLM-only baseline');
    if (c6) {
      const hit = iclHitRate(c6.results);
      if (hit != null) console.log(`  C6 ICL hit rate: ${(hit*100).toFixed(1)}% of commands retrieved a trajectory`);
    }
  }
  console.log('');
}

main();
