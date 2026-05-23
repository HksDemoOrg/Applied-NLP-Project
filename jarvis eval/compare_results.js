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
  const results = lines.slice(1, -1).map(l => JSON.parse(l));
  // run_path.js writes summary.aggregate; run_eval.js writes summary.overall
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

function main() {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: node compare_results.js <results-dir>'); process.exit(1); }

  const files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort();
  if (files.length === 0) { console.error('No .jsonl files in dir'); process.exit(1); }

  const conds = files.map(f => loadJsonl(path.join(dir, f)));

  // Header table
  console.log('\n─── HEADLINE TABLE ───\n');
  const header = ['Condition'.padEnd(28), 'Disc.'.padEnd(8), 'Mem'.padEnd(5),
                  'Succ%'.padStart(7), 'AvgAtt'.padStart(8),
                  'Jacc'.padStart(7), 'ExactSig%'.padStart(11)];
  console.log(header.join(' '));
  console.log('-'.repeat(header.join(' ').length));

  for (const c of conds) {
    const m = c.meta;
    const s = c.summary.overall;
    // run_path.js uses meta.path; run_eval.js uses meta.condition
    const isBaseline = m.condition === 'baseline' || m.path === 'func-baseline';
    const condLabel  = isBaseline ? 'LLM-only baseline' : 'STE';
    const row = [
      pad(condLabel, 28),
      pad(m.discovery || '—', 8),
      pad(m.memory    || '—', 5),
      padR(fmt(s.successRate * 100, 1), 7),
      padR(fmt(s.avgAttempts, 2), 8),
      padR(fmt(s.avgSigJaccard, 3), 7),
      padR(fmt(s.sigExactRate * 100, 1), 11),
    ];
    console.log(row.join(' '));
  }

  // Per-position attempts curves (for STE conditions, ignore baseline which is always 1)
  console.log('\n─── ATTEMPTS BY POSITION WITHIN SESSION ───\n');
  console.log('         ' + conds.map(c => {
    const isBaseline = c.meta.condition === 'baseline' || c.meta.path === 'func-baseline';
    const label = isBaseline ? 'baseline' : `${(c.meta.discovery||'v')[0]}-mem${c.meta.memory||'?'}`;
    return pad(label, 12).padStart(12);
  }).join(' '));

  // Find max position across all conditions
  const maxPos = Math.max(...conds.flatMap(c => c.summary.byPosition.map(p => p.position)));
  for (let p = 0; p <= maxPos; p++) {
    const row = [`pos ${p}:`.padEnd(8)];
    for (const c of conds) {
      const entry = c.summary.byPosition.find(x => x.position === p);
      row.push(padR(entry ? fmt(entry.avgAttempts, 2) : '—', 12));
    }
    console.log(row.join(' '));
  }

  // Key comparisons
  console.log('\n─── KEY COMPARISONS ───\n');
  const find = (cond, disc, mem) => conds.find(c => {
    const isBaseline = c.meta.condition === 'baseline' || c.meta.path === 'func-baseline';
    const condMatch  = cond === 'baseline' ? isBaseline : !isBaseline;
    const discMatch  = disc === '—' || c.meta.discovery === disc;
    const memMatch   = mem  === '—' || c.meta.memory    === mem;
    return condMatch && discMatch && memMatch;
  });

  const v_on  = find('ste', 'verbose', 'on');
  const v_off = find('ste', 'verbose', 'off');
  const s_on  = find('ste', 'sparse',  'on');
  const s_off = find('ste', 'sparse',  'off');
  const base  = find('baseline', '—', '—');

  function delta(a, b, label) {
    if (!a || !b) return;
    const d = a.summary.overall.avgAttempts - b.summary.overall.avgAttempts;
    console.log(`  ${label}: ${a.summary.overall.avgAttempts.toFixed(2)} - ${b.summary.overall.avgAttempts.toFixed(2)} = ${d > 0 ? '+' : ''}${d.toFixed(2)} attempts`);
  }
  delta(v_off, v_on, 'Memory benefit (verbose, off - on)');
  delta(s_off, s_on, 'Memory benefit (sparse,  off - on)');
  delta(s_on,  v_on, 'Sparse cost   (s+mem - v+mem)');

  if (v_on && s_on) {
    const diff = Math.abs(v_on.summary.overall.avgAttempts - s_on.summary.overall.avgAttempts);
    console.log(`  Convergence (|verbose+mem - sparse+mem|): ${diff.toFixed(2)} attempts`);
    if (diff < 0.3) console.log('  → CLOSE convergence. Sparse+memory recovers verbose performance without leaking schema.');
    else if (s_on.summary.overall.avgAttempts > v_on.summary.overall.avgAttempts + 0.5)
      console.log('  → Sparse+memory plateaus above verbose. Memory cant fully replace error-message schema leakage.');
  }
  if (base && v_on) {
    const ds = v_on.summary.overall.successRate - base.summary.overall.successRate;
    const da = v_on.summary.overall.avgAttempts - base.summary.overall.avgAttempts;
    console.log(`  STE vs baseline: success +${(ds * 100).toFixed(1)}%, attempts ${da > 0 ? '+' : ''}${da.toFixed(2)}`);
  }
  console.log('');
}

main();
