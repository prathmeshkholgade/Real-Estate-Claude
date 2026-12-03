// POST /api/auth/refresh and POST /api/auth/logout (AUTH-005, AUTH-BR-19..23, 36, 37) against the
// *_test database. Each run creates its own schools ("tc-sess-...") and accounts, signs them in
// through POST /api/auth/login, and deletes everything afterwards (sessions and tokens go with the
// accounts by ON DELETE CASCADE). AUTH-TC-245..
import { Writable } from 'node:stream';
import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { authMessages, commonMessages } from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { errorHandler } from '../../../middlewares/errorHandler.js';
import { createRateLimiter } from '../../../middlewares/rateLimiter.js';
import { models, sequelize } from '../../../models/index.js';
import { hashToken, verifyAccessToken } from '../../../utils/jwt.js';
import { REDACT, serializers } from '../../../utils/logger.js';
import { hashPassword } from '../../../utils/password.js';
import { createAuthRouter } from '../auth.routes.js';

const { School, User, UserRole, AuthEvent, SignInSession, RefreshToken } = models;
const app = createApp();
const PASSWORD = 'Correct-horse-42';
const UA = 'jest-session-test/1.0';
const HOUR_MS = 60 * 60 * 1000;
const SESSION_EXPIRED_BODY = {
  success: false,
  error: { code: 'SESSION_EXPIRED', message: authMessages.errors.sessionExpired },
};

const stamp = Date.now().toString(36);
const schoolIds = [];
let passwordHash;
let schoolA;
let schoolB;

const randomLetters = (n) =>
  Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
    '',
  );

const makeSchool = async (tag, shortName) => {
  const school = await School.create({
    slug: `tc-sess-${tag}-${stamp}`,
    code: `TS${randomLetters(6)}`,
    name: `Session Test School ${tag.toUpperCase()}`,
    shortName,
  });
  schoolIds.push(school.id);
  return school;
};

let seq = 0;
const makeAccount = async (school, roles = ['teacher']) => {
  seq += 1;
  const user = await User.create({
    schoolId: school.id,
    fullName: `Session Person ${seq}`,
    email: `tc-sess-${seq}-${stamp}@example.test`,
    staffId: `TCS-${stamp}-${seq}`.toUpperCase().slice(0, 20),
    passwordHash,
  });
  for (const role of roles) await User.assignRole(user.id, role);
  return user;
};

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  schoolA = await makeSchool('a', 'Alpha');
  schoolB = await makeSchool('b', 'Beta');
});

afterAll(async () => {
  const userIds = (await User.findAll({ where: { schoolId: schoolIds }, attributes: ['id'] })).map(
    (u) => u.id,
  );
  await AuthEvent.destroy({ where: { schoolId: schoolIds } });
  await AuthEvent.destroy({ where: { userId: userIds } });
  await User.destroy({ where: { id: userIds } });
  await School.destroy({ where: { id: schoolIds } });
  await sequelize.close();
});

