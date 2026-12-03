// POST /api/auth/login (AUTH-002, AUTH-BR-03..07, 13, 19, 20, 36, 38) against the *_test database.
// Each test file run creates its own schools (slugs "tc-login-...") and accounts, and deletes them
// (with their events and sessions) afterwards, so it never depends on the Greenfield sample data.
// AUTH-TC-113..
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { ERROR_CODES, authMessages, commonMessages } from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { models, sequelize } from '../../../models/index.js';
import { createRateLimiter } from '../../../middlewares/rateLimiter.js';
import { hashToken, verifyAccessToken, verifyRefreshToken } from '../../../utils/jwt.js';
import { hashPassword } from '../../../utils/password.js';
import { createAuthRouter } from '../auth.routes.js';

const { School, User, AuthEvent, SignInSession, RefreshToken } = models;
const app = createApp();
const LOGIN = '/api/auth/login';
const PASSWORD = 'Correct-horse-42';
const WRONG = 'Wrong-horse-42';
const UA = 'jest-login-test/1.0';
const HOUR_MS = 60 * 60 * 1000;

const stamp = Date.now().toString(36);
const schoolIds = [];
const platformUserIds = [];
let passwordHash;
let schoolA;
let schoolB;
const accounts = {};

// schools.code: 2-10 capital letters, unique.
const randomLetters = (n) =>
  Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
    '',
  );

const makeSchool = async (tag, code, shortName) => {
  const school = await School.create({
    slug: `tc-login-${tag}-${stamp}`,
    code,
    name: `Login Test School ${tag.toUpperCase()}`,
    shortName,
  });
  schoolIds.push(school.id);
  return school;
};

let seq = 0;
const makeAccount = async (school, { roles = [], ...fields } = {}) => {
  seq += 1;
  const user = await User.create({
    schoolId: school?.id ?? null,
    fullName: `Test Person ${seq}`,
    email: `tc-login-${seq}-${stamp}@example.test`,
    staffId: school ? `TCL-${stamp}-${seq}`.toUpperCase().slice(0, 20) : null,
    passwordHash,
    ...fields,
  });
  for (const role of roles) await User.assignRole(user.id, role);
  if (!school) platformUserIds.push(user.id);
  return user;
};

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  schoolA = await makeSchool('a', `TL${randomLetters(6)}`, 'Alpha');
  schoolB = await makeSchool('b', `TL${randomLetters(6)}`, 'Beta');
  accounts.teacher = await makeAccount(schoolA, {
    roles: ['teacher'],
    mobile: '+919000000101',
  });
});

afterAll(async () => {
  const userIds = (await User.findAll({ where: { schoolId: schoolIds }, attributes: ['id'] })).map(
    (u) => u.id,
  );
  await AuthEvent.destroy({ where: { schoolId: schoolIds } });
  await AuthEvent.destroy({ where: { userId: [...userIds, ...platformUserIds] } });
  await User.destroy({ where: { id: [...userIds, ...platformUserIds] } });
  await School.destroy({ where: { id: schoolIds } });
  await sequelize.close();
});

const hostOf = (school) => `${school.slug}.${env.APP_BASE_DOMAIN}`;
const login = (school, body, agent = app) =>
  request(agent).post(LOGIN).set('Host', hostOf(school)).set('User-Agent', UA).send(body);

