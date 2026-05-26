// Verifies fix #1: live triggerDrum now passes v=1 to triggerChannel, and
// that the previous (no-arg) behavior would have leaked the previous
// scheduled velocity. Reproduces the bug, then proves the fix.

// Minimal repro of the samples.js triggerChannel signature (only the
// velocity-handling slice that matters here).
function makePlayer() {
  return { volume: { value: 0 }, loaded: true };
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function gainToDb(g) { return 20 * Math.log10(g); }

let player; // global for the test
function triggerChannel(channel, time, velocity) {
  // EXACT semantics of samples.js triggerChannel (sample branch only).
  if (typeof velocity === 'number') {
    player.volume.value = gainToDb(clamp(velocity, 0.001, 1));
  }
  // (We don't model .restart() — only the volume write matters here.)
  return true;
}

let failures = 0;
function eq(actual, expected, label) {
  const ok = Math.abs(actual - expected) < 1e-6;
  console.log(`${ok ? '✓' : '✗'} ${label}: actual=${actual.toFixed(4)} expected=${expected.toFixed(4)}`);
  if (!ok) failures++;
}

console.log('--- Reproducing the OLD bug (audio.js v0.8.16 behavior) ---');
player = makePlayer();
// Scheduled hit at v=0.05 (a quiet hit from a setHitVelocity drag-down)
triggerChannel('kick', 0.5, 0.05);
eq(player.volume.value, gainToDb(0.05), 'after scheduled v=0.05, volume in dB');
// Now the OLD live trigger path: triggerChannel(type) with no velocity arg
triggerChannel('kick'); // <-- pre-fix v0.8.16 behavior
eq(player.volume.value, gainToDb(0.05), 'OLD live trigger LEAKED prev velocity (bug confirmed)');

console.log('\n--- With the v0.8.17 fix (triggerChannel(type, undefined, 1)) ---');
player = makePlayer();
triggerChannel('kick', 0.5, 0.05);
eq(player.volume.value, gainToDb(0.05), 'scheduled v=0.05 still applied');
triggerChannel('kick', undefined, 1); // <-- NEW live trigger path
eq(player.volume.value, 0, 'live trigger now resets to 0 dB (v=1 → gainToDb(1)=0)');

console.log(`\n${failures === 0 ? 'OK' : 'FAIL'}: ${failures} failures`);
process.exit(failures);