const hostOf = (school) => `${school.slug}.${env.APP_BASE_DOMAIN}`;
const refreshCookieOf = (res) =>
  (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
const cookieValue = (cookie) => decodeURIComponent(cookie.split(';')[0].split('=')[1]);
const attributes = (cookie) => cookie.split(';').map((p) => p.trim().toLowerCase());
const expiresOf = (cookie) => {
  const attr = attributes(cookie).find((a) => a.startsWith('expires='));
  return attr ? new Date(attr.slice('expires='.length)) : null;
};
const expectCleared = (res) => {
  const cookie = refreshCookieOf(res);
  expect(cookie).toBeDefined();
  expect(cookieValue(cookie)).toBe('');
  const attrs = attributes(cookie);
  expect(attrs).toContain('path=/api/auth');
  expect(attrs).toContain('httponly');
  expect(attrs).toContain('samesite=strict');
  expect(attrs.some((a) => a.startsWith('domain='))).toBe(false);
  expect(expiresOf(cookie).getTime()).toBe(0);
};

const signIn = async (user, { school = schoolA, keepLoggedIn = false, cookie } = {}) => {
  const req = request(app)
    .post('/api/auth/login')
    .set('Host', hostOf(school))
    .set('User-Agent', UA);
  if (cookie !== undefined) req.set('Cookie', `refresh_token=${cookie}`);
  const res = await req.send({ identifier: user.email, password: PASSWORD, keepLoggedIn });
  expect(res.status).toBe(200);
  return cookieValue(refreshCookieOf(res));
};

const post = (path, token, { school = schoolA, agent = app } = {}) => {
  const req = request(agent).post(path).set('Host', hostOf(school)).set('User-Agent', UA);
  return token === undefined ? req : req.set('Cookie', `refresh_token=${token}`);
};
const refresh = (token, options) => post('/api/auth/refresh', token, options);
const logout = (token, options) => post('/api/auth/logout', token, options);

const sessionOf = async (token) => {
  const row = await RefreshToken.findOne({ where: { tokenHash: hashToken(token) }, raw: true });
  return SignInSession.findByPk(row.signInSessionId, { raw: true });
};
const tokensOf = (signInSessionId) =>
  RefreshToken.findAll({ where: { signInSessionId }, order: [['id', 'ASC']], raw: true });
const eventsOf = (userId) =>
  AuthEvent.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
const typesOf = async (userId) => (await eventsOf(userId)).map((e) => e.eventType);

describe('POST /api/auth/refresh rotates the token (AUTH-TC-245)', () => {
  test('200 { accessToken, user } and a new cookie; the old token is stored as replaced', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const before = await sessionOf(token);

    const res = await refresh(token);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Object.keys(res.body.data).sort()).toEqual(['accessToken', 'user']);
    const payload = verifyAccessToken(res.body.data.accessToken);
    expect(payload.sub).toBe(String(user.id));
    expect(payload.schoolId).toBe(schoolA.id);
    expect(payload.roles).toEqual(['teacher']);
    expect(res.body.data.user).toMatchObject({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      roles: ['teacher'],
      permissions: expect.arrayContaining(['students.view']),
      school: { id: schoolA.id, slug: schoolA.slug, shortName: 'Alpha' },
    });

    const cookie = refreshCookieOf(res);
    const next = cookieValue(cookie);
    expect(next).not.toBe(token);
    const attrs = attributes(cookie);
    expect(attrs).toContain('httponly');
    expect(attrs).toContain('path=/api/auth');
    expect(attrs).toContain('samesite=strict');
    expect(attrs.some((a) => a.startsWith('domain='))).toBe(false);
    expect(attrs.some((a) => a.startsWith('expires='))).toBe(false); // browser-session cookie
    expect(JSON.stringify(res.body)).not.toContain(next);
    expect(JSON.stringify(res.body)).not.toContain(token);

    const rows = await tokensOf(before.id);
    expect(rows).toHaveLength(2);
    const [old, fresh] = rows;
    expect(old.tokenHash).toBe(hashToken(token));
    expect(old.usedAt).not.toBeNull();
    expect(old.replacedById).toBe(fresh.id);
    expect(fresh.tokenHash).toBe(hashToken(next));
    expect(fresh.usedAt).toBeNull();
    expect(fresh.expiresAt.getTime()).toBe(before.expiresAt.getTime());
    const after = await SignInSession.findByPk(before.id, { raw: true });
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime());
    expect(after.revokedAt).toBeNull();
    expect(await typesOf(user.id)).toEqual(['login_succeeded']);
  });
});

