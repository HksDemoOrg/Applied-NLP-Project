// Unit test: functional-path API-error classifier + demo seam (llm.js).
// Loads the real llm.js source in a vm sandbox and exercises the pure logic
// added for STE trace polish: HTTP/throw classification, the demo-trigger
// table, and the routing premise that demo triggers would otherwise misroute.

const vm = require('vm');
const fs = require('fs');

// llm.js has no top-level DOM execution; stub the few globals its declarations
// reference so the source evaluates cleanly. Functions we test are top-level
// `function` declarations, so they attach to the sandbox context.
const ctx = { console, JSON };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${__dirname}/../llm.js`, 'utf-8'), ctx);

let failures = 0;
function eq(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` — expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}

// ── HTTP-error classification (fetch resolved, body carries data.error) ──
eq('429 → rate_limit',  ctx.classifyGeminiHttpError({ code: 429 }), 'rate_limit');
eq('503 → unavailable', ctx.classifyGeminiHttpError({ code: 503 }), 'unavailable');
eq('400 → api',         ctx.classifyGeminiHttpError({ code: 400 }), 'api');
eq('401 → api',         ctx.classifyGeminiHttpError({ code: 401 }), 'api');
eq('500 → api',         ctx.classifyGeminiHttpError({ code: 500 }), 'api');
eq('missing code → api', ctx.classifyGeminiHttpError({}), 'api');

// ── Thrown-error classification (fetch rejected: abort vs network) ──
const abortErr = new Error('aborted'); abortErr.name = 'AbortError';
eq('AbortError → timeout', ctx.classifyGeminiThrow(abortErr), 'timeout');
eq('TypeError → network',  ctx.classifyGeminiThrow(new TypeError('Failed to fetch')), 'network');
eq('null err → network',   ctx.classifyGeminiThrow(null), 'network');

// ── Every emitted kind must be renderable: it must exist in TIER_ERROR_LABEL.
// We can't load ui.js here (DOM), so assert against the known key set — the
// shared contract between llm.js (producer) and ui.js (consumer).
const TIER_ERROR_KINDS = ['timeout','quota','rate_limit','network','unavailable','api','prolog','retry'];
const produced = [
  ctx.classifyGeminiHttpError({ code: 429 }),
  ctx.classifyGeminiHttpError({ code: 503 }),
  ctx.classifyGeminiHttpError({ code: 400 }),
  ctx.classifyGeminiThrow(abortErr),
  ctx.classifyGeminiThrow(new TypeError('x')),
];
const allRenderable = produced.every(k => TIER_ERROR_KINDS.includes(k));
eq('all produced kinds exist in TIER_ERROR_LABEL', allRenderable, true);

// ── Demo-trigger table ──
eq('demo fn rate is a trigger',        !!ctx.demoFnTrigger('demo fn rate'), true);
eq('demo fn timeout is a throw-trigger', ctx.demoFnTrigger('demo fn timeout').throwName, 'AbortError');
eq('demo fn rate injects a 429 body',  ctx.demoFnTrigger('demo fn rate').body.code, 429);
eq('trigger match is case/space tolerant', !!ctx.demoFnTrigger('  DEMO FN RATE '), true);
eq('non-trigger → null',               ctx.demoFnTrigger('make the snare gritty'), null);

// A faithful demo runs the real classifier on its injected body — assert the
// label the rate trigger ultimately shows is the same the classifier produces.
eq('rate trigger body classifies as rate_limit',
   ctx.classifyGeminiHttpError(ctx.demoFnTrigger('demo fn rate').body), 'rate_limit');

// ── Routing premise: demo triggers would misroute without the override ──
// classifyCommand defaults to subjective, so these must NOT classify functional
// on their own — which is exactly why the dispatcher forces the path.
eq('demo fn rate would classify subjective (needs override)',
   ctx.classifyCommand('demo fn rate'), 'subjective');

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);