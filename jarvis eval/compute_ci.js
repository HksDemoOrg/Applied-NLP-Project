#!/usr/bin/env node
// compute_ci.js — aggregate N trial runs into mean ± std tables.
//
// Usage: node compute_ci.js <base-dir> [N]
//
// <base-dir> must contain trial_1/ ... trial_N/ each with:
//   table_1/      func_baseline / func_ste / subj_baseline / subj_prolog (symlinks)
//   functional/   c1–c7 JSONL files
//   subjective/   subj_baseline / subj_logicml / subj_prolog JSONL files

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

const pct  = (m, s) => `${(m * 100).toFixed(1)} ± ${(s * 100).toFixed(1)}`;
const dec3 = (m, s) => `${m.toFixed(3)} ± ${s.toFixed(3)}`;
const dec2 = (m, s) => `${m.toFixed(2)} ± ${s.toFixed(2)}`;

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
  const dirVals = rows.map(r => r.pluginDirAcc).filter(v => v !== null && v !== undefined);
  return {
    cov: avg(rows.map(r => r.pluginCoverage ?? 0)),
    dir: dirVals.length ? avg(dirVals) : 0,
    pj:  avg(rows.map(r => r.paramJaccard  ?? 0)),
    tj:  avg(rows.map(r => r.typeJaccard   ?? 0)),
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

function ci(vecs) {
  const out = {};
  for (const [k, arr] of Object.entries(vecs)) out[k] = { mean: avg(arr), std: pstd(arr) };
  return out;
}

// ─── Condition lists ─────────────────────────────────────────────────────────

// Table 2 — functional STE ablation
const T_FUNC = [
  ['C1 verbose mem:on',  'c1_verbose_mem-on.jsonl'],
  ['C2 verbose mem:off', 'c2_verbose_mem-off.jsonl'],
  ['C3 sparse  mem:on',  'c3_sparse_mem-on.jsonl'],
  ['C4 sparse  mem:off', 'c4_sparse_mem-off.jsonl'],
  ['C5 baseline',        'c5_baseline.jsonl'],
  ['C6 STE-ICL',         'c6_ste_icl.jsonl'],
  ['C7 ReAct',           'c7_react_no_icl.jsonl'],
];

// Table 3 — subjective Logic-LM ablation
const T_SUBJ = [
  ['S1 LLM-baseline',  'subj_baseline.jsonl'],
  ['S2 Logic-LM(T2)',  'subj_logicml.jsonl'],
  ['S3 3-tier JARVIS', 'subj_prolog.jsonl'],
];

// ─── Print ───────────────────────────────────────────────────────────────────

console.log('');
console.log('╔══════════════════════════════════════════════════════════════════╗');
console.log(`║  Confidence Intervals  (mean ± std,  N = ${N} trials)              ║`);
console.log('╚══════════════════════════════════════════════════════════════════╝');

// ── TABLE 1 — Dual-path ablation ─────────────────────────────────────────────
console.log('\n━━━ TABLE 1 — Dual-path ablation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('(4 conditions: cross-product of functional path × subjective path)\n');

const T1_CONDS = [
  { label: '(a) all-LLM ', funcFile: 'func_baseline.jsonl', subjFile: 'subj_baseline.jsonl' },
  { label: '(b) STE-func', funcFile: 'func_ste.jsonl',      subjFile: 'subj_baseline.jsonl' },
  { label: '(c) LLM-subj', funcFile: 'func_baseline.jsonl', subjFile: 'subj_prolog.jsonl'   },
  { label: '(d) full sys', funcFile: 'func_ste.jsonl',      subjFile: 'subj_prolog.jsonl'   },
];

console.log('Condition    Func-Succ%      Func-Jacc       │ Subj-Cov%      Subj-Dir%');
console.log('─────────────────────────────────────────────┼──────────────────────────');
for (const { label, funcFile, subjFile } of T1_CONDS) {
  const fc = ci(collectTrials(funcMetrics, i => path.join(baseDir, `trial_${i}`, 'table_1', funcFile)));
  const sc = ci(collectTrials(subjMetrics, i => path.join(baseDir, `trial_${i}`, 'table_1', subjFile)));
  const fStr = fc.succ
    ? `${pct(fc.succ.mean, fc.succ.std).padEnd(16)}${dec3(fc.jacc.mean, fc.jacc.std).padEnd(16)}`
    : `${'n/a'.padEnd(16)}${'n/a'.padEnd(16)}`;
  const sStr = sc.cov
    ? `${pct(sc.cov.mean, sc.cov.std).padEnd(16)}${pct(sc.dir.mean, sc.dir.std)}`
    : 'n/a';
  console.log(`${label.padEnd(13)}${fStr}│ ${sStr}`);
}

// ── TABLE 2 — Functional STE ablation (C1–C7) ────────────────────────────────
console.log('\n━━━ TABLE 2 — Functional STE ablation (C1–C7) ━━━━━━━━━━━━━━━━━━━━━');
console.log('Condition             Succ%           Jacc            Xact%           Attempts');
console.log('───────────────────────────────────────────────────────────────────────────────');
for (const [label, fname] of T_FUNC) {
  const c = ci(collectTrials(funcMetrics, i => path.join(baseDir, `trial_${i}`, 'functional', fname)));
  if (!c.succ) { console.log(`${label.padEnd(21)} (no data)`); continue; }
  console.log(
    `${label.padEnd(21)}` +
    ` ${pct(c.succ.mean, c.succ.std).padEnd(16)}` +
    ` ${dec3(c.jacc.mean, c.jacc.std).padEnd(16)}` +
    ` ${pct(c.exact.mean, c.exact.std).padEnd(16)}` +
    ` ${dec2(c.attempts.mean, c.attempts.std)}`
  );
}

// ── TABLE 3 — Subjective Logic-LM ablation ───────────────────────────────────
console.log('\n━━━ TABLE 3 — Subjective Logic-LM ablation ━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Condition             Cov%            Dir%            ParamJ          TypeJ');
console.log('────────────────────────────────────────────────────────────────────────────');
for (const [label, fname] of T_SUBJ) {
  const c = ci(collectTrials(subjMetrics, i => path.join(baseDir, `trial_${i}`, 'subjective', fname)));
  if (!c.cov) { console.log(`${label.padEnd(21)} (no data)`); continue; }
  console.log(
    `${label.padEnd(21)}` +
    ` ${pct(c.cov.mean, c.cov.std).padEnd(16)}` +
    ` ${pct(c.dir.mean, c.dir.std).padEnd(16)}` +
    ` ${dec3(c.pj.mean,  c.pj.std).padEnd(16)}` +
    ` ${dec3(c.tj.mean,  c.tj.std)}`
  );
}

// ── TABLE 3 (cont.) — Known vs Novel split ───────────────────────────────────
console.log('\n  Known (Sessions 1–8) vs Novel (Sessions 9–20):');
console.log('  Condition             Group   Cov%            Dir%');
console.log('  ─────────────────────────────────────────────────────────────────');
for (const [label, fname] of T_SUBJ) {
  for (const { tag, filterFn } of [
    { tag: 'Known', filterFn: rows => rows.filter(r => r.session < 8)  },
    { tag: 'Novel', filterFn: rows => rows.filter(r => r.session >= 8) },
  ]) {
    const c = ci(collectTrials(
      rows => subjMetrics(filterFn(rows)),
      i => path.join(baseDir, `trial_${i}`, 'subjective', fname)
    ));
    if (!c.cov) { console.log(`  ${label.padEnd(21)} ${tag.padEnd(7)} (no data)`); continue; }
    console.log(
      `  ${label.padEnd(21)} ${tag.padEnd(7)}` +
      ` ${pct(c.cov.mean, c.cov.std).padEnd(16)}` +
      ` ${pct(c.dir.mean, c.dir.std)}`
    );
  }
}

console.log(`\nstd = population std dev across ${N} trials.`);
console.log(`Results directory: ${baseDir}`);
