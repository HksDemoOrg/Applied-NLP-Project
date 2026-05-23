#!/usr/bin/env node
// extract_paths.js — convert dual_X.jsonl files into path-based JSONL files
// that compare_dual_results.js can read.
//
// Usage:
//   node extract_paths.js <dual-dir> <out-dir>
//
// Reads:  <dual-dir>/dual_a.jsonl   (func-baseline + subj-baseline)
//         <dual-dir>/dual_b.jsonl   (func-ste      + subj-baseline)
//         <dual-dir>/dual_c.jsonl   (func-baseline + subj-prolog)   optional
//         <dual-dir>/dual_d.jsonl   (func-ste      + subj-prolog)   optional
//
// Writes: <out-dir>/func_baseline.jsonl
//         <out-dir>/func_ste.jsonl
//         <out-dir>/subj_baseline.jsonl
//         <out-dir>/subj_prolog.jsonl   (only if c or d exists and has subjective results)
//
// If a source file is missing or incomplete, only the available paths are written.

const fs   = require('fs');
const path = require('path');

function readJsonl(filepath) {
  if (!fs.existsSync(filepath)) return [];
  return fs.readFileSync(filepath, 'utf8')
    .trim().split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

function writeJsonl(filepath, records) {
  fs.writeFileSync(filepath, records.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(`  wrote ${records.length} records → ${filepath}`);
}

function main() {
  const [,, dualDir, outDir] = process.argv;
  if (!dualDir || !outDir) {
    console.error('Usage: node extract_paths.js <dual-dir> <out-dir>');
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });

  const sources = {
    a: readJsonl(path.join(dualDir, 'dual_a.jsonl')),
    b: readJsonl(path.join(dualDir, 'dual_b.jsonl')),
    c: readJsonl(path.join(dualDir, 'dual_c.jsonl')),
    d: readJsonl(path.join(dualDir, 'dual_d.jsonl')),
  };

  function extract(lines, commandType) {
    return lines.filter(l => l.type === 'result' && l.commandType === commandType);
  }

  // func-baseline: from dual_a (func=/command-baseline)
  const funcBase = extract(sources.a, 'functional');
  // func-ste: from dual_b (func=/functional)
  const funcSte  = extract(sources.b, 'functional');
  // subj-baseline: from dual_a (subj=/command-baseline)
  const subjBase = extract(sources.a, 'subjective');
  // subj-prolog: prefer dual_c subj, fall back to dual_d subj
  const subjProl = extract(sources.c, 'subjective').length
    ? extract(sources.c, 'subjective')
    : extract(sources.d, 'subjective');

  const meta = (pathName, endpoint) => ({
    type: 'meta', path: pathName, endpoint,
    timestamp: new Date().toISOString(), source: 'extracted from dual_X.jsonl',
  });

  console.log('Extracting paths...');

  if (funcBase.length) {
    writeJsonl(path.join(outDir, 'func_baseline.jsonl'),
      [meta('func-baseline', '/command-baseline'), ...funcBase]);
  } else {
    console.log('  func_baseline: no data (dual_a.jsonl missing or empty)');
  }

  if (funcSte.length) {
    writeJsonl(path.join(outDir, 'func_ste.jsonl'),
      [meta('func-ste', '/functional'), ...funcSte]);
  } else {
    console.log('  func_ste: no data (dual_b.jsonl missing or empty)');
  }

  if (subjBase.length) {
    writeJsonl(path.join(outDir, 'subj_baseline.jsonl'),
      [meta('subj-baseline', '/command-baseline'), ...subjBase]);
  } else {
    console.log('  subj_baseline: no data (dual_a.jsonl missing or empty)');
  }

  if (subjProl.length) {
    writeJsonl(path.join(outDir, 'subj_prolog.jsonl'),
      [meta('subj-prolog', '/command'), ...subjProl]);
  } else {
    console.log('  subj_prolog: no data (need dual_c.jsonl or dual_d.jsonl with subjective results)');
  }

  console.log('\nDone. Available paths:');
  ['func_baseline','func_ste','subj_baseline','subj_prolog'].forEach(f => {
    const p = path.join(outDir, f + '.jsonl');
    if (fs.existsSync(p)) {
      const n = fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).length - 1;
      console.log(`  ✓ ${f}.jsonl  (${n} result records)`);
    } else {
      console.log(`  ✗ ${f}.jsonl  (missing)`);
    }
  });

  console.log('\nTo print Table 1:');
  console.log(`  node compare_dual_results.js ${outDir}`);
  console.log('Note: conditions (c) and (d) require subj_prolog.jsonl — run:');
  console.log(`  node run_path.js --path subj-prolog --out ${outDir}/subj_prolog.jsonl`);
}

main();