const refreshCookieOf = (res) =>
  (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
const cookieValue = (cookie) => decodeURIComponent(cookie.split(';')[0].split('=')[1]);

describe('POST /api/auth/login: non-admin staff is signed in (AUTH-TC-113)', () => {
  test('right email and password: 200 signed_in with access token and Me, refresh cookie only', async () => {
    const res = await login(schoolA, { identifier: accounts.teacher.email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { data } = res.body;
    expect(Object.keys(data).sort()).toEqual(['accessToken', 'status', 'user']);
    expect(data.status).toBe('signed_in');

    const payload = verifyAccessToken(data.accessToken);
    expect(payload.sub).toBe(String(accounts.teacher.id));
    expect(payload.schoolId).toBe(schoolA.id);
    expect(payload.roles).toEqual(['teacher']);

    expect(data.user).toEqual({
      id: accounts.teacher.id,
      fullName: accounts.teacher.fullName,
      email: accounts.teacher.email,
      staffId: accounts.teacher.staffId,
      mobileMasked: '+91 90000 ••••1',
      schoolId: schoolA.id,
      roles: ['teacher'],
      permissions: expect.arrayContaining(['students.view']),
      school: {
        id: schoolA.id,
        slug: schoolA.slug,
        name: schoolA.name,
        shortName: 'Alpha',
        timeZone: 'Asia/Kolkata',
      },
    });

    const cookie = refreshCookieOf(res);
    expect(cookie).toBeDefined();
    expect(JSON.stringify(res.body)).not.toContain(cookieValue(cookie));
  });
});

const sessionsOf = (userId) => SignInSession.findAll({ where: { userId }, raw: true });
const tokensOfSession = (signInSessionId) =>
  RefreshToken.findAll({ where: { signInSessionId }, raw: true });
const eventsOf = (where) => AuthEvent.findAll({ where, order: [['id', 'ASC']], raw: true });
const secondsBetween = (a, b) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 1000;

describe('sign-in session, refresh token and event of a successful login (AUTH-TC-114)', () => {
  test('creates one session (12 h, IP, browser), one hashed refresh token and login_succeeded', async () => {
    const user = await makeAccount(schoolA, { roles: ['accountant'] });
    const before = new Date();
    const res = await login(schoolA, { identifier: user.email, password: PASSWORD });
    expect(res.status).toBe(200);
    const token = cookieValue(refreshCookieOf(res));

    const sessions = await sessionsOf(user.id);
    expect(sessions).toHaveLength(1);
    const [session] = sessions;
    expect(Boolean(session.keepLoggedIn)).toBe(false);
    expect(secondsBetween(session.expiresAt, before.getTime() + 12 * HOUR_MS)).toBeLessThan(5);
    expect(session.ipAddress).toMatch(/127\.0\.0\.1|::1/);
    expect(session.userAgent).toBe(UA);
    expect(session.revokedAt).toBeNull();

    const tokens = await tokensOfSession(session.id);
    expect(tokens).toHaveLength(1);
    expect(tokens[0].tokenHash).toBe(hashToken(token));
    expect(tokens[0].tokenHash).not.toBe(token);
    expect(tokens[0].jti).toBe(verifyRefreshToken(token).jti);
    expect(secondsBetween(tokens[0].expiresAt, session.expiresAt)).toBeLessThan(1);
    expect(tokens[0].usedAt).toBeNull();

    const fresh = await User.findByPk(user.id, { raw: true });
    expect(fresh.lastLoginAt).not.toBeNull();

    const events = await eventsOf({ userId: user.id });
    expect(events.map((e) => e.eventType)).toEqual(['login_succeeded']);
    expect(events[0]).toMatchObject({ schoolId: schoolA.id, userAgent: UA, reason: null });
    expect(events[0].ipAddress).toMatch(/127\.0\.0\.1|::1/);
  });

  test('staff ID typed in lower case with spaces signs in the same account (AUTH-BR-03)', async () => {
    const user = await makeAccount(schoolA, { roles: ['office_staff'] });
    const res = await login(schoolA, {
      identifier: `  ${user.staffId.toLowerCase()} `,
      password: PASSWORD,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
    expect(res.body.data.user.roles).toEqual(['office_staff']);
  });

  test('an email typed in upper case with spaces signs in (normalized by loginSchema)', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'] });
    const res = await login(schoolA, {
      identifier: ` ${user.email.toUpperCase()} `,
      password: PASSWORD,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
  });
});

describe('simultaneous sign-ins of one account (AUTH-TC-145, review fix)', () => {
  test('5 parallel logins (double click, several tabs): all 200, 5 sessions, 5 login_succeeded', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'] });
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        login(schoolA, { identifier: user.email, password: PASSWORD }),
      ),
    );

    expect(results.map((res) => res.status)).toEqual([200, 200, 200, 200, 200]);
    for (const res of results) expect(res.body.data.status).toBe('signed_in');
    const sessions = await sessionsOf(user.id);
    expect(sessions).toHaveLength(5);
    for (const session of sessions) expect(await tokensOfSession(session.id)).toHaveLength(1);
    const events = await eventsOf({ userId: user.id });
    expect(events.map((e) => e.eventType)).toEqual(Array(5).fill('login_succeeded'));
  });
});

describe('refresh cookie (AUTH-TC-115, AUTH-BR-19/20)', () => {
  const attributes = (cookie) => cookie.split(';').map((p) => p.trim().toLowerCase());

  test('without "Keep me logged in": httpOnly, path /api/auth, SameSite=Strict, host-only, browser-session cookie', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'] });
    const res = await login(schoolA, {
      identifier: user.email,
      password: PASSWORD,
      keepLoggedIn: false,
    });
    const attrs = attributes(refreshCookieOf(res));
    expect(attrs).toContain('httponly');
    expect(attrs).toContain('path=/api/auth');
    expect(attrs).toContain('samesite=strict');
    expect(attrs.some((a) => a.startsWith('domain='))).toBe(false);
    expect(attrs.some((a) => a.startsWith('expires='))).toBe(false);
    expect(attrs.some((a) => a.startsWith('max-age='))).toBe(false);
    expect(attrs.includes('secure')).toBe(env.COOKIE_SECURE);
  });

  test('with "Keep me logged in": the cookie and the session last 30 days', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'] });
    const before = Date.now();
    const res = await login(schoolA, {
      identifier: user.email,
      password: PASSWORD,
      keepLoggedIn: true,
    });
    expect(res.status).toBe(200);
    const cookie = refreshCookieOf(res);
    const attrs = attributes(cookie);
    expect(attrs).toContain('httponly');
    expect(attrs).toContain('path=/api/auth');
    const expires = attrs.find((a) => a.startsWith('expires=')).slice('expires='.length);
    const thirtyDays = before + 30 * 24 * HOUR_MS;
    expect(secondsBetween(new Date(expires), thirtyDays)).toBeLessThan(5);

    const [session] = await sessionsOf(user.id);
    expect(Boolean(session.keepLoggedIn)).toBe(true);
    expect(secondsBetween(session.expiresAt, thirtyDays)).toBeLessThan(5);
    const refreshExp = new Date(verifyRefreshToken(cookieValue(cookie)).exp * 1000);
    expect(secondsBetween(refreshExp, session.expiresAt)).toBeLessThan(1);
  });
});

describe('401 INVALID_CREDENTIALS, always the same answer (AUTH-TC-116, AUTH-BR-04/38)', () => {
  const invalid = {
    success: false,
    error: {
      code: 'INVALID_CREDENTIALS',
      message: authMessages.errors.invalidCredentials,
      details: { threshold: env.AUTH_LOCK_THRESHOLD, lockMinutes: env.AUTH_LOCK_MINUTES },
    },
  };

  const expectInvalid = (res) => {
    expect(res.status).toBe(401);
    expect(res.body).toEqual(invalid);
    expect(refreshCookieOf(res)).toBeUndefined();
  };

  test('wrong password of a known account: 401, login_failed with the account, no session', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'] });
    expectInvalid(await login(schoolA, { identifier: user.email, password: WRONG }));
    expect(await sessionsOf(user.id)).toHaveLength(0);
    const events = await eventsOf({ userId: user.id });
    expect(events.map((e) => e.eventType)).toEqual(['login_failed']);
    expect(events[0]).toMatchObject({ schoolId: schoolA.id, userAgent: UA });
  });

  test('unknown email and unknown staff ID: the same 401, login_failed without an account', async () => {
    const before = (await eventsOf({ schoolId: schoolA.id, userId: null })).length;
    expectInvalid(
      await login(schoolA, { identifier: `nobody-${stamp}@example.test`, password: PASSWORD }),
    );
    expectInvalid(await login(schoolA, { identifier: 'NO-SUCH-STAFF-1', password: PASSWORD }));
    const after = await eventsOf({ schoolId: schoolA.id, userId: null });
    expect(after.length - before).toBe(2);
    expect(after.slice(-2).map((e) => e.eventType)).toEqual(['login_failed', 'login_failed']);
  });

  test('an account without a password yet (invitation pending): the same 401', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'], passwordHash: null });
    expectInvalid(await login(schoolA, { identifier: user.email, password: PASSWORD }));
    expect((await eventsOf({ userId: user.id })).map((e) => e.eventType)).toEqual(['login_failed']);
    expect(await sessionsOf(user.id)).toHaveLength(0);
  });

  test("another school's account, with its right password, is not found on this portal", async () => {
    const other = await makeAccount(schoolB, { roles: ['teacher'] });
    expectInvalid(await login(schoolA, { identifier: other.email, password: PASSWORD }));
    expectInvalid(await login(schoolA, { identifier: other.staffId, password: PASSWORD }));
    expect(await sessionsOf(other.id)).toHaveLength(0);
    // The events belong to the portal's school, without the other school's account.
    expect(await eventsOf({ userId: other.id })).toHaveLength(0);
    // On its own portal the same account signs in.
    expect((await login(schoolB, { identifier: other.email, password: PASSWORD })).status).toBe(
      200,
    );
  });

  test('a super admin cannot sign in on a school portal', async () => {
    const admin = await makeAccount(null, {
      roles: ['super_admin'],
      mobile: '+919000000199',
      email: `tc-login-super-${stamp}@example.test`,
    });
    expectInvalid(await login(schoolA, { identifier: admin.email, password: PASSWORD }));
    expect(await sessionsOf(admin.id)).toHaveLength(0);
    expect(await eventsOf({ userId: admin.id })).toHaveLength(0);
  });
});

