// score_subjective.js — directional accuracy scoring for subjective commands.
//
// Input:  backendResponse { status, calls: [JS strings], tier, attempt }
//         gt              one entry from subjective_dataset.js
//
// Output: per-command metrics object (pluginCoverage, pluginDirAcc, paramJaccard, …)
//
// Run verify: node score_subjective.js

// ─── Call parsers ──────────────────────────────────────────────────────────

function parsePluginCall(line) {
  const m = line.match(
    /pluginSetParam\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)/
  );
  if (!m) return null;
  return { channel: m[1], plugin: m[2], param: m[3], value: parseFloat(m[4]) };
}

function parseUtilityCall(line) {
  let m;
  // per-channel: setVol / setVelocity / setSwing
  m = line.match(/^(setVol|setVelocity|setSwing)\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)/);
  if (m) return { fn: m[1], channel: m[2], value: parseFloat(m[3]) };
  // global: setBpm
  m = line.match(/^setBpm\s*\(\s*([+-]?\d+(?:\.\d+)?)\s*\)/);
  if (m) return { fn: 'setBpm', channel: null, value: parseFloat(m[1]) };
  return null;
}

// ─── Default starting values (must match STATE_READERS defaults in server.py) ──
const _UTILITY_DEFAULTS = { setVol: 80, setVelocity: 0.8, setSwing: 0, setBpm: 120 };

// ─── Directional check ────────────────────────────────────────────────────

// exp: one entry from expectedPluginCalls or expectedUtility (has direction, default/value)
// predValue: the numeric value returned by the backend
function checkDirection(predValue, exp) {
  const dir = exp.direction;
  // Use <= / >= so a value already at the boundary (e.g. Mix=0 for decrease-from-0)
  // is accepted as "moved correctly to minimum/maximum".
  if (dir === 'increase')     return predValue >= exp.default;
  if (dir === 'decrease')     return predValue <= exp.default;
  if (dir === 'set_absolute') {
    const target = exp.value;
    return Math.abs(predValue - target) / Math.max(Math.abs(target), 0.001) <= 0.5;
  }
  return false;
}

function checkUtilityDirection(predValue, exp) {
  const def = _UTILITY_DEFAULTS[exp.fn] ?? 0;
  const dir = exp.direction;
  if (dir === 'increase')     return predValue >= def;
  if (dir === 'decrease')     return predValue <= def;
  if (dir === 'set_absolute') {
    return Math.abs(predValue - exp.value) / Math.max(Math.abs(exp.value), 0.001) <= 0.5;
  }
  return false;
}

// ─── Jaccard ──────────────────────────────────────────────────────────────

function jaccard(predSet, gtSet) {
  if (predSet.size === 0 && gtSet.size === 0) return 1;
  const inter = [...predSet].filter(x => gtSet.has(x)).length;
  const union = new Set([...predSet, ...gtSet]).size;
  return inter / union;
}

// ─── Main scorer ──────────────────────────────────────────────────────────

