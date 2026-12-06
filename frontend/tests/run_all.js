// Aggregate test runner — `node frontend/tests/run_all.js` from anywhere.
// Runs every NN_*.js suite in this directory in order, prints one line per
// suite, and exits non-zero if any failed (audit lead: there was no single
// command to run the whole suite).

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const suites = fs.readdirSync(dir)
  .filter(f => /^\d{2}_.*\.js$/.test(f))
  .sort();

let failed = 0;
for (const f of suites) {
  const r = spawnSync(process.execPath, [path.join(dir, f)], { encoding: 'utf8' });
  const ok = r.status === 0;
  if (!ok) failed++;
  const tail = (r.stdout + r.stderr).trim().split('\n').pop();
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f}  — ${tail}`);
  if (!ok) {
    console.log((r.stdout + r.stderr).split('\n').map(l => '    ' + l).join('\n'));
  }
}

console.log(`\n${suites.length - failed}/${suites.length} suites passed`);
process.exit(failed ? 1 : 0);
