import { defineConfig, devices } from '@playwright/test';

import { E2E_WEB_URL as webURL, E2E_API_URL as apiURL, repoRoot } from './env.js';

const webPort = new URL(webURL).port;
const apiPort = new URL(apiURL).port;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: webURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Backend on the *_test database (NODE_ENV=test) and the Vite dev server proxying /api to it.
  webServer: [
    {
      command: 'npm run start:e2e -w backend',
      cwd: repoRoot,
      url: `${apiURL}/api/health`,
      env: { PORT: apiPort, LOG_LEVEL: 'warn' },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run dev -w frontend',
      cwd: repoRoot,
      url: webURL,
      env: { WEB_PORT: webPort, API_PROXY_TARGET: apiURL },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
