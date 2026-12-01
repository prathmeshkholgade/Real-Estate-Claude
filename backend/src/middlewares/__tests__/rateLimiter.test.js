// Per-IP auth rate limit (AUTH-BR-37). AUTH-TC-074; the per-IP key and TRUST_PROXY: AUTH-TC-101.
// The limiter is built and tested here; AUTH-002 attaches authLimiter to the sign-in routes.
import express, { Router } from 'express';
import request from 'supertest';
import { describe, expect, test } from '@jest/globals';
import { env } from '../../config/env.js';
import { createApp } from '../../app.js';
import { authLimiter, createRateLimiter } from '../rateLimiter.js';

const appWith = (limiter) => {
  const app = express();
  app.post('/limited', limiter, (_req, res) => res.json({ success: true, data: null }));
  return app;
};

describe('auth rate limiter (AUTH-TC-074)', () => {
  // The one test with a low limit: every other test runs with the raised test limit.
  test('going over the limit answers 429 with the shared TOO_MANY_REQUESTS body', async () => {
    const app = appWith(createRateLimiter({ limit: 2, windowMs: 60_000 }));
    expect((await request(app).post('/limited')).status).toBe(200);
    expect((await request(app).post('/limited')).status).toBe(200);
    const res = await request(app).post('/limited');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests, please try again later' },
    });
  });

  test('authLimiter uses AUTH_RATE_LIMIT_MAX per RATE_LIMIT_WINDOW_MS', async () => {
    const res = await request(appWith(authLimiter)).post('/limited');
    expect(res.status).toBe(200);
    expect(res.headers['ratelimit-policy']).toContain(
      `q=${env.AUTH_RATE_LIMIT_MAX}; w=${env.RATE_LIMIT_WINDOW_MS / 1000}`,
    );
  });

  test('Jest raises the auth limit so normal tests never get 429 (backend/.env untouched)', () => {
    expect(env.AUTH_RATE_LIMIT_MAX).toBe(10_000);
  });
});

describe('per-IP key follows TRUST_PROXY (AUTH-TC-101)', () => {
  // The real app (createApp) with a test route behind its own small limiter, so req.ip is decided
  // by the app's `trust proxy` setting exactly as for the sign-in routes.
  const appBehind = (trustProxy) =>
    createApp({
      trustProxy,
      extraRoutes: Router().post(
        '/__test/limited',
        createRateLimiter({ limit: 2, windowMs: 60_000 }),
        (_req, res) => res.json({ success: true, data: null }),
      ),
    });
  const postFrom = (app, ip) => request(app).post('/api/__test/limited').set('X-Forwarded-For', ip);

  test('trust proxy off: different X-Forwarded-For values share one counter (429 at limit + 1)', async () => {
    const app = appBehind(false);
    expect((await postFrom(app, '203.0.113.1')).status).toBe(200);
    expect((await postFrom(app, '203.0.113.2')).status).toBe(200);
    const third = await postFrom(app, '203.0.113.3');
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  test('trust proxy 1: each forwarded IP gets its own counter', async () => {
    const app = appBehind(1);
    expect((await postFrom(app, '203.0.113.1')).status).toBe(200);
    expect((await postFrom(app, '203.0.113.1')).status).toBe(200);
    expect((await postFrom(app, '203.0.113.1')).status).toBe(429);
    // Another client behind the same proxy is not affected.
    expect((await postFrom(app, '203.0.113.2')).status).toBe(200);
    expect((await postFrom(app, '203.0.113.2')).status).toBe(200);
    expect((await postFrom(app, '203.0.113.2')).status).toBe(429);
  });
});