describe('403 refusals, only after the right password (AUTH-TC-117, AUTH-BR-05/06/13)', () => {
  const expectRefused = async (user, { status, code, message }, eventType) => {
    const res = await login(schoolA, { identifier: user.email, password: PASSWORD });
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ success: false, error: { code, message } });
    expect(refreshCookieOf(res)).toBeUndefined();
    expect(await sessionsOf(user.id)).toHaveLength(0);
    const events = await eventsOf({ userId: user.id });
    expect(events.map((e) => e.eventType)).toEqual([eventType]);
    expect(events[0]).toMatchObject({ schoolId: schoolA.id, userAgent: UA });
    expect(events[0].ipAddress).toMatch(/127\.0\.0\.1|::1/);

    // With a wrong password the same account gets the generic 401, so the refusal reveals nothing.
    const wrong = await login(schoolA, { identifier: user.email, password: WRONG });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  };

  test('a disabled account: 403 ACCOUNT_DISABLED', async () => {
    const user = await makeAccount(schoolA, { roles: ['teacher'], status: 'disabled' });
    await expectRefused(
      user,
      { status: 403, code: 'ACCOUNT_DISABLED', message: authMessages.errors.accountDisabled },
      'login_refused_disabled',
    );
  });

  test('a disabled admin: ACCOUNT_DISABLED comes before the two-step and mobile checks', async () => {
    const user = await makeAccount(schoolA, { roles: ['principal'], status: 'disabled' });
    await expectRefused(
      user,
      { status: 403, code: 'ACCOUNT_DISABLED', message: authMessages.errors.accountDisabled },
      'login_refused_disabled',
    );
  });

  test.each([['parent'], ['student'], [null]])(
    'an account without a staff role (%s): 403 NOT_STAFF naming the school short name',
    async (role) => {
      const user = await makeAccount(schoolA, { roles: role ? [role] : [] });
      await expectRefused(
        user,
        {
          status: 403,
          code: 'NOT_STAFF',
          message: 'This portal is for school staff. Please use the Alpha parent app.',
        },
        'login_refused_not_staff',
      );
    },
  );

  test.each([['principal'], ['school_admin']])(
    'an admin role (%s) without a mobile: 403 NO_MOBILE',
    async (role) => {
      const user = await makeAccount(schoolA, { roles: [role] });
      await expectRefused(
        user,
        { status: 403, code: 'NO_MOBILE', message: authMessages.errors.noMobile },
        'login_refused_no_mobile',
      );
    },
  );
});

