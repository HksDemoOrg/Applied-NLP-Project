const { defineConfig } = require('@playwright/test');

const origin = 'http://127.0.0.1:18761';

module.exports = defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL: origin,
    launchOptions: {
      executablePath: process.env.JARVIS_CHROMIUM_PATH || undefined,
    },
  },
  webServer: {
    command: 'python3 -m http.server 18761 --bind 127.0.0.1 --directory frontend',
    url: origin + '/index.html',
  },
});
