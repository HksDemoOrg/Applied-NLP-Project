// validate-dataset.js — verify every ground-truth call executes against the plugin stubs.
// Zero API calls. Run: node validate-dataset.js
const { buildContext } = require('./eval-loader');
const { SESSIONS } = require('./dataset');
const path = require('path');

const handles = buildContext({
  srcDir: path.join(__dirname, '..', 'frontend'),
  discoveryMode: 'verbose',
  memoryEnabled: false,
});

let passed = 0, failed = 0;
for (let s = 0; s < SESSIONS.length; s++) {
  for (let p = 0; p < SESSIONS[s].length; p++) {
    const { cmd, calls } = SESSIONS[s][p];
    handles._resetState();
    for (const c of calls) {
      const code = `pluginSetParam('${c.channel}', '${c.plugin}', '${c.param}', ${c.value})`;
      const result = handles.executeCode(code);
      if (result.ok) {
        passed++;
      } else {
        console.error(`FAIL  S${s+1} P${p+1}: ${code}`);
        console.error(`      ${result.error}`);
        failed++;
      }
    }
  }
}

console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed === 0) console.log('All ground-truth calls execute correctly ✓');
