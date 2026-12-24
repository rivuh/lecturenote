// Browser tests for the React workspace, run against the production build in dist/ (npm test builds it first).
// workspace.spec.js uses the samples (?demo). saved.spec.js and edge.spec.js use the real app, served by ../serve.py.
//   npm test                     Chrome
//   PW_CHANNEL=msedge npm test   Edge (PW_CHANNEL=chrome,msedge runs both)
import { defineConfig } from '@playwright/test';

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

export default defineConfig({
  testDir: 'tests',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5199',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 8_000,
    trace: 'retain-on-failure',
  },
  projects: (process.env.PW_CHANNEL || 'chrome').split(',').map((channel) => ({ name: channel, use: { channel } })),
  webServer: [
    { command: 'npm run preview', url: 'http://127.0.0.1:5199/', reuseExistingServer: false, timeout: 60_000 },
    // Not 8765, so tests never touch your real lectures
    { command: `${python} serve.py 8798`, cwd: '..', url: 'http://127.0.0.1:8798/new/', reuseExistingServer: false, timeout: 60_000 },
  ],
});