// backendResponse: { status, calls, tier, attempt }
// gt: one entry from SUBJECTIVE_SESSIONS
function scoreSubjective(backendResponse, gt) {
  const { calls = [], tier = null, status = 'failed' } = backendResponse;
  const ok = status === 'ok' && calls.length > 0;

  // Parse backend output into typed lists
  const predPlugin = [];
  const predUtility = [];
  for (const line of calls) {
    const plug = parsePluginCall(line);
    if (plug)   { predPlugin.push(plug);   continue; }
    const util = parseUtilityCall(line);
    if (util)   { predUtility.push(util); }
  }

  // ── Plugin call scoring ──────────────────────────────────────────────────
  const gtPlugin     = gt.expectedPluginCalls;
  const gtPluginKeys = new Set(gtPlugin.map(e => `${e.channel}::${e.plugin}::${e.param}`));
  const predPluginKeys = new Set(predPlugin.map(p => `${p.channel}::${p.plugin}::${p.param}`));

  let pluginCovered = 0, pluginDirCorrect = 0;
  for (const exp of gtPlugin) {
    const key = `${exp.channel}::${exp.plugin}::${exp.param}`;
    if (!predPluginKeys.has(key)) continue;
    pluginCovered++;
    const pred = predPlugin.find(p => `${p.channel}::${p.plugin}::${p.param}` === key);
    if (checkDirection(pred.value, exp)) pluginDirCorrect++;
  }

  // Jaccard over (channel, plugin, param) triples
  const paramJaccard  = jaccard(predPluginKeys, gtPluginKeys);

  // Jaccard over plugin type strings (eq, reverb, compressor…)
  const predTypes = new Set(predPlugin.map(p => p.plugin));
  const gtTypes   = new Set(gtPlugin.map(e => e.plugin));
  const typeJaccard = jaccard(predTypes, gtTypes);

  // ── Utility call scoring ─────────────────────────────────────────────────
  const gtUtil = gt.expectedUtility;
  let utilCovered = 0, utilDirCorrect = 0;
  for (const exp of gtUtil) {
    const pred = predUtility.find(p =>
      p.fn === exp.fn &&
      (exp.channel === null ? p.channel === null : p.channel === exp.channel)
    );
    if (!pred) continue;
    utilCovered++;
    if (checkUtilityDirection(pred.value, exp)) utilDirCorrect++;
  }

  // ── Merged coverage: plugin + utility together ───────────────────────────
  const totalExpected   = gtPlugin.length + gtUtil.length;
  const totalCovered    = pluginCovered + utilCovered;
  const totalDirCorrect = pluginDirCorrect + utilDirCorrect;

  const pluginCoverage = totalExpected > 0 ? totalCovered / totalExpected : 1;
  const pluginDirAcc   = totalCovered  > 0 ? totalDirCorrect / totalCovered : null;

  return {
    cmd:          gt.cmd,
    descriptor:   gt.descriptor,
    socialfx:     gt.socialfx,
    ok,
    tier,
    pluginCoverage,   // merged (plugin + utility) coverage
    pluginDirAcc,     // merged (plugin + utility) direction accuracy
    paramJaccard,     // Jaccard over (channel, plugin, param) triples
    typeJaccard,      // Jaccard over plugin type strings
    // Raw for inspection
    predPluginCalls:   predPlugin,
    predUtilityCalls:  predUtility,
    gtPluginCallCount: gtPlugin.length,
    gtUtilCallCount:   gtUtil.length,
  };
}

// ─── Aggregate ────────────────────────────────────────────────────────────