describe('the session end never moves; keepLoggedIn stays persistent (AUTH-TC-246)', () => {
  test('three refreshes with "Keep me logged in": every cookie expires at the 30-day session end', async () => {
    const user = await makeAccount(schoolA);
    let token = await signIn(user, { keepLoggedIn: true });
    const session = await sessionOf(token);
    expect(Boolean(session.keepLoggedIn)).toBe(true);
    for (let i = 0; i < 3; i += 1) {
      const res = await refresh(token);
      expect(res.status).toBe(200);
      const cookie = refreshCookieOf(res);
      expect(expiresOf(cookie).getTime()).toBe(session.expiresAt.getTime());
      token = cookieValue(cookie);
    }
    const rows = await tokensOf(session.id);
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row.expiresAt.getTime()).toBe(session.expiresAt.getTime());
    const after = await SignInSession.findByPk(session.id, { raw: true });
    expect(after.expiresAt.getTime()).toBe(session.expiresAt.getTime());
  });

  test('without it, the rotated cookie stays a browser-session cookie and the 12 h end stays', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const session = await sessionOf(token);
    const res = await refresh(token);
    expect(expiresOf(refreshCookieOf(res))).toBeNull();
    const second = await refresh(cookieValue(refreshCookieOf(res)));
    expect(second.status).toBe(200);
    expect(expiresOf(refreshCookieOf(second))).toBeNull();
    expect((await SignInSession.findByPk(session.id, { raw: true })).expiresAt.getTime()).toBe(
      session.expiresAt.getTime(),
    );
  });
});

describe('reusing a replaced token ends the whole session (AUTH-TC-247, AUTH-BR-21)', () => {
  test('401 SESSION_EXPIRED, cookie cleared, session revoked, refresh_token_reused recorded', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const first = await refresh(token);
    const newest = cookieValue(refreshCookieOf(first));

    const res = await refresh(token);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
    const session = await sessionOf(token);
    expect(session.revokedAt).not.toBeNull();
    expect(session.revokeReason).toBe('refresh_token_reused');
    const events = await eventsOf(user.id);
    expect(events.map((e) => e.eventType)).toEqual(['login_succeeded', 'refresh_token_reused']);
    expect(events[1]).toMatchObject({ schoolId: schoolA.id, userAgent: UA, reason: null });
    expect(events[1].ipAddress).toMatch(/127\.0\.0\.1|::1/);

    // The newest token of the chain is refused too, and nothing more is recorded.
    const after = await refresh(newest);
    expect(after.status).toBe(401);
    expect(after.body).toEqual(SESSION_EXPIRED_BODY);
    expect(await typesOf(user.id)).toEqual(['login_succeeded', 'refresh_token_reused']);
  });
});

describe('refresh refusals: 401 SESSION_EXPIRED and the cookie cleared (AUTH-TC-248..252)', () => {
  test.each([
    ['no cookie', undefined],
    ['an empty cookie', ''],
    ['an unknown token', 'eyJhbGciOiJIUzI1NiJ9.e30.not-a-real-token'],
  ])('%s (AUTH-TC-248)', async (_name, token) => {
    const res = await refresh(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
  });

  test('the session passed its end: refused, not revoked, nothing recorded (AUTH-TC-249)', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const session = await sessionOf(token);
    const now = Date.now();
    // UTC text: a raw-query Date replacement is written in the machine's local time zone.
    const utc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    await sequelize.query(
      'UPDATE sign_in_sessions SET created_at = ?, expires_at = ? WHERE id = ?',
      { replacements: [utc(now - 13 * HOUR_MS), utc(now - HOUR_MS), session.id] },
    );
    const res = await refresh(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
    const after = await SignInSession.findByPk(session.id, { raw: true });
    expect(after.revokedAt).toBeNull();
    expect(await tokensOf(session.id)).toHaveLength(1);
    expect(await typesOf(user.id)).toEqual(['login_succeeded']);
  });

  test('a revoked session (after logout) is refused (AUTH-TC-250)', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    expect((await logout(token)).status).toBe(204);
    const res = await refresh(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
    expect((await sessionOf(token)).revokeReason).toBe('logout');
  });

  test('a disabled account is refused, the token is not rotated (AUTH-TC-251, AUTH-BR-23)', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    await User.update({ status: 'disabled' }, { where: { id: user.id } });
    const res = await refresh(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
    const session = await sessionOf(token);
    expect(await tokensOf(session.id)).toHaveLength(1);
  });

  test('an account without a staff role any more is refused (AUTH-TC-251, AUTH-BR-23)', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    await UserRole.destroy({ where: { userId: user.id } });
    const res = await refresh(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
  });

  test("another school's token is refused there and still works at its own school (AUTH-TC-252)", async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const res = await refresh(token, { school: schoolB });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
    const session = await sessionOf(token);
    expect(session.revokedAt).toBeNull();
    expect(await tokensOf(session.id)).toHaveLength(1);
    expect(await AuthEvent.count({ where: { schoolId: schoolB.id } })).toBe(0);

    expect((await refresh(token)).status).toBe(200);
  });
});

