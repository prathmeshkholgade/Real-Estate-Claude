import { defineConfig, devices } from '@playwright/test';

import { E2E_WEB_URL as webURL, E2E_API_URL as apiURL, repoRoot } from './env.js';

const webPort = new URL(webURL).port;
const apiPort = new URL(apiURL).port;

export default defineConfig({
  testDir: './tests',
  // Migrates and seeds the *_test database (reference + Greenfield sample + e2e fixtures).
  globalSetup: './global-setup.js',
  globalTeardown: './global-teardown.js',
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
      // A high per-IP auth limit so the journeys never get 429 (AUTH-BR-37); backend/.env untouched.
      // The bare host (localhost) is the seeded Greenfield school and <slug>.localhost any other
      // school (AUTH-001); test env only, never in backend/.env for production.
      env: {
        PORT: apiPort,
        LOG_LEVEL: 'warn',
        AUTH_RATE_LIMIT_MAX: '10000',
        APP_BASE_DOMAIN: 'localhost',
        DEFAULT_SCHOOL_SLUG: 'greenfield',
        // The test-only hook that reads the latest two-step code (AUTH-004); NODE_ENV=test only.
        ENABLE_TEST_HOOKS: 'true',
      },
      // Never reuse an API that is already running: it would not have the env above.
      reuseExistingServer: false,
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
