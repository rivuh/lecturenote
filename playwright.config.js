// Browser tests for Lecture Notes. They run the real app (served by serve.py, with its security policy)
// in Chrome or Edge already installed on the computer, against a fake model server.
//   npm test                     Chrome
//   PW_CHANNEL=msedge npm test   Edge
import { defineConfig } from '@playwright/test';

export const APP_PORT = 8799;   // not 8765, so tests never touch your real lectures
export const MOCK_PORT = 11998;
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    channel: process.env.PW_CHANNEL || 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    { command: `${python} serve.py ${APP_PORT}`, url: `http://127.0.0.1:${APP_PORT}/`, reuseExistingServer: false, timeout: 60_000 },
    { command: `node tests/mock-model.js ${MOCK_PORT}`, url: `http://127.0.0.1:${MOCK_PORT}/api/version`, reuseExistingServer: false, timeout: 60_000 },
  ],
});