describe('admin roles stop at the two-step decision point (AUTH-TC-118, AUTH-BR-12)', () => {
  test.each([
    [['principal'], '+919000000102', '+91 90000 ••••2'],
    [['school_admin'], '+919000000103', '+91 90000 ••••3'],
    [['school_admin', 'teacher'], '+919000000104', '+91 90000 ••••4'],
  ])(
    '%j with a mobile: 200 two_step_required, no session, no token, no cookie',
    async (roles, mobile, mobileMasked) => {
      const user = await makeAccount(schoolA, { roles, mobile });
      const res = await login(schoolA, {
        identifier: user.email,
        password: PASSWORD,
        keepLoggedIn: true,
      });

      expect(res.status).toBe(200);
      // The full attempt (challengeToken, times, tries) is tested in twoStep.routes.test.js (AUTH-004).
      expect(res.body).toEqual({
        success: true,
        data: {
          status: 'two_step_required',
          challengeToken: expect.stringMatching(/^[0-9a-f]{64}$/),
          fullName: user.fullName,
          mobileMasked,
          codeExpiresAt: expect.any(String),
          resendAvailableAt: expect.any(String),
          triesLeft: 3,
        },
      });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await sessionsOf(user.id)).toHaveLength(0);
      expect((await eventsOf({ userId: user.id })).map((ev) => ev.eventType)).toEqual([
        'two_step_code_sent',
      ]);
      const fresh = await User.findByPk(user.id, { raw: true });
      expect(fresh.lastLoginAt).toBeNull();
    },
  );
});

