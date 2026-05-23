#!/usr/bin/env node
// ─────────────────────────────────────────────
// compare_dual_results.js — print Table 1 from 4 path JSONL files.
//
// Usage:
//   node compare_dual_results.js <results-dir>
//
// Expects in <results-dir>:
//   func_baseline.jsonl   func_ste.jsonl
//   subj_baseline.jsonl   subj_prolog.jsonl
//
// Condition mapping:
//   (a) all-LLM  = func_baseline + subj_baseline
//   (b) STE-func = func_ste      + subj_baseline
//   (c) LLM-subj = func_baseline + subj_prolog
//   (d) full sys = func_ste      + subj_prolog
// ─────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');
const { aggregate, attemptsByPosition } = require('./score');
const { aggregateSubjective }           = require('./score_subjective');

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pad(s, n)  { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function padR(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }
function fmt(x, d = 1) {
  if (x === null || x === undefined) return ' n/a';
  return typeof x === 'number' ? x.toFixed(d) : String(x);
}
function pct(x, d = 1) {
  if (x === null || x === undefined) return ' n/a';
  return (x * 100).toFixed(d);
}

function loadResults(filepath) {
  const lines = fs.readFileSync(filepath, 'utf8').trim().split('\n').filter(Boolean);
  return lines
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean)
    .filter(l => l.type === 'result');
}

// ─── Main ─────────────────────────────────────────────────────────────────────

function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: node compare_dual_results.js <results-dir>');
    process.exit(1);
  }

  const load = name => {
    const p = path.join(dir, name + '.jsonl');
    if (!fs.existsSync(p)) { console.warn(`  (missing: ${name}.jsonl — conditions using it will show n/a)`); return []; }
    return loadResults(p);
  };

  const funcB = load('func_baseline');
  const funcS = load('func_ste');
  const subjB = load('subj_baseline');
  const subjP = load('subj_prolog');

  // Per-condition aggregates
  const conditions = [
    { label: '(a) all-LLM ', func: funcB, subj: subjB },
    { label: '(b) STE-func', func: funcS, subj: subjB },
    { label: '(c) LLM-subj', func: funcB, subj: subjP },
    { label: '(d) full sys', func: funcS, subj: subjP },
  ];

  const agg = conditions.map(c => ({
    label: c.label,
    func:  c.func.length  ? aggregate(c.func)              : null,
    subj:  c.subj.length  ? aggregateSubjective(c.subj)    : { all: null, socialfx: null, nonSocialfx: null },
  }));

  // ─── TABLE 1 ──────────────────────────────────────────────────────────────
  console.log('\n─── TABLE 1: DUAL-PATH ABLATION ───\n');

  const COL = {
    cond:  12,
    fSucc:  9, fJacc: 8, fExact:  9, fAtt: 7,
    sDiv:   2,
    sCov:   9, sDir:  8, pJ:      7, tJ:   7,
  };

  const hdr = [
    pad('Condition',   COL.cond),
    padR('Func-Succ%', COL.fSucc),
    padR('Func-Jacc',  COL.fJacc),
    padR('Func-Xact%', COL.fExact),
    padR('AvgAtt',     COL.fAtt),
    ' │',
    padR('Subj-Cov%',  COL.sCov),
    padR('Subj-Dir%',  COL.sDir),
    padR('ParamJ',     COL.pJ),
    padR('TypeJ',      COL.tJ),
  ].join(' ');

  console.log(hdr);
  console.log('─'.repeat(hdr.length));

  for (const { label, func: f, subj: s } of agg) {
    const sa = s.all;
    const row = [
      pad(label,                     COL.cond),
      padR(pct(f?.successRate),      COL.fSucc),
      padR(fmt(f?.avgSigJaccard, 3), COL.fJacc),
      padR(pct(f?.sigExactRate),     COL.fExact),
      padR(fmt(f?.avgAttempts, 2),   COL.fAtt),
      ' │',
      padR(pct(sa?.pluginCoverage),  COL.sCov),
      padR(pct(sa?.pluginDirAcc),    COL.sDir),
      padR(fmt(sa?.paramJaccard, 3), COL.pJ),
      padR(fmt(sa?.typeJaccard,  3), COL.tJ),
    ].join(' ');
    console.log(row);
  }

  // ─── TIER DISTRIBUTION (subjective, conditions with Prolog backend) ──────────
  console.log('\n─── TIER DISTRIBUTION (subjective) ───\n');
  console.log(
    pad('Condition', COL.cond) + '  ' +
    pad('Tier1(Prolog)', 16) + pad('Tier2(LLM-Prolog)', 20) +
    pad('Tier3(Fallback)', 18) + pad('Failed', 8)
  );
  console.log('─'.repeat(66));

  for (const { label, subj: s } of agg) {
    const tb = s.all?.tierBreakdown ?? {};
    const total = (tb[1] || 0) + (tb[2] || 0) + (tb[3] || 0) + (tb.null || 0);
    if (total === 0) { console.log(pad(label, COL.cond) + '  n/a'); continue; }
    const pctOf = n => ((n / total) * 100).toFixed(1) + '%';
    console.log(
      pad(label, COL.cond) + '  ' +
      pad(pctOf(tb[1] || 0), 16) +
      pad(pctOf(tb[2] || 0), 20) +
      pad(pctOf(tb[3] || 0), 18) +
      pad(pctOf(tb.null || 0), 8)
    );
  }

  // ─── KEY COMPARISONS ──────────────────────────────────────────────────────
  console.log('\n─── KEY COMPARISONS ───\n');

  const [condA, condB, condC, condD] = agg;

  function diff(a, b, label, getValue) {
    const va = getValue(a), vb = getValue(b);
    if (va == null || vb == null) return;
    const d = va - vb;
    console.log(`  ${label}: ${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}%`);
  }

  diff(condD, condC, 'STE contribution    (d) vs (c): functional success',
       c => c.func?.successRate);
  diff(condD, condB, 'Logic-LM contrib    (d) vs (b): subjective coverage',
       c => c.subj.all?.pluginCoverage);
  diff(condD, condA, 'Full system         (d) vs (a): subjective dir accuracy',
       c => c.subj.all?.pluginDirAcc);
  diff(condD, condA, 'Full system         (d) vs (a): functional success',
       c => c.func?.successRate);

  console.log('');
}

main();
