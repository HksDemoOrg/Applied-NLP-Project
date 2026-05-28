#!/usr/bin/env node
// analyze_descriptors.js — per-descriptor breakdown of three accuracy types,
// with confidence intervals across N trials.
//
// Usage:
//   node analyze_descriptors.js <base-dir> [N]
//
//   <base-dir>  root model results dir, e.g. results/gemini_final
//   N           number of trials (default 5)
//
// Reads per trial: <base-dir>/trial_i/subjective/{subj_baseline,subj_logicml,subj_prolog}.jsonl
//
// Three accuracy metrics per descriptor × condition:
//   1. API accuracy  — pluginCoverage and dirAcc
//   2. Tier routing  — % routed to expected tier (T1 for known, T2 for novel descriptors)
//   3. Combined      — correct tier AND pluginCoverage > 0

'use strict';
const fs   = require('fs');
const path = require('path');
const { SUBJECTIVE_SESSIONS } = require('./subjective_dataset');

// ─── stat helpers ────────────────────────────────────────────────────────────

const avg  = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
const pstd = arr => {
  if (arr.length < 2) return 0;
  const m = avg(arr);
  return Math.sqrt(avg(arr.map(x => (x - m) ** 2)));
};

function pad(s, n)  { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function padR(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }
function ci(mean, std) {
  if (mean == null) return '  n/a';
  return `${(mean * 100).toFixed(1)}±${(std * 100).toFixed(1)}`;
}

// ─── data loading ────────────────────────────────────────────────────────────

function loadResults(filepath) {
  if (!fs.existsSync(filepath)) return [];
  return fs.readFileSync(filepath, 'utf8').trim().split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(l => l?.type === 'result');
}

function enrich(results) {
  return results.map(r => {
    const gt = SUBJECTIVE_SESSIONS[r.session]?.[r.position];
    if (!gt) return { ...r, descriptor: '?', expectedTier: null };
    return { ...r, descriptor: gt.descriptor, expectedTier: gt.tier_target ?? 1 };
  });
}

// ─── per-descriptor metrics for one set of enriched rows ─────────────────────

function metrics(rows) {
  if (!rows.length) return null;
  const n       = rows.length;
  const cov     = avg(rows.map(r => r.pluginCoverage ?? 0));
  const dirVals = rows.map(r => r.pluginDirAcc).filter(v => v !== null && v !== undefined);
  const dir     = dirVals.length ? avg(dirVals) : 0;
  const hasTier = rows.some(r => r.tier != null);
  const expT    = rows[0].expectedTier;
  const tierOk  = hasTier ? rows.filter(r => r.tier === expT).length / n : null;
  const both    = hasTier ? rows.filter(r => r.tier === expT && (r.pluginCoverage ?? 0) > 0).length / n : null;
  return { n, cov, dir, tierOk, both, expectedTier: expT };
}

// ─── collect per-trial metrics for (descriptor, condition) ───────────────────

// Returns { mean, std } for each stat key
function collectCI(baseDir, N, condFile, descriptor) {
  const vecs = { cov: [], dir: [], tierOk: [], both: [] };
  for (let i = 1; i <= N; i++) {
    const fp   = path.join(baseDir, `trial_${i}`, 'subjective', condFile);
    const rows = enrich(loadResults(fp)).filter(r => r.descriptor === descriptor);
    const m    = metrics(rows);
    if (!m) continue;
    vecs.cov.push(m.cov);
    vecs.dir.push(m.dir);
    if (m.tierOk != null) vecs.tierOk.push(m.tierOk);
    if (m.both   != null) vecs.both.push(m.both);
  }
  return {
    cov:    { mean: avg(vecs.cov),    std: pstd(vecs.cov)    },
    dir:    { mean: avg(vecs.dir),    std: pstd(vecs.dir)    },
    tierOk: vecs.tierOk.length ? { mean: avg(vecs.tierOk), std: pstd(vecs.tierOk) } : null,
    both:   vecs.both.length   ? { mean: avg(vecs.both),   std: pstd(vecs.both)   } : null,
  };
}

// CI for known vs novel summary (descriptor group, not individual)
function collectGroupCI(baseDir, N, condFile, expTier) {
  const vecs = { cov: [], dir: [], tierOk: [], both: [] };
  for (let i = 1; i <= N; i++) {
    const fp   = path.join(baseDir, `trial_${i}`, 'subjective', condFile);
    const rows = enrich(loadResults(fp)).filter(r => r.expectedTier === expTier);
    const m    = metrics(rows);
    if (!m) continue;
    vecs.cov.push(m.cov);
    vecs.dir.push(m.dir);
    if (m.tierOk != null) vecs.tierOk.push(m.tierOk);
    if (m.both   != null) vecs.both.push(m.both);
  }
  return {
    cov:    { mean: avg(vecs.cov),    std: pstd(vecs.cov)    },
    dir:    { mean: avg(vecs.dir),    std: pstd(vecs.dir)    },
    tierOk: vecs.tierOk.length ? { mean: avg(vecs.tierOk), std: pstd(vecs.tierOk) } : null,
    both:   vecs.both.length   ? { mean: avg(vecs.both),   std: pstd(vecs.both)   } : null,
  };
}

// ─── main ────────────────────────────────────────────────────────────────────

const CONDITIONS = [
  { label: 'S1-LLM',    file: 'subj_baseline.jsonl' },
  { label: 'S2-LogicLM', file: 'subj_logicml.jsonl'  },
  { label: 'S3-3tier',  file: 'subj_prolog.jsonl'   },
];

function main() {
  const baseDir = process.argv[2];
  const N       = parseInt(process.argv[3] || '5', 10);
  if (!baseDir) {
    console.error('Usage: node analyze_descriptors.js <base-dir> [N]');
    console.error('  e.g. node analyze_descriptors.js results/gemini_final 5');
    process.exit(1);
  }

  // Collect all descriptors in dataset order
  const allDescriptors = [];
  const seen = new Set();
  for (const session of SUBJECTIVE_SESSIONS) {
    for (const cmd of session) {
      if (!seen.has(cmd.descriptor)) {
        seen.add(cmd.descriptor);
        allDescriptors.push({ desc: cmd.descriptor, expectedTier: cmd.tier_target ?? 1 });
      }
    }
  }

  console.log('');
  console.log('╔══════════════════════════════════════════════════════════════════╗');
  console.log(`║  Per-Descriptor Analysis  (mean ± std,  N = ${N} trials)           ║`);
  console.log('╚══════════════════════════════════════════════════════════════════╝');

  // ── Metric 1: API accuracy ────────────────────────────────────────────────
  console.log('\n━━━ METRIC 1 — API Accuracy (Cov% / Dir%) ━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  console.log('  (format: mean±std%)\n');

  // Header: descriptor | ExpT | S1 Cov | S1 Dir | S2 Cov | S2 Dir | S3 Cov | S3 Dir
  const covDirHeader = [
    pad('Descriptor', 16), pad('T', 3),
    ...CONDITIONS.flatMap(c => [padR(`${c.label}-Cov`, 12), padR(`${c.label}-Dir`, 12)]),
  ].join(' ');
  console.log(covDirHeader);
  console.log('─'.repeat(covDirHeader.length));

  for (const { desc, expectedTier } of allDescriptors) {
    const row = [pad(desc, 16), pad(expectedTier, 3)];
    for (const cond of CONDITIONS) {
      const c = collectCI(baseDir, N, cond.file, desc);
      row.push(padR(ci(c.cov.mean, c.cov.std), 12));
      row.push(padR(ci(c.dir.mean, c.dir.std), 12));
    }
    console.log(row.join(' '));
  }

  // ── Metric 2: Tier routing ────────────────────────────────────────────────
  console.log('\n━━━ METRIC 2 — Tier Routing Accuracy (TierOK%) ━━━━━━━━━━━━━━━━━━━━━━\n');
  console.log('  Expected tier: T1 for known descriptors, T2 for novel.');
  console.log('  S1-LLM has no tier routing → n/a\n');

  const tierHeader = [
    pad('Descriptor', 16), pad('T', 3),
    ...CONDITIONS.map(c => padR(`${c.label}-TierOK`, 14)),
  ].join(' ');
  console.log(tierHeader);
  console.log('─'.repeat(tierHeader.length));

  for (const { desc, expectedTier } of allDescriptors) {
    const row = [pad(desc, 16), pad(expectedTier, 3)];
    for (const cond of CONDITIONS) {
      const c = collectCI(baseDir, N, cond.file, desc);
      row.push(padR(c.tierOk ? ci(c.tierOk.mean, c.tierOk.std) : '  n/a', 14));
    }
    console.log(row.join(' '));
  }

  // ── Metric 3: Combined ────────────────────────────────────────────────────
  console.log('\n━━━ METRIC 3 — Combined (correct tier AND Cov > 0) ━━━━━━━━━━━━━━━━━━\n');

  const bothHeader = [
    pad('Descriptor', 16), pad('T', 3),
    ...CONDITIONS.map(c => padR(`${c.label}-Both`, 14)),
  ].join(' ');
  console.log(bothHeader);
  console.log('─'.repeat(bothHeader.length));

  for (const { desc, expectedTier } of allDescriptors) {
    const row = [pad(desc, 16), pad(expectedTier, 3)];
    for (const cond of CONDITIONS) {
      const c = collectCI(baseDir, N, cond.file, desc);
      row.push(padR(c.both ? ci(c.both.mean, c.both.std) : '  n/a', 14));
    }
    console.log(row.join(' '));
  }

  // ── Summary: known vs novel ───────────────────────────────────────────────
  console.log('\n━━━ SUMMARY — Known (T1) vs Novel (T2) descriptors ━━━━━━━━━━━━━━━━━━\n');

  for (const { label, file } of CONDITIONS) {
    console.log(`  ${label}:`);
    for (const expTier of [1, 2]) {
      const g = collectGroupCI(baseDir, N, file, expTier);
      const tag = expTier === 1 ? 'Known (T1)' : 'Novel (T2)';
      process.stdout.write(`    ${pad(tag, 12)}`);
      process.stdout.write(`  Cov=${ci(g.cov.mean, g.cov.std)}`);
      process.stdout.write(`  Dir=${ci(g.dir.mean, g.dir.std)}`);
      if (g.tierOk) process.stdout.write(`  TierOK=${ci(g.tierOk.mean, g.tierOk.std)}`);
      if (g.both)   process.stdout.write(`  Both=${ci(g.both.mean, g.both.std)}`);
      console.log('');
    }
    console.log('');
  }

  console.log(`std = population std dev across ${N} trials.`);
  console.log(`Results directory: ${baseDir}`);
}

main();
