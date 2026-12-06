// Unit tests for generate.js parsing: which commands route to fal generation,
// BPM extraction / genre defaults, and the prompt sent to fal.
const vm   = require('vm');
const fs   = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failures = 0;
function eq(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? '✓' : '✗'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` — expected ${JSON.stringify(expected)}`}`);
  if (!ok) failures++;
}

const ctx = { console, Math, JSON, String, parseInt, LOGIC_LM_URL: 'http://localhost:5000/command',
              TIMELINE_S: 16, bpm: 120 };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(`${root}/generate.js`, 'utf-8'), ctx);

console.log('--- routing ---');
const yes = ['generate a dark trap beat, 140 bpm', 'Generate lofi drums', '/gen house groove',
             'make me a boom bap beat', 'create a lofi beat', 'generate a lofi loop', 'make a trap beat at 150',
             'cook up a drill beat', 'give me a new afrobeats groove'];
const no  = ['make the drums punchier', 'make it darker', 'make the kick louder',
             'use the drums from thriller', 'create more space on the snare', 'add reverb to the snare',
             'make a pattern on the kick', 'generator noise on the hats',
             'make a loop on track 2', 'record a loop', 'create a new track'];
yes.forEach(c => eq(`generate: "${c}"`, ctx.isGenerateRequest(c), true));
no.forEach(c  => eq(`not generate: "${c}"`, ctx.isGenerateRequest(c), false));

console.log('--- bpm ---');
eq('explicit 140 bpm',        ctx.parseGenerateBpm('dark trap beat, 140 bpm'), 140);
eq('explicit "at 150"',       ctx.parseGenerateBpm('make a trap beat at 150'), 150);
eq('genre default lofi',      ctx.parseGenerateBpm('lofi chill beat'), 80);
eq('genre default house',     ctx.parseGenerateBpm('deep house groove'), 124);
eq('genre default dnb',       ctx.parseGenerateBpm('drum and bass loop'), 174);
eq('808 is not a bpm',        ctx.parseGenerateBpm('beat with 808 bass'), 120);
eq('out of range falls back', ctx.parseGenerateBpm('beat at 400 bpm'), 120);

console.log('--- prompt ---');
eq('strip "generate a"',  ctx.generatePromptFromCmd('generate a dark trap beat, 140 bpm'), 'dark trap beat, 140 bpm');
eq('strip "make me a"',   ctx.generatePromptFromCmd('make me a boom bap beat'), 'boom bap beat');
eq('strip "/gen"',        ctx.generatePromptFromCmd('/gen house groove'), 'house groove');

console.log('--- loop length ---');
eq('8 bars @120 = 16s', ctx.loopSecondsAt(120), 16);
eq('8 bars @80 = 24s',  ctx.loopSecondsAt(80), 24);

console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