describe('POST /api/auth/logout (AUTH-TC-253, 254)', () => {
  test('204, cookie cleared, only this session revoked, logout recorded; another device stays signed in', async () => {
    const user = await makeAccount(schoolA);
    const laptop = await signIn(user);
    const phone = await signIn(user, { keepLoggedIn: true });

    const res = await logout(laptop);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expectCleared(res);
    const ended = await sessionOf(laptop);
    expect(ended.revokedAt).not.toBeNull();
    expect(ended.revokeReason).toBe('logout');
    const other = await sessionOf(phone);
    expect(other.revokedAt).toBeNull();
    const events = await eventsOf(user.id);
    expect(events.map((e) => e.eventType)).toEqual([
      'login_succeeded',
      'login_succeeded',
      'logout',
    ]);
    expect(events[2]).toMatchObject({ schoolId: schoolA.id, userAgent: UA });

    expect((await refresh(laptop)).status).toBe(401);
    expect((await refresh(phone)).status).toBe(200);
  });

  test.each([
    ['no cookie', undefined],
    ['an unknown token', 'not-a-token'],
  ])('idempotent: %s -> 204 and the cookie cleared (AUTH-TC-254)', async (_name, token) => {
    const res = await logout(token);
    expect(res.status).toBe(204);
    expectCleared(res);
  });

  test('a second logout with the same cookie: 204, nothing more recorded (AUTH-TC-254)', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    expect((await logout(token)).status).toBe(204);
    expect((await logout(token)).status).toBe(204);
    expect(await typesOf(user.id)).toEqual(['login_succeeded', 'logout']);
  });

  test("another school's token: 204 there, its session untouched (AUTH-TC-254)", async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    expect((await logout(token, { school: schoolB })).status).toBe(204);
    expect((await sessionOf(token)).revokedAt).toBeNull();
    expect(await typesOf(user.id)).toEqual(['login_succeeded']);
  });
});

describe('simultaneous refreshes (AUTH-TC-255, 256)', () => {
  test('the same token twice at once: exactly one 200, the other is reuse (401), no 500 (AUTH-TC-255)', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const results = await Promise.all([refresh(token), refresh(token)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 401]);
    const loser = results.find((r) => r.status === 401);
    expect(loser.body).toEqual(SESSION_EXPIRED_BODY);
    // db.md "Refresh rotation": the second use of a replaced token is reuse, so the session ends
    // (the winner's new token stops working too) and the event is recorded once.
    const session = await sessionOf(token);
    expect(session.revokeReason).toBe('refresh_token_reused');
    expect(await typesOf(user.id)).toEqual(['login_succeeded', 'refresh_token_reused']);
    const winner = results.find((r) => r.status === 200);
    expect((await refresh(cookieValue(refreshCookieOf(winner)))).status).toBe(401);
  });

  test('different accounts refreshing at the same time: all 200, no deadlock (AUTH-TC-256)', async () => {
    const users = await Promise.all(Array.from({ length: 6 }, () => makeAccount(schoolA)));
    let tokens = await Promise.all(users.map((u) => signIn(u)));
    for (let round = 0; round < 3; round += 1) {
      const results = await Promise.all(tokens.map((t) => refresh(t)));
      expect(results.map((r) => r.status)).toEqual(Array(6).fill(200));
      tokens = results.map((r) => cookieValue(refreshCookieOf(r)));
    }
    // Logouts and refreshes of different accounts together.
    const mixed = await Promise.all(tokens.map((t, i) => (i % 2 ? logout(t) : refresh(t))));
    expect(mixed.map((r) => r.status)).toEqual([200, 204, 200, 204, 200, 204]);
  });
});

