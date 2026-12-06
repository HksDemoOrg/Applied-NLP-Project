const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js', route =>
    route.fulfill({ path: path.resolve(__dirname, '../../node_modules/tone/build/Tone.js') })
  );
});

test('repairs an unknown reverb parameter and changes only the kick mix', async ({ page }) => {
  const requests = [];
  const parameters = ['Wet', 'Mix'];

  await page.addInitScript(() => sessionStorage.setItem('GEMINI_API_KEY', 'browser-test'));
  await page.route('https://generativelanguage.googleapis.com/**', async route => {
    const parameter = parameters[requests.length];
    requests.push(route.request().postDataJSON());
    if (!parameter) {
      await route.abort();
      return;
    }
    const text = `pluginSetParam('kick', 'reverb', '${parameter}', 25)`;
    await route.fulfill({ json: { candidates: [{ content: { parts: [{ text }] } }] } });
  });

  await page.goto('/index.html');
  await page.waitForFunction(() => Boolean(toneNodes.kick?.reverb && projectState.plugins?.kick));
  const readMix = () => page.evaluate(() => ({
    kick: projectState.plugins.kick.reverb.params.Mix,
    snare: projectState.plugins.snare.reverb.params.Mix,
    wet: toneNodes.kick.reverb.wet.value,
  }));
  expect(await readMix()).toEqual({ kick: 0, snare: 0, wet: 0 });

  const input = page.locator('#voiceInput');
  await input.fill('set kick reverb wet to 25');
  await input.press('Enter');
  await page.waitForFunction(() => lastSteTrace?.attempts[1]?.ok === true);
  expect(requests).toHaveLength(2);
  const feedback = requests[1].contents.at(-1).parts[0].text;
  expect(feedback).toContain("Unknown parameter 'Wet'");
  expect(feedback).toContain('Mix');

  const after = await readMix();
  expect(after.kick).toBe(25);
  expect(after.snare).toBe(0);
  expect(after.wet).toBeCloseTo(0.378929, 5);
});

test('preserves kick reverb when a later edit in the same plan fails', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => Boolean(toneNodes.kick?.reverb && projectState.plugins?.kick));
  const readKick = () => page.evaluate(() => ({
    mix: projectState.plugins.kick.reverb.params.Mix,
    wet: toneNodes.kick.reverb.wet.value,
  }));

  const before = await readKick();
  expect(before).toEqual({ mix: 0, wet: 0 });
  const result = await page.evaluate(() => executeCode(`
    pluginSetParam('kick', 'reverb', 'Mix', 25);
    pluginSetParam('kick', 'reverb', 'Wet', 50);
  `));

  expect(result.ok).toBe(false);
  expect(result.error).toContain("Unknown parameter 'Wet'");
  expect(await readKick()).toEqual(before);
});