function _avg(arr, key) {
  const vals = arr.map(r => r[key]).filter(v => v !== null && v !== undefined);
  return vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

function _statsFor(arr) {
  if (!arr.length) return null;
  const tiers = { 1: 0, 2: 0, 3: 0, null: 0 };
  for (const r of arr) tiers[r.tier ?? 'null']++;
  return {
    n:              arr.length,
    pluginCoverage: _avg(arr, 'pluginCoverage'),
    pluginDirAcc:   _avg(arr, 'pluginDirAcc'),
    paramJaccard:   _avg(arr, 'paramJaccard'),
    typeJaccard:    _avg(arr, 'typeJaccard'),
    tierBreakdown:  tiers,
  };
}

// Aggregate per-condition stats. Breaks out SocialFX vs non-SocialFX subsets.
function aggregateSubjective(results) {
  return {
    total:        results.length,
    all:          _statsFor(results),
    socialfx:     _statsFor(results.filter(r => r.socialfx)),
    nonSocialfx:  _statsFor(results.filter(r => !r.socialfx)),
  };
}

// ─── Self-test (node score_subjective.js) ─────────────────────────────────

if (require.main === module) {
  const { SUBJECTIVE_SESSIONS, makeExpected } = require('./subjective_dataset');

  function printCalls(label, calls, gt) {
    const gtPlugin  = gt.expectedPluginCalls  || [];
    const gtUtility = gt.expectedUtility      || [];
    const gtPluginKeys = new Set(gtPlugin.map(e => `${e.channel}::${e.plugin}::${e.param}`));

    console.log(`  Returned calls:`);
    for (const line of calls) {
      const plug = parsePluginCall(line);
      if (plug) {
        const key = `${plug.channel}::${plug.plugin}::${plug.param}`;
        const exp = gtPlugin.find(e => `${e.channel}::${e.plugin}::${e.param}` === key);
        if (!exp) {
          console.log(`    ${line}  → NOT in ground truth`);
        } else {
          const ok = checkDirection(plug.value, exp);
          const arrow = exp.direction === 'set_absolute'
            ? `set_absolute=${exp.value}`
            : `${exp.direction} from default ${exp.default}`;
          console.log(`    ${line}  → ${ok ? '✓' : '✗'} (${arrow})`);
        }
        continue;
      }
      const util = parseUtilityCall(line);
      if (util) {
        const exp = gtUtility.find(e =>
          e.fn === util.fn &&
          (e.channel === null ? util.channel === null : e.channel === util.channel)
        );
        if (!exp) {
          console.log(`    ${line}  → NOT in ground truth`);
        } else {
          const ok = checkUtilityDirection(util.value, exp);
          const def = _UTILITY_DEFAULTS[exp.fn] ?? 0;
          console.log(`    ${line}  → ${ok ? '✓' : '✗'} (${exp.direction} from default ${def})`);
        }
      }
    }

    const missing = gtPlugin.filter(e => {
      const key = `${e.channel}::${e.plugin}::${e.param}`;
      const found = calls.some(c => { const p = parsePluginCall(c); return p && `${p.channel}::${p.plugin}::${p.param}` === key; });
      return !found;
    });
    const missingUtil = gtUtility.filter(e => {
      return !calls.some(c => {
        const u = parseUtilityCall(c);
        return u && u.fn === e.fn && (e.channel === null ? u.channel === null : u.channel === e.channel);
      });
    });
    if (missing.length)    missing.forEach(e    => console.log(`    (missing) ${e.channel} ${e.plugin}.${e.param}  expected: ${e.direction}`));
    if (missingUtil.length) missingUtil.forEach(e => console.log(`    (missing) ${e.fn}(${e.channel ?? 'global'})  expected: ${e.direction}`));
  }

  // ── Test 1: Perfect response ─────────────────────────────────────────────
  const gt1 = SUBJECTIVE_SESSIONS[0][0]; // "make the kick darker"
  const perfect = {
    status: 'ok', tier: 1,
    calls: [
      "pluginSetParam('kick', 'eq', 'Band8_Frequency', 16000)",
      "pluginSetParam('kick', 'eq', 'Band2_Gain', 3)",
      "pluginSetParam('kick', 'reverb', 'Mix', 15)",
      "pluginSetParam('kick', 'reverb', 'DecayTime', 2.0)",
      "setVelocity('kick', 0.7)",
    ],
  };
  const r1 = scoreSubjective(perfect, gt1);
  console.log(`\n=== Test 1: Perfect response — "${gt1.cmd}" ===`);
  printCalls('', perfect.calls, gt1);
  console.log(`  pluginCoverage: ${r1.pluginCoverage}       (expect 1)`);
  console.log(`  pluginDirAcc:   ${r1.pluginDirAcc}         (expect 1)`);
  console.log(`  paramJaccard:   ${r1.paramJaccard}         (expect 1)`);

  // ── Test 2: Wrong direction on one param ─────────────────────────────────
  const wrongDir = {
    status: 'ok', tier: 3,
    calls: [
      "pluginSetParam('kick', 'eq', 'Band8_Frequency', 20000)", // wrong: should decrease
      "pluginSetParam('kick', 'eq', 'Band2_Gain', 3)",
      "pluginSetParam('kick', 'reverb', 'Mix', 15)",
      "pluginSetParam('kick', 'reverb', 'DecayTime', 2.0)",
      "setVelocity('kick', 0.7)",
    ],
  };
  const r2 = scoreSubjective(wrongDir, gt1);
  console.log(`\n=== Test 2: Wrong direction on Band8_Frequency — "${gt1.cmd}" ===`);
  printCalls('', wrongDir.calls, gt1);
  console.log(`  pluginDirAcc: ${r2.pluginDirAcc.toFixed(4)}  (expect 0.8 — 4/5 correct; merged: Band8_Freq wrong, utility correct)`);

  // ── Test 3: Partial response ──────────────────────────────────────────────
  const partial = {
    status: 'ok', tier: 2,
    calls: [
      "pluginSetParam('kick', 'eq', 'Band8_Frequency', 16000)",
      "pluginSetParam('kick', 'reverb', 'Mix', 15)",
    ],
  };
  const r3 = scoreSubjective(partial, gt1);
  console.log(`\n=== Test 3: Partial (2 of 4 plugin calls, no utility) — "${gt1.cmd}" ===`);
  printCalls('', partial.calls, gt1);
  console.log(`  pluginCoverage:  ${r3.pluginCoverage.toFixed(4)}  (expect 0.4 — 2 of 5 covered: 4 plugin + 1 utility expected)`);
  console.log(`  paramJaccard:    ${r3.paramJaccard.toFixed(4)}    (expect 0.5 — plugin calls only)`);

  // ── Test 4: set_absolute + edge case ─────────────────────────────────────
  const gt4 = SUBJECTIVE_SESSIONS[0][4]; // "make the kick brighter"
  const absTest = {
    status: 'ok', tier: 1,
    calls: [
      "pluginSetParam('kick', 'eq', 'Band4_Frequency', 6000)",  // set_absolute=6000 ✓
      "pluginSetParam('kick', 'eq', 'Band8_Frequency', 21000)", // increase from 18000 ✓
      "pluginSetParam('kick', 'eq', 'Band2_Gain', -2)",         // decrease from 0 ✓
      "pluginSetParam('kick', 'eq', 'Band4_Gain', 2)",          // increase from 0 ✓
      "pluginSetParam('kick', 'reverb', 'Mix', 0)",             // decrease from 0 — now passes (0 <= 0)
      "setVelocity('kick', 0.9)",                               // increase from 0.8 ✓
    ],
  };
  const r4 = scoreSubjective(absTest, gt4);
  console.log(`\n=== Test 4: set_absolute + edge case — "${gt4.cmd}" ===`);
  printCalls('', absTest.calls, gt4);
  console.log(`  pluginCoverage: ${r4.pluginCoverage.toFixed(4)}  (expect 1 — all 5 covered)`);
  console.log(`  pluginDirAcc:   ${r4.pluginDirAcc.toFixed(4)}    (expect 1.0 — Mix=0 <= default 0 now passes)`);

  // ── Test 5: setBpm global utility ─────────────────────────────────────────
  const gt5 = { cmd: 'the beat should be slower', ...makeExpected('slower', []) };
  const bpmTest = {
    status: 'ok', tier: 1,
    calls: ["setBpm(110)"],  // 110 < 120 ✓ decrease
  };
  const r5 = scoreSubjective(bpmTest, gt5);
  console.log(`\n=== Test 5: setBpm global — "${gt5.cmd}" ===`);
  printCalls('', bpmTest.calls, gt5);
  console.log(`  pluginCoverage: ${r5.pluginCoverage}  (expect 1 — 1 utility call covered of 1 expected)`);
  console.log(`  pluginDirAcc:   ${r5.pluginDirAcc}    (expect 1)`);

  // ── Aggregate ─────────────────────────────────────────────────────────────
  const agg = aggregateSubjective([r1, r2, r3, r4, r5]);
  console.log(`\n=== Aggregate across 5 tests ===`);
  console.log(`  total:            ${agg.total}  (expect 5)`);
  console.log(`  avg pluginDirAcc: ${agg.all.pluginDirAcc.toFixed(4)}`);
  console.log(`  tierBreakdown:    `, agg.all.tierBreakdown);
}

module.exports = { scoreSubjective, aggregateSubjective, parsePluginCall, parseUtilityCall };
