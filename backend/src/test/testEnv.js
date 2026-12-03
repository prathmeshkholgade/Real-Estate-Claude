// Jest setupFiles: runs in every test worker before any test file imports config/env.js. Values in
// process.env win over backend/.env (config/loadEnv.cjs), so this changes the test run only and
// never the file. Normal tests must never hit the per-IP auth limit (AUTH-BR-37); the one 429 test
// builds its own limiter with a small limit (middlewares/__tests__/rateLimiter.test.js).
process.env.AUTH_RATE_LIMIT_MAX = '10000';
// The test-only hooks (two-step code for Playwright, AUTH-004) need this second opt-in; the Jest
// suites use them too (twoStep.routes.test.js).
process.env.ENABLE_TEST_HOOKS = 'true';