describe('validation: 422 with the shared messages in error.fields (AUTH-TC-119)', () => {
  const m = authMessages;
  const expect422 = async (body, fields) => {
    const res = await login(schoolA, body);
    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: commonMessages.invalidInput, fields },
    });
  };

  test('empty body: both fields required', () =>
    expect422({}, { identifier: [m.identifier.required], password: [m.loginPassword.required] }));

  test('empty and blank strings', () =>
    expect422(
      { identifier: '   ', password: '' },
      { identifier: [m.identifier.required], password: [m.loginPassword.required] },
    ));

  test.each([
    ['malformed email', 'meera@', { identifier: [m.identifier.emailInvalid] }],
    ['non-ASCII email', 'mééra@example.test', { identifier: [m.identifier.emailInvalid] }],
    ['email over 254', `${'a'.repeat(250)}@x.in`, { identifier: [m.identifier.emailMax] }],
    ['staff ID with a space', 'GIS STF', { identifier: [m.identifier.staffIdInvalid] }],
    ['staff ID over 20', 'A'.repeat(21), { identifier: [m.identifier.staffIdMax] }],
  ])('identifier: %s', (_name, identifier, fields) =>
    expect422({ identifier, password: PASSWORD }, fields),
  );

  test('password over 72 characters', () =>
    expect422(
      { identifier: 'GIS-STF-1', password: 'a1'.repeat(37) },
      { password: [m.loginPassword.max] },
    ));

  test('keepLoggedIn that is not a boolean', () =>
    expect422(
      { identifier: 'GIS-STF-1', password: PASSWORD, keepLoggedIn: 'maybe' },
      { keepLoggedIn: [m.keepLoggedIn.invalid] },
    ));

  test('the school can never come from the body (unknown key refused)', () =>
    expect422(
      { identifier: 'GIS-STF-1', password: PASSWORD, schoolId: schoolB.id },
      { schoolId: [commonMessages.unknownField] },
    ));

  test('a validation failure records no event', async () => {
    const before = (await eventsOf({ schoolId: schoolA.id })).length;
    await login(schoolA, { identifier: '', password: '' });
    expect((await eventsOf({ schoolId: schoolA.id })).length).toBe(before);
  });
});

describe('portal: a host that is neither an active school nor the platform cannot log in (AUTH-TC-120; the platform portal: platform.routes.test.js, AUTH-009)', () => {
  const schoolNotFound = {
    success: false,
    error: { code: 'SCHOOL_NOT_FOUND', message: ERROR_CODES.SCHOOL_NOT_FOUND.message },
  };

  test.each([
    ['an unknown school', `tc-login-none-${stamp}.${env.APP_BASE_DOMAIN}`],
    ['another domain', 'example.org'],
  ])('%s: 404 SCHOOL_NOT_FOUND', async (_name, host) => {
    const res = await request(app)
      .post(LOGIN)
      .set('Host', host)
      .send({ identifier: accounts.teacher.email, password: PASSWORD });
    expect(res.status).toBe(404);
    expect(res.body).toEqual(schoolNotFound);
  });

  test('an inactive school: 404, even for its own account', async () => {
    const closed = await makeSchool('c', `TL${randomLetters(6)}`, 'Closed');
    const user = await makeAccount(closed, { roles: ['teacher'] });
    await School.update({ status: 'inactive' }, { where: { id: closed.id } });
    const res = await login(closed, { identifier: user.email, password: PASSWORD });
    expect(res.status).toBe(404);
    expect(res.body).toEqual(schoolNotFound);
  });
});

describe('per-IP authLimiter on the login route (AUTH-TC-121, AUTH-BR-37)', () => {
  test('the real route carries authLimiter (AUTH_RATE_LIMIT_MAX per RATE_LIMIT_WINDOW_MS)', async () => {
    const res = await login(schoolA, { identifier: '', password: '' });
    expect(res.headers['ratelimit-policy']).toContain(
      `q=${env.AUTH_RATE_LIMIT_MAX}; w=${env.RATE_LIMIT_WINDOW_MS / 1000}`,
    );
  });

  test('over the limit: 429 TOO_MANY_REQUESTS with the shared body; every answer counts', async () => {
    const limited = createApp({
      extraRoutes: Router().use(
        '/__test/auth',
        createAuthRouter({ limiter: createRateLimiter({ limit: 2, windowMs: 60_000 }) }),
      ),
    });
    const post = (body) =>
      request(limited).post('/api/__test/auth/login').set('Host', hostOf(schoolA)).send(body);
    expect((await post({ identifier: accounts.teacher.email, password: WRONG })).status).toBe(401);
    expect((await post({})).status).toBe(422);
    const res = await post({ identifier: accounts.teacher.email, password: PASSWORD });
    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'TOO_MANY_REQUESTS', message: commonMessages.tooManyRequests },
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});
