// ─────────────────────────────────────────────
// score.js — extract pluginSetParam calls from executed code, score against
// ground truth.
//
// Headline metric: attempts-to-success (already in trace). This file produces
// the secondary semantic metrics — did the call signature match? Did the value
// move in the right direction?
// ─────────────────────────────────────────────

// Extract all pluginSetParam('ch','plugin','param', value) calls from a code string.
// Tolerates whitespace, single/double quotes, and arbitrary value expressions.
function extractCalls(code) {
  if (!code) return [];
  const re = /pluginSetParam\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]\s*,\s*([^)]+?)\s*\)/g;
  const calls = [];
  let m;
  while ((m = re.exec(code)) !== null) {
    let raw = m[4].trim();
    // Strip wrapping quotes if value is a string literal
    let value = raw;
    if (/^['"`].*['"`]$/.test(raw)) {
      value = raw.slice(1, -1);
    } else if (/^-?\d+(\.\d+)?$/.test(raw)) {
      value = parseFloat(raw);
    } else if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    calls.push({ channel: m[1], plugin: m[2], param: m[3], value, raw });
  }
  return calls;
}

function callKey(c) { return `${c.channel}::${c.plugin}::${c.param}`; }

function jaccard(predSet, gtSet) {
  if (predSet.size === 0 && gtSet.size === 0) return 1;
  const inter = new Set([...predSet].filter(x => gtSet.has(x)));
  const union = new Set([...predSet, ...gtSet]);
  return inter.size / union.size;
}

// Direction-aware value scoring: same sign of (value - default), magnitude within tolerance.
// We don't have plugin defaults here — caller passes them. Falls back to exact-match.
function valueScore(predValue, gtValue, defaultValue = null, magnitudeTolerance = 0.5) {
  if (typeof predValue !== typeof gtValue) {
    // Coerce numeric strings
    const p = parseFloat(predValue), g = parseFloat(gtValue);
    if (!isNaN(p) && !isNaN(g)) { predValue = p; gtValue = g; }
    else return { exact: predValue === gtValue, dirMatch: predValue === gtValue, magOk: predValue === gtValue };
  }
  if (typeof predValue === 'number' && typeof gtValue === 'number') {
    const exact = Math.abs(predValue - gtValue) < 0.001;
    let dirMatch = true;
    if (defaultValue !== null) {
      const pSign = Math.sign(predValue - defaultValue);
      const gSign = Math.sign(gtValue - defaultValue);
      dirMatch = pSign === gSign || pSign === 0 || gSign === 0;
    }
    const denom = defaultValue !== null ? Math.abs(gtValue - defaultValue) : Math.abs(gtValue);
    const magOk = denom < 0.001
      ? exact
      : Math.abs(predValue - gtValue) / Math.max(denom, 0.001) <= magnitudeTolerance;
    return { exact, dirMatch, magOk };
  }
  const exact = predValue === gtValue;
  return { exact, dirMatch: exact, magOk: exact };
}

// Score a single command result against ground truth.
// runResult: { ok, code, attempts, error }
// gt: { calls: [{channel, plugin, param, value, default?}], cmd }
function scoreCommand(runResult, gt) {
  const predCalls = extractCalls(runResult.code || '');
  const predKeys = new Set(predCalls.map(callKey));
  const gtKeys = new Set(gt.calls.map(callKey));

  const sigJaccard = jaccard(predKeys, gtKeys);
  const sigExact = predKeys.size === gtKeys.size && [...predKeys].every(k => gtKeys.has(k));

  // Value scoring on the intersection
  let valueExactCount = 0, valueDirCount = 0, valueMagCount = 0, valueDenom = 0;
  for (const gtCall of gt.calls) {
    const k = callKey(gtCall);
    if (!predKeys.has(k)) continue;
    const predCall = predCalls.find(c => callKey(c) === k);
    const v = valueScore(predCall.value, gtCall.value, gtCall.default ?? null);
    if (v.exact) valueExactCount++;
    if (v.dirMatch) valueDirCount++;
    if (v.magOk) valueMagCount++;
    valueDenom++;
  }

  return {
    cmd: gt.cmd,
    ok: !!runResult.ok,
    attempts: runResult.attempts,
    error: runResult.error || null,
    code: runResult.code || '',
    sigJaccard,
    sigExact,
    valueExact:    valueDenom > 0 ? valueExactCount / valueDenom : 0,
    valueDir:      valueDenom > 0 ? valueDirCount   / valueDenom : 0,
    valueMag:      valueDenom > 0 ? valueMagCount   / valueDenom : 0,
    predCalls,
    gtCalls: gt.calls,
  };
}

// Aggregate per-condition stats across all session results.
function aggregate(results) {
  const total = results.length;
  if (total === 0) return null;
  const succeeded = results.filter(r => r.ok);
  const sumAttempts = results.reduce((s, r) => s + r.attempts, 0);
  const sumAttemptsSuccess = succeeded.reduce((s, r) => s + r.attempts, 0);
  const sum = (key) => results.reduce((s, r) => s + (r[key] || 0), 0);
  return {
    total,
    successRate: succeeded.length / total,
    avgAttempts: sumAttempts / total,
    avgAttemptsOnSuccess: succeeded.length > 0 ? sumAttemptsSuccess / succeeded.length : null,
    avgSigJaccard: sum('sigJaccard') / total,
    sigExactRate:  sum('sigExact')   / total,
    avgValueExact: sum('valueExact') / total,
    avgValueDir:   sum('valueDir')   / total,
    avgValueMag:   sum('valueMag')   / total,
  };
}

// Per-position aggregation: for each position [0..N-1] within a session,
// average attempts. Reveals the memory contribution curve.
function attemptsByPosition(results) {
  const byPos = new Map();
  for (const r of results) {
    const arr = byPos.get(r.position) || [];
    arr.push(r.attempts);
    byPos.set(r.position, arr);
  }
  const positions = [...byPos.keys()].sort((a, b) => a - b);
  return positions.map(p => {
    const arr = byPos.get(p);
    const avg = arr.reduce((s, x) => s + x, 0) / arr.length;
    return { position: p, n: arr.length, avgAttempts: avg };
  });
}

module.exports = { extractCalls, scoreCommand, aggregate, attemptsByPosition, callKey };