describe('portal and rate limit (AUTH-TC-257, 258)', () => {
  test.each(['/api/auth/refresh', '/api/auth/logout'])(
    '%s on a host that is no school: 404 SCHOOL_NOT_FOUND (AUTH-TC-257)',
    async (path) => {
      const res = await request(app)
        .post(path)
        .set('Host', `tc-sess-nobody-${stamp}.${env.APP_BASE_DOMAIN}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('SCHOOL_NOT_FOUND');
    },
  );

  test.each(['refresh', 'logout'])(
    '%s over the per-IP limit: 429 TOO_MANY_REQUESTS (AUTH-TC-258, AUTH-BR-37)',
    async (name) => {
      const limited = createApp({
        extraRoutes: Router().use(
          '/__test/auth',
          createAuthRouter({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) }),
        ),
      });
      const path = `/api/__test/auth/${name}`;
      expect((await post(path, undefined, { agent: limited })).status).not.toBe(429);
      const res = await post(path, undefined, { agent: limited });
      expect(res.status).toBe(429);
      expect(res.body).toEqual({
        success: false,
        error: { code: 'TOO_MANY_REQUESTS', message: commonMessages.tooManyRequests },
      });
    },
  );
});

describe('the refresh token never appears in a response body or log (AUTH-TC-259)', () => {
  test('request logs of login, refresh, reuse and logout hold no token', async () => {
    const lines = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logger = pino(
      { level: 'info', serializers, redact: { ...REDACT, paths: [...REDACT.paths] } },
      stream,
    );
    const logged = express();
    logged.use(pinoHttp({ logger, serializers }));
    logged.use(express.json());
    logged.use(cookieParser());
    logged.use('/api/auth', createAuthRouter());
    logged.use(errorHandler);

    const user = await makeAccount(schoolA);
    const login = await request(logged)
      .post('/api/auth/login')
      .set('Host', hostOf(schoolA))
      .send({ identifier: user.email, password: PASSWORD });
    const first = cookieValue(refreshCookieOf(login));
    const rotated = await post('/api/auth/refresh', first, { agent: logged });
    const second = cookieValue(refreshCookieOf(rotated));
    const next = await post('/api/auth/refresh', second, { agent: logged });
    const third = cookieValue(refreshCookieOf(next));
    expect((await post('/api/auth/refresh', first, { agent: logged })).status).toBe(401);
    expect((await post('/api/auth/logout', third, { agent: logged })).status).toBe(204);

    const text = lines.join('');
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(text).toContain('[redacted]');
    for (const token of [first, second, third]) {
      expect(text).not.toContain(token);
      expect(text).not.toContain(token.split('.')[2]); // not even the signature part
      for (const body of [rotated.text, next.text]) expect(body).not.toContain(token);
    }
  });
});

describe('a replaced token after its session is over still records reuse (AUTH-TC-283, review C1)', () => {
  test('after logout: 401, refresh_token_reused recorded, the session keeps its logout reason', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    const newest = cookieValue(refreshCookieOf(await refresh(token)));
    expect((await logout(newest)).status).toBe(204);

    const res = await refresh(token);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED_BODY);
    expectCleared(res);
    expect((await sessionOf(token)).revokeReason).toBe('logout');
    expect(await typesOf(user.id)).toEqual(['login_succeeded', 'logout', 'refresh_token_reused']);
  });

  test('after the session end: 401, refresh_token_reused recorded, the session is not revoked', async () => {
    const user = await makeAccount(schoolA);
    const token = await signIn(user);
    await refresh(token);
    const session = await sessionOf(token);
    const now = Date.now();
    const utc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    await sequelize.query(
      'UPDATE sign_in_sessions SET created_at = ?, expires_at = ? WHERE id = ?',
      { replacements: [utc(now - 13 * HOUR_MS), utc(now - HOUR_MS), session.id] },
    );
    const res = await refresh(token);
    expect(res.status).toBe(401);
    expect((await SignInSession.findByPk(session.id, { raw: true })).revokedAt).toBeNull();
    expect(await typesOf(user.id)).toEqual(['login_succeeded', 'refresh_token_reused']);
  });
});

describe("a new login ends the same account's previous session on this browser (AUTH-TC-284, review C4)", () => {
  test('login with the old cookie of the same account: old session revoked (logout), new one active', async () => {
    const user = await makeAccount(schoolA);
    const old = await signIn(user);
    const next = await signIn(user, { cookie: old });

    const previous = await sessionOf(old);
    expect(previous.revokedAt).not.toBeNull();
    expect(previous.revokeReason).toBe('logout');
    expect((await sessionOf(next)).revokedAt).toBeNull();
    // No logout event: the person did not press Log out; the new login_succeeded says what happened.
    expect(await typesOf(user.id)).toEqual(['login_succeeded', 'login_succeeded']);
    expect((await refresh(old)).status).toBe(401);
    expect((await refresh(next)).status).toBe(200);
  });

  test("another account's cookie, or an unknown one, at login: nothing else revoked", async () => {
    const first = await makeAccount(schoolA);
    const second = await makeAccount(schoolA);
    const firstToken = await signIn(first);
    await signIn(second, { cookie: firstToken });
    await signIn(second, { cookie: 'not-a-token' });
    expect((await sessionOf(firstToken)).revokedAt).toBeNull();
  });

  test('a failed login with the old cookie leaves the old session active', async () => {
    const user = await makeAccount(schoolA);
    const old = await signIn(user);
    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', hostOf(schoolA))
      .set('Cookie', `refresh_token=${old}`)
      .send({ identifier: user.email, password: 'Wrong-horse-42' });
    expect(res.status).toBe(401);
    expect((await sessionOf(old)).revokedAt).toBeNull();
  });

  test('two-step verify with the old cookie of the same admin ends the old session too', async () => {
    const admin = await makeAccount(schoolA, ['principal']);
    await User.update(
      { mobile: `+9190000${String(seq).padStart(5, '0')}` },
      { where: { id: admin.id } },
    );
    const mobile = (await User.findByPk(admin.id, { raw: true })).mobile;
    const startCode = async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Host', hostOf(schoolA))
        .send({ identifier: admin.email, password: PASSWORD });
      expect(res.body.data.status).toBe('two_step_required');
      const hook = await request(app)
        .get(`/api/test/two-step/latest-code/${encodeURIComponent(mobile)}`)
        .set('Host', hostOf(schoolA));
      return { challengeToken: res.body.data.challengeToken, code: hook.body.data.code };
    };
    const verify = (body, cookie) => {
      const req = request(app).post('/api/auth/two-step/verify').set('Host', hostOf(schoolA));
      if (cookie) req.set('Cookie', `refresh_token=${cookie}`);
      return req.send(body);
    };
    const first = await verify(await startCode());
    expect(first.status).toBe(200);
    const old = cookieValue(refreshCookieOf(first));
    const second = await verify(await startCode(), old);
    expect(second.status).toBe(200);
    expect((await sessionOf(old)).revokeReason).toBe('logout');
    expect((await sessionOf(cookieValue(refreshCookieOf(second)))).revokedAt).toBeNull();
  });
});
