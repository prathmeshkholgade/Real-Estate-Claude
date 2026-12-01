// Jest setupFiles: runs in every test worker before any test file imports config/env.js. Values in
// process.env win over backend/.env (config/loadEnv.cjs), so this changes the test run only and
// never the file. Normal tests must never hit the per-IP auth limit (AUTH-BR-37); the one 429 test
// builds its own limiter with a small limit (middlewares/__tests__/rateLimiter.test.js).
process.env.AUTH_RATE_LIMIT_MAX = '10000';
