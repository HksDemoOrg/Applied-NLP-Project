#!/usr/bin/env node
// compare_subjective.js — compare 3 subjective conditions side by side.
//
// Usage: node compare_subjective.js <results-dir>
//
// Expects in <results-dir>:
//   subj_baseline.jsonl   (direct LLM, /command-baseline)
//   subj_logicml.jsonl    (Logic-LM baseline, /command-logicml — Tier 2 + self-refinement)
//   subj_prolog.jsonl     (full 3-tier JARVIS, /command)

const fs   = require('fs');
const path = require('path');
const { aggregateSubjective } = require('./score_subjective');

function loadResults(filepath) {
  if (!fs.existsSync(filepath)) return [];
  return fs.readFileSync(filepath, 'utf8').trim().split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean)
    .filter(l => l.type === 'result');
}

function pad(s, n)  { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function padR(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }
function pct(x, d = 1) {
  if (x === null || x === undefined) return 'n/a';
  return (x * 100).toFixed(d) + '%';
}
function fmt(x, d = 3) {
  if (x === null || x === undefined) return 'n/a';
  return typeof x === 'number' ? x.toFixed(d) : String(x);
}

const CONDITIONS = [
  { label: 'S1 LLM-baseline',   file: 'subj_baseline.jsonl' },
  { label: 'S2 Logic-LM(T2)',   file: 'subj_logicml.jsonl'  },
  { label: 'S3 3-tier JARVIS',  file: 'subj_prolog.jsonl'   },
];

function main() {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: node compare_subjective.js <results-dir>'); process.exit(1); }

  const loaded = CONDITIONS.map(c => {
    const results = loadResults(path.join(dir, c.file));
    if (!results.length) console.warn(`  (missing or empty: ${c.file})`);
    return { ...c, results, agg: results.length ? aggregateSubjective(results) : null };
  });

  // ── Main metrics table ────────────────────────────────────────────────────
  console.log('\n─── SUBJECTIVE TABLE ───\n');
  const hdr = [
    pad('Condition', 22),
    padR('Cov%',    7), padR('Dir%',    7),
    padR('ParamJ',  8), padR('TypeJ',   8),
  ].join(' ');
  console.log(hdr);
  console.log('─'.repeat(hdr.length));

  for (const { label, agg } of loaded) {
    const a = agg?.all;
    console.log([
      pad(label, 22),
      padR(a ? pct(a.pluginCoverage) : 'n/a', 7),
      padR(a ? pct(a.pluginDirAcc)   : 'n/a', 7),
      padR(a ? fmt(a.paramJaccard)   : 'n/a', 8),
      padR(a ? fmt(a.typeJaccard)    : 'n/a', 8),
    ].join(' '));
  }

  // ── SocialFX vs non-SocialFX ──────────────────────────────────────────────
  console.log('\n─── SocialFX vs Non-SocialFX ───\n');
  const hdr2 = [
    pad('Condition', 22),
    padR('SFX-Cov%', 10), padR('SFX-Dir%', 10),
    padR('nSFX-Cov%', 11), padR('nSFX-Dir%', 11),
  ].join(' ');
  console.log(hdr2);
  console.log('─'.repeat(hdr2.length));

  for (const { label, agg } of loaded) {
    const sfx  = agg?.socialfx;
    const nsfx = agg?.nonSocialfx;
    console.log([
      pad(label, 22),
      padR(sfx  ? pct(sfx.pluginCoverage)  : 'n/a', 10),
      padR(sfx  ? pct(sfx.pluginDirAcc)    : 'n/a', 10),
      padR(nsfx ? pct(nsfx.pluginCoverage) : 'n/a', 11),
      padR(nsfx ? pct(nsfx.pluginDirAcc)   : 'n/a', 11),
    ].join(' '));
  }

  // ── Tier distribution ─────────────────────────────────────────────────────
  console.log('\n─── Tier Distribution ───\n');
  console.log(
    pad('Condition', 22) + '  ' +
    pad('T1 Prolog', 12) + pad('T2 LLM-Pro', 12) +
    pad('T3 Fallback', 13) + pad('Failed', 8)
  );
  console.log('─'.repeat(71));
  for (const { label, agg } of loaded) {
    const tb    = agg?.all?.tierBreakdown ?? {};
    const total = (tb[1] || 0) + (tb[2] || 0) + (tb[3] || 0) + (tb.null || 0);
    if (!total) { console.log(pad(label, 22) + '  n/a'); continue; }
    const p = n => ((n / total) * 100).toFixed(1) + '%';
    console.log(
      pad(label, 22) + '  ' +
      pad(p(tb[1] || 0), 12) + pad(p(tb[2] || 0), 12) +
      pad(p(tb[3] || 0), 13) + pad(p(tb.null || 0), 8)
    );
  }

  // ── Key deltas ────────────────────────────────────────────────────────────
  console.log('\n─── Key Comparisons ───\n');
  const [base, logicml, full] = loaded.map(c => c.agg?.all);
  function delta(a, b, label, fn) {
    const va = fn(a), vb = fn(b);
    if (va == null || vb == null) return;
    const d = va - vb;
    console.log(`  ${label}: ${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}%`);
  }
  delta(logicml, base,    'Logic-LM vs LLM   coverage', a => a?.pluginCoverage);
  delta(logicml, base,    'Logic-LM vs LLM   dir acc  ', a => a?.pluginDirAcc);
  delta(full,    logicml, '3-tier vs Logic-LM coverage', a => a?.pluginCoverage);
  delta(full,    logicml, '3-tier vs Logic-LM dir acc  ', a => a?.pluginDirAcc);
  delta(full,    base,    '3-tier vs LLM      coverage', a => a?.pluginCoverage);
  delta(full,    base,    '3-tier vs LLM      dir acc  ', a => a?.pluginDirAcc);
  console.log('');

  // ── Known (Sessions 1–8) vs Novel (Sessions 9–20) ────────────────────────
  console.log('─── Known (Sess 1–8) vs Novel (Sess 9–20) ───\n');
  const hdrKN = [
    pad('Condition', 22),
    padR('Known-Cov%', 12), padR('Known-Dir%', 12),
    padR('Novel-Cov%', 12), padR('Novel-Dir%', 12),
  ].join(' ');
  console.log(hdrKN);
  console.log('─'.repeat(hdrKN.length));

  for (const { label, results } of loaded) {
    const known = results.length ? aggregateSubjective(results.filter(r => r.session < 8))  : null;
    const novel = results.length ? aggregateSubjective(results.filter(r => r.session >= 8)) : null;
    console.log([
      pad(label, 22),
      padR(known?.all ? pct(known.all.pluginCoverage) : 'n/a', 12),
      padR(known?.all ? pct(known.all.pluginDirAcc)   : 'n/a', 12),
      padR(novel?.all ? pct(novel.all.pluginCoverage) : 'n/a', 12),
      padR(novel?.all ? pct(novel.all.pluginDirAcc)   : 'n/a', 12),
    ].join(' '));
  }
  console.log('');
}

main();
