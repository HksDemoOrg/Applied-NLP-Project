#!/usr/bin/env node
// compute_ci.js — aggregate N trial runs into mean ± std tables.
// Usage: node compute_ci.js <base-dir> [N]
//   base-dir must contain trial_1/ ... trial_N/ each with the run_full_eval.sh layout.

'use strict';
const fs   = require('fs');
const path = require('path');

const baseDir = process.argv[2];
const N       = parseInt(process.argv[3] || '5', 10);

if (!baseDir) { console.error('Usage: node compute_ci.js <base-dir> [N]'); process.exit(1); }

// ─── helpers ────────────────────────────────────────────────────────────────

function readJsonl(fp) {
  if (!fs.existsSync(fp)) return [];
  return fs.readFileSync(fp, 'utf8')
    .split('\n').filter(Boolean)
    .map(l => JSON.parse(l))
    .filter(r => r.type === 'result');
}

const avg  = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
const pstd = arr => { const m = avg(arr); return Math.sqrt(avg(arr.map(x => (x - m) ** 2))); };

const pct    = (m, s) => `${(m * 100).toFixed(1)} ± ${(s * 100).toFixed(1)}`;
const dec3   = (m, s) => `${m.toFixed(3)} ± ${s.toFixed(3)}`;
const dec2   = (m, s) => `${m.toFixed(2)} ± ${s.toFixed(2)}`;

function funcMetrics(rows) {
  if (!rows.length) return null;
  return {
    succ:     avg(rows.map(r => r.ok ? 1 : 0)),
    jacc:     avg(rows.map(r => r.sigJaccard ?? 0)),
    exact:    avg(rows.map(r => r.sigExact   ? 1 : 0)),
    attempts: avg(rows.map(r => r.attempts   ?? 1)),
  };
}

function subjMetrics(rows) {
  if (!rows.length) return null;
  return {
    cov: avg(rows.map(r => r.pluginCoverage ?? 0)),
    dir: avg(rows.map(r => r.pluginDirAcc  ?? 0)),
  };
}

// Returns { metricKey: [val_trial1, val_trial2, ...] }
function collectTrials(metricFn, fileFn) {
  const vecs = {};
  for (let i = 1; i <= N; i++) {
    const m = metricFn(readJsonl(fileFn(i)));
    if (!m) continue;
    for (const [k, v] of Object.entries(m)) (vecs[k] ??= []).push(v);
  }
  return vecs;
}

// Returns { metricKey: { mean, std } }
function ci(vecs) {
  const out = {};
  for (const [k, arr] of Object.entries(vecs)) out[k] = { mean: avg(arr), std: pstd(arr) };
  return out;
}

// ─── Table 1 — functional ───────────────────────────────────────────────────

const T1_FUNC = [
  ['func-baseline', 'func_baseline.jsonl'],
  ['func-ste',      'func_ste.jsonl'],
];

const T1_SUBJ = [
  ['subj-baseline', 'subj_baseline.jsonl'],
  ['subj-prolog',   'subj_prolog.jsonl'],
];

// ─── Table 2 — ablation ─────────────────────────────────────────────────────

const T2 = [
  ['C1 verbose mem:on',  'c1_verbose_mem-on.jsonl'],
  ['C2 verbose mem:off', 'c2_verbose_mem-off.jsonl'],
  ['C3 sparse  mem:on',  'c3_sparse_mem-on.jsonl'],
  ['C4 sparse  mem:off', 'c4_sparse_mem-off.jsonl'],
  ['C5 baseline',        'c5_baseline.jsonl'],
];

// ─── print ──────────────────────────────────────────────────────────────────

console.log('');
console.log('╔══════════════════════════════════════════════════════════════════╗');
console.log(`║  Confidence Intervals  (mean ± std,  N = ${N} trials)              ║`);
console.log('╚══════════════════════════════════════════════════════════════════╝');

console.log('\n━━━ TABLE 1 — Functional ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Path              Succ%           Jacc            Xact%           Attempts');
console.log('─────────────────────────────────────────────────────────────────────────');
for (const [label, fname] of T1_FUNC) {
  const c = ci(collectTrials(funcMetrics, i => path.join(baseDir, `trial_${i}`, 'table_1', fname)));
  if (!c.succ) { console.log(`${label.padEnd(17)} (no data)`); continue; }
  console.log(
    `${label.padEnd(17)}` +
    ` ${pct(c.succ.mean, c.succ.std).padEnd(16)}` +
    ` ${dec3(c.jacc.mean, c.jacc.std).padEnd(16)}` +
    ` ${pct(c.exact.mean, c.exact.std).padEnd(16)}` +
    ` ${dec2(c.attempts.mean, c.attempts.std)}`
  );
}

console.log('\n━━━ TABLE 1 — Subjective ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Path              Cov%            Dir%');
console.log('────────────────────────────────────────────────────────');
for (const [label, fname] of T1_SUBJ) {
  const c = ci(collectTrials(subjMetrics, i => path.join(baseDir, `trial_${i}`, 'table_1', fname)));
  if (!c.cov) { console.log(`${label.padEnd(17)} (no data)`); continue; }
  console.log(
    `${label.padEnd(17)}` +
    ` ${pct(c.cov.mean, c.cov.std).padEnd(16)}` +
    ` ${pct(c.dir.mean, c.dir.std)}`
  );
}

console.log('\n━━━ TABLE 2 — Ablation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Condition             Succ%           Jacc            Xact%           Attempts');
console.log('───────────────────────────────────────────────────────────────────────────────');
for (const [label, fname] of T2) {
  const c = ci(collectTrials(funcMetrics, i => path.join(baseDir, `trial_${i}`, 'table_2', fname)));
  if (!c.succ) { console.log(`${label.padEnd(21)} (no data)`); continue; }
  console.log(
    `${label.padEnd(21)}` +
    ` ${pct(c.succ.mean, c.succ.std).padEnd(16)}` +
    ` ${dec3(c.jacc.mean, c.jacc.std).padEnd(16)}` +
    ` ${pct(c.exact.mean, c.exact.std).padEnd(16)}` +
    ` ${dec2(c.attempts.mean, c.attempts.std)}`
  );
}

console.log(`\nstd = population std dev across ${N} trials.`);
console.log(`Results directory: ${baseDir}`);
