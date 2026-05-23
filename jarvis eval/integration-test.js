// integration-test.js — verify the runner pipeline with a fake Gemini.
// Tests both verbose+memory:on and the LLM-only baseline path.
const path = require('path');
const fs = require('fs');
const { buildContext } = require('./eval-loader');
const { SESSIONS } = require('./dataset');
const { scoreCommand } = require('./score');

// Fake fetch — returns canned LLM responses based on what's in the prompt.
// First call to a plugin-touching command returns a wrong-param guess to
// exercise the retry path; second call returns correct.
let callCount = 0;
const seenPromptsForCmd = new Map();

function mockFetch() {
  globalThis.fetch = async (url, opts) => {
    callCount++;
    const body = JSON.parse(opts.body);
    const userMsg = body.contents[body.contents.length - 1].parts[0].text;
    const cmd = userMsg.split('\n')[0];

    // Track how many times we've seen this command
    const n = (seenPromptsForCmd.get(cmd) || 0) + 1;
    seenPromptsForCmd.set(cmd, n);

    // Decide what to return based on command keywords
    let code;
    if (cmd.includes('reverb wet') || cmd.includes('reverb mix')) {
      // First attempt: try wrong param 'Wet'. Second: correct 'Mix'.
      code = n === 1 ? "pluginSetParam('kick', 'reverb', 'Wet', 25);"
                     : "pluginSetParam('kick', 'reverb', 'Mix', 25);";
    } else if (cmd.includes('reverb decay')) {
      code = n === 1 ? "pluginSetParam('kick', 'reverb', 'Decay', 3);"
                     : "pluginSetParam('kick', 'reverb', 'DecayTime', 3);";
    } else if (cmd.includes('reverb predelay')) {
      // succeed on first try
      code = "pluginSetParam('snare', 'reverb', 'PreDelay', 50);";
    } else if (cmd.includes('reverb size')) {
      code = "pluginSetParam('kick', 'reverb', 'Size', 70);";
    } else {
      // Default: succeed with a plausible call
      code = "pluginSetParam('kick', 'reverb', 'Mix', 50);";
    }

    return {
      json: async () => ({
        candidates: [{ content: { parts: [{ text: code }] } }]
      })
    };
  };
}

async function run() {
  // Need a placeholder env key to pass the runner's check
  process.env.GEMINI_API_KEY = 'fake-key-for-test';

  console.log('=== Integration test: STE + verbose + memory:on ===');
  mockFetch();
  callCount = 0;
  seenPromptsForCmd.clear();

  const handles = buildContext({
    srcDir: path.join(__dirname, '..', 'frontend'),
    discoveryMode: 'verbose',
    memoryEnabled: true,
  });

  // Run just session 1 (5 reverb commands)
  handles._resetState();
  const results = [];
  for (let pos = 0; pos < SESSIONS[0].length; pos++) {
    const gt = SESSIONS[0][pos];
    await handles.processFunctionalCmd(gt.cmd);
    const trace = handles.lastSteTrace;
    const lastAttempt = trace.attempts[trace.attempts.length - 1];
    const succAtt = trace.attempts.find(a => a.ok);
    const runResult = {
      ok: !!succAtt,
      error: succAtt ? null : (lastAttempt.error || 'unknown'),
      code: (succAtt || lastAttempt).code || '',
      attempts: trace.attempts.length,
    };
    const scored = scoreCommand(runResult, gt);
    results.push(scored);
    console.log(`  pos ${pos} [${gt.cmd}]: ok=${scored.ok} att=${scored.attempts} jacc=${scored.sigJaccard.toFixed(2)}`);
  }
  console.log(`Total LLM calls: ${callCount}`);
  console.log(`Memory state:`, JSON.stringify(handles.pluginMemory.data, null, 2).slice(0, 500));

  console.log('\n=== Integration test: LLM-only baseline ===');
  mockFetch();
  callCount = 0; seenPromptsForCmd.clear();

  const handlesB = buildContext({
    srcDir: path.join(__dirname, '..', 'frontend'),
    discoveryMode: 'verbose',
    memoryEnabled: false,
  });
  handlesB._resetState();
  for (let pos = 0; pos < 3; pos++) {
    const gt = SESSIONS[0][pos];
    const r = await handlesB.runBaselineCommand(gt.cmd);
    const scored = scoreCommand(r, gt);
    console.log(`  pos ${pos} [${gt.cmd}]: ok=${scored.ok} att=${r.attempts} jacc=${scored.sigJaccard.toFixed(2)}`);
  }
  console.log(`Baseline LLM calls: ${callCount}`);
}

run().catch(e => { console.error(e); process.exit(1); });
