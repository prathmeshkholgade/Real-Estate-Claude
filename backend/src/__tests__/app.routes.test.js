import request from 'supertest';
import { Router } from 'express';
import { ERROR_CODES, Joi, commonMessages, paginationQuerySchema } from '@real-estate/shared';
import { createApp } from '../app.js';
import { sequelize } from '../models/index.js';
import { validate } from '../middlewares/validate.js';
import { authenticate, authorize } from '../middlewares/authenticate.js';
import { signAccessToken } from '../utils/jwt.js';
import { AppError } from '../utils/AppError.js';

// Test-only routes, so the error contract can be checked before any real module exists.
const testRoutes = Router();
testRoutes.get('/__test/items', validate({ query: paginationQuerySchema }), (req, res) =>
  res.json({ success: true, data: req.validated.query }),
);
testRoutes.post(
  '/__test/items',
  validate({ body: Joi.object({ page: paginationQuerySchema.extract('page') }) }),
  (req, res) => res.status(201).json({ success: true, data: req.validated.body }),
);
testRoutes.get('/__test/admin', authenticate, authorize('admin'), (req, res) =>
  res.json({ success: true, data: req.user }),
);
testRoutes.get('/__test/locked', () => {
  throw new AppError('ACCOUNT_LOCKED', { details: { unlockAt: '2026-12-01T05:15:00.000Z' } });
});
testRoutes.get('/__test/boom', () => {
  throw new Error('secret internal detail');
});

const app = createApp({ extraRoutes: testRoutes });

afterAll(() => sequelize.close());

describe('GET /api/health', () => {
  test('returns 200 with the API and database up', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: 'ok', database: 'up' } });
  });

  test('sets security headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('404', () => {
  test('unknown route returns the NOT_FOUND shape', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: ERROR_CODES.NOT_FOUND.code, message: commonMessages.routeNotFound },
    });
  });
});

describe('422 validation shape', () => {
  test('valid query passes with parsed values', async () => {
    const res = await request(app).get('/api/__test/items?page=2&pageSize=10');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ page: 2, pageSize: 10 });
  });

  test('invalid query returns VALIDATION_ERROR with shared messages per field', async () => {
    const res = await request(app).get('/api/__test/items?page=0&pageSize=101');
    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: commonMessages.invalidInput,
        fields: { page: [commonMessages.page.min], pageSize: [commonMessages.pageSize.max] },
      },
    });
  });

  test('unknown body keys are rejected with the unknownField message', async () => {
    const res = await request(app).post('/api/__test/items').send({ page: 1, role: 'admin' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ role: [commonMessages.unknownField] });
  });

  test('malformed JSON returns 422 with the invalidJson message', async () => {
    const res = await request(app)
      .post('/api/__test/items')
      .set('Content-Type', 'application/json')
      .send('{"page":');
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: commonMessages.invalidJson,
    });
  });
});

describe('authenticate + authorize', () => {
  test('no token returns 401 UNAUTHORIZED', async () => {
    const res = await request(app).get('/api/__test/admin');
    expect(res.status).toBe(401);
    expect(res.body.error).toEqual({ code: 'UNAUTHORIZED', message: commonMessages.unauthorized });
  });

  test('invalid token returns 401', async () => {
    const res = await request(app).get('/api/__test/admin').set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
  });

  test('wrong role returns 403 FORBIDDEN', async () => {
    const token = signAccessToken({ userId: 7, roles: ['buyer'] });
    const res = await request(app).get('/api/__test/admin').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toEqual({ code: 'FORBIDDEN', message: commonMessages.forbidden });
  });

  test('matching role passes and exposes req.user', async () => {
    const token = signAccessToken({ userId: 7, roles: ['admin'] });
    const res = await request(app).get('/api/__test/admin').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: 7, schoolId: null, roles: ['admin'] });
  });

  test('req.user carries the school from the token (AUTH-TC-060)', async () => {
    const token = signAccessToken({ userId: 7, schoolId: 3, roles: ['admin'] });
    const res = await request(app).get('/api/__test/admin').set('Authorization', `Bearer ${token}`);
    expect(res.body.data).toEqual({ id: 7, schoolId: 3, roles: ['admin'] });
  });
});

describe('auth error codes in the shared shape (AUTH-TC-061)', () => {
  test('an AppError with details returns status, code, shared message and details', async () => {
    const res = await request(app).get('/api/__test/locked');
    expect(res.status).toBe(423);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ACCOUNT_LOCKED',
        message: ERROR_CODES.ACCOUNT_LOCKED.message,
        details: { unlockAt: '2026-12-01T05:15:00.000Z' },
      },
    });
  });
});

describe('500', () => {
  test('unexpected errors return INTERNAL_ERROR without leaking details', async () => {
    const res = await request(app).get('/api/__test/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: commonMessages.internalError },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
