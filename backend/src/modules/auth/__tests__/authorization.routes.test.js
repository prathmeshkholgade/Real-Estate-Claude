// authenticate / authorize / requirePermission on real routes, and GET /api/auth/me (AUTH-006,
// AUTH-BR-32..35, README "Authorization contract for other modules") against the *_test database.
// Each run creates its own schools ("tc-authz-...") and accounts and deletes them afterwards
// (sessions and tokens go with the accounts by ON DELETE CASCADE). The role -> permission matrix
// is read from the seeder itself, never retyped here. AUTH-TC-305..
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import {
  ALL_ROLE_CODES,
  PERMISSION_CODES,
  authMessages,
  commonMessages,
} from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { authenticate, authorize, requirePermission } from '../../../middlewares/authenticate.js';
import { errorHandler } from '../../../middlewares/errorHandler.js';
import { models, sequelize } from '../../../models/index.js';
import { signAccessToken, verifyAccessToken } from '../../../utils/jwt.js';
import { hashPassword } from '../../../utils/password.js';
import { createSignIn, findPermissionCodes } from '../auth.repository.js';
import { createAuthRouter } from '../auth.routes.js';

const require = createRequire(import.meta.url);
const seed = require('../../../seeders/20261130130001-auth-roles-permissions.cjs');

const { School, User, UserRole, Role, AuthEvent, SignInSession } = models;
const PASSWORD = 'Correct-horse-42';
const UA = 'jest-authz-test/1.0';
const HOUR_MS = 60 * 60 * 1000;
const UNAUTHORIZED = {
  success: false,
  error: { code: 'UNAUTHORIZED', message: commonMessages.unauthorized },
};
const FORBIDDEN = {
  success: false,
  error: { code: 'FORBIDDEN', message: commonMessages.forbidden },
};

// Test-only routes: one per permission code and one per role, each behind the real middleware.
const testRoutes = Router();
for (const code of PERMISSION_CODES) {
  testRoutes.get(`/__authz/permission/${code}`, authenticate, requirePermission(code), (req, res) =>
    res.json({ success: true, data: { user: req.user } }),
  );
}
for (const role of ALL_ROLE_CODES) {
  testRoutes.get(`/__authz/role/${role}`, authenticate, authorize(role), (req, res) =>
    res.json({ success: true, data: { user: req.user } }),
  );
}
testRoutes.get(
  '/__authz/both',
  authenticate,
  requirePermission('students.view', 'students.edit'),
  (_req, res) => res.json({ success: true, data: null }),
);
const app = createApp({ extraRoutes: testRoutes });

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
    slug: `tc-authz-${tag}-${stamp}`,
    code: `TZ${randomLetters(6)}`,
    name: `Authz Test School ${tag.toUpperCase()}`,
    shortName,
    timeZone: 'Asia/Kolkata',
  });
  schoolIds.push(school.id);
  return school;
};

let seq = 0;
const makeAccount = async (school, roles = ['teacher'], fields = {}) => {
  seq += 1;
  const user = await User.create({
    schoolId: school.id,
    fullName: `Authz Person ${seq}`,
    email: `tc-authz-${seq}-${stamp}@example.test`,
    staffId: `TCZ-${stamp}-${seq}`.toUpperCase().slice(0, 20),
    passwordHash,
    ...fields,
  });
  for (const role of roles) await User.assignRole(user.id, role);
  return user;
};

// A sign-in session written directly (for roles whose login needs two-step), and its access
// token exactly as the sign-in routes issue it.
const sessionFor = async (user, { expiresAt = new Date(Date.now() + 12 * HOUR_MS) } = {}) => {
  const session = await SignInSession.create({
    userId: user.id,
    keepLoggedIn: false,
    expiresAt,
    lastUsedAt: new Date(),
    ipAddress: '127.0.0.1',
    userAgent: UA,
  });
  return session;
};
const tokenFor = async (user, roles, { school = schoolA, ...options } = {}) => {
  const session = await sessionFor(user, options);
  return {
    session,
    token: signAccessToken({ userId: user.id, schoolId: school.id, roles, sessionId: session.id }),
  };
};

beforeAll(async () => {
  // The reference data every environment gets (idempotent: adds only what is missing).
  await seed.up(sequelize.getQueryInterface());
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
const get = (path, token, school = schoolA) => {
  const req = request(app).get(path).set('Host', hostOf(school)).set('User-Agent', UA);
  return token === undefined ? req : req.set('Authorization', `Bearer ${token}`);
};
const me = (token, school) => get('/api/auth/me', token, school);
const refreshCookieOf = (res) =>
  (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
const cookieValue = (cookie) => decodeURIComponent(cookie.split(';')[0].split('=')[1]);

const login = async (user, school = schoolA) => {
  const res = await request(app)
    .post('/api/auth/login')
    .set('Host', hostOf(school))
    .set('User-Agent', UA)
    .send({ identifier: user.email, password: PASSWORD });
  expect(res.status).toBe(200);
  expect(res.body.data.status).toBe('signed_in');
  return { accessToken: res.body.data.accessToken, refresh: cookieValue(refreshCookieOf(res)) };
};
const postWithCookie = (path, cookie, school = schoolA) =>
  request(app)
    .post(path)
    .set('Host', hostOf(school))
    .set('User-Agent', UA)
    .set('Cookie', `refresh_token=${cookie}`);

describe('the access token carries the sign-in session (sid) at every issue point (AUTH-TC-305)', () => {
  test('login: sid is the new sign-in session of the account', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    const payload = verifyAccessToken(accessToken);
    const session = await SignInSession.findByPk(payload.sid, { raw: true });
    expect(session).toMatchObject({ userId: user.id, revokedAt: null });
    expect(payload).toMatchObject({ sub: String(user.id), schoolId: schoolA.id });
  });

  test('refresh: the new token keeps the same sid', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const first = await login(user);
    const res = await postWithCookie('/api/auth/refresh', first.refresh);
    expect(res.status).toBe(200);
    expect(verifyAccessToken(res.body.data.accessToken).sid).toBe(
      verifyAccessToken(first.accessToken).sid,
    );
    expect((await me(res.body.data.accessToken)).status).toBe(200);
  });
});

describe('GET /api/auth/me (AUTH-TC-306)', () => {
  test('returns exactly the Me shape: account, school, fresh roles and permissions', async () => {
    const user = await makeAccount(schoolA, ['teacher', 'accountant'], {
      mobile: '+919000077001',
    });
    const { accessToken } = await login(user);
    const res = await me(accessToken);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        staffId: user.staffId,
        mobileMasked: '+91 90000 ••••1',
        schoolId: schoolA.id,
        roles: ['accountant', 'teacher'],
        permissions: [...new Set([...seed.MATRIX.teacher, ...seed.MATRIX.accountant])].sort(),
        school: {
          id: schoolA.id,
          slug: schoolA.slug,
          name: schoolA.name,
          shortName: schoolA.shortName,
          timeZone: 'Asia/Kolkata',
        },
      },
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('+919000077001');
    expect(text).not.toContain(passwordHash);
    expect(text).not.toContain(accessToken);
    expect(text).not.toMatch(/password|token|hash/i);
  });

  test('is not behind the sign-in rate limiter (contract: every auth route but /me)', async () => {
    let limiterCalls = 0;
    const limiter = (_req, _res, next) => {
      limiterCalls += 1;
      next();
    };
    const limitedApp = express();
    limitedApp.use(express.json());
    limitedApp.use(cookieParser());
    limitedApp.use('/api/auth', createAuthRouter({ limiter }));
    limitedApp.use(errorHandler);
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    const res = await request(limitedApp)
      .get('/api/auth/me')
      .set('Host', hostOf(schoolA))
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
    expect(limiterCalls).toBe(0);
    await request(limitedApp).post('/api/auth/logout').set('Host', hostOf(schoolA));
    expect(limiterCalls).toBe(1);
  });

  test('a role given after the token was issued shows at once (roles are read fresh)', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    await User.assignRole(user.id, 'admissions_officer');
    const res = await me(accessToken);
    expect(res.body.data.roles).toEqual(['admissions_officer', 'teacher']);
    expect(res.body.data.permissions).toEqual(
      [...new Set([...seed.MATRIX.teacher, ...seed.MATRIX.admissions_officer])].sort(),
    );
  });

  test.each([
    ['no token', undefined],
    ['a malformed token', 'not-a-jwt'],
  ])('%s -> 401 UNAUTHORIZED', async (_name, token) => {
    const res = await me(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  test('an expired token -> 401', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const session = await sessionFor(user);
    const token = jwt.sign(
      {
        schoolId: schoolA.id,
        roles: ['teacher'],
        sid: session.id,
        exp: Math.floor(Date.now() / 1000) - 5,
      },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', subject: String(user.id) },
    );
    expect((await me(token)).body).toEqual(UNAUTHORIZED);
  });

  test('a token without sid (as issued before AUTH-006) -> 401', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const token = jwt.sign({ schoolId: schoolA.id, roles: ['teacher'] }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: String(user.id),
      expiresIn: '15m',
    });
    expect((await me(token)).body).toEqual(UNAUTHORIZED);
  });
});

describe('a session that ends takes effect at once (AUTH-TC-307)', () => {
  test('logout: the access token of that session is refused on the next request', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken, refresh } = await login(user);
    expect((await me(accessToken)).status).toBe(200);
    expect((await postWithCookie('/api/auth/logout', refresh)).status).toBe(204);
    const res = await me(accessToken);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  test('refresh token reuse revokes the session: both access tokens are refused', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const first = await login(user);
    const rotated = await postWithCookie('/api/auth/refresh', first.refresh);
    expect(rotated.status).toBe(200);
    expect((await postWithCookie('/api/auth/refresh', first.refresh)).status).toBe(401); // reuse
    expect((await me(first.accessToken)).body).toEqual(UNAUTHORIZED);
    expect((await me(rotated.body.data.accessToken)).body).toEqual(UNAUTHORIZED);
  });

  test("another device's session stays signed in after a logout", async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const one = await login(user);
    const two = await login(user);
    await postWithCookie('/api/auth/logout', one.refresh);
    expect((await me(one.accessToken)).status).toBe(401);
    expect((await me(two.accessToken)).status).toBe(200);
  });

  test('a session past its end -> 401', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { token, session } = await tokenFor(user, ['teacher']);
    expect((await me(token)).status).toBe(200);
    // created_at moves back too: chk_sign_in_sessions_expiry needs expires_at > created_at.
    await sequelize.query(
      `UPDATE sign_in_sessions SET created_at = UTC_TIMESTAMP() - INTERVAL 2 HOUR,
         expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE id = ?`,
      { replacements: [session.id] },
    );
    expect((await me(token)).body).toEqual(UNAUTHORIZED);
  });

  test("a token naming another account's session -> 401", async () => {
    const owner = await makeAccount(schoolA, ['teacher']);
    const other = await makeAccount(schoolA, ['teacher']);
    const session = await sessionFor(owner);
    const token = signAccessToken({
      userId: other.id,
      schoolId: schoolA.id,
      roles: ['teacher'],
      sessionId: session.id,
    });
    expect((await me(token)).body).toEqual(UNAUTHORIZED);
  });

  test('a disabled account -> 401 at once (AUTH-BR-06, 22)', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    await User.update({ status: 'disabled' }, { where: { id: user.id } });
    expect((await me(accessToken)).body).toEqual(UNAUTHORIZED);
  });

  test('an account that lost every staff role -> 401 (AUTH-BR-22, 23)', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    const teacher = await Role.findOne({ where: { code: 'teacher' }, raw: true });
    await UserRole.destroy({ where: { userId: user.id, roleId: teacher.id } });
    expect((await me(accessToken)).body).toEqual(UNAUTHORIZED);
  });
});

describe("the token's school must be the host's school (AUTH-TC-308)", () => {
  test("another school's valid token on this host -> 401, also on protected routes", async () => {
    const user = await makeAccount(schoolB, ['principal']);
    const { token } = await tokenFor(user, ['principal'], { school: schoolB });
    expect((await me(token, schoolB)).status).toBe(200);
    expect((await me(token, schoolA)).body).toEqual(UNAUTHORIZED);
    expect((await get('/api/__authz/permission/students.view', token, schoolA)).body).toEqual(
      UNAUTHORIZED,
    );
  });

  test('a token claiming the host school for an account of another school -> 401', async () => {
    const user = await makeAccount(schoolB, ['teacher']);
    const { token } = await tokenFor(user, ['teacher'], { school: schoolA });
    expect((await me(token, schoolA)).body).toEqual(UNAUTHORIZED);
  });

  test('an unknown host -> 401 on a protected route of another module', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    const res = await request(app)
      .get('/api/__authz/role/teacher')
      .set('Host', `tc-authz-nowhere-${stamp}.${env.APP_BASE_DOMAIN}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res.body).toEqual(UNAUTHORIZED);
  });
});

describe('GET /api/auth/me on a host that is neither an active school nor the platform: 404 like the other auth routes (AUTH-TC-324; a school token on the platform host is 401, platform.routes.test.js)', () => {
  const SCHOOL_NOT_FOUND = {
    success: false,
    error: { code: 'SCHOOL_NOT_FOUND', message: authMessages.errors.schoolNotFound },
  };
  const meOnHost = (host, token) =>
    request(app).get('/api/auth/me').set('Host', host).set('Authorization', `Bearer ${token}`);

  test.each([
    ['an unknown school', () => `tc-authz-nowhere-${stamp}.${env.APP_BASE_DOMAIN}`],
    ['another domain', () => 'example.org'],
  ])('%s -> 404 SCHOOL_NOT_FOUND, also with a valid token', async (_name, hostFn) => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { accessToken } = await login(user);
    const res = await meOnHost(hostFn(), accessToken);
    expect(res.status).toBe(404);
    expect(res.body).toEqual(SCHOOL_NOT_FOUND);
  });

  test("an inactive school's host -> 404 SCHOOL_NOT_FOUND, even with its own account's token", async () => {
    const closed = await makeSchool('c', 'Closed');
    const user = await makeAccount(closed, ['teacher']);
    const { token } = await tokenFor(user, ['teacher'], { school: closed });
    expect((await me(token, closed)).status).toBe(200);
    await School.update({ status: 'inactive' }, { where: { id: closed.id } });
    const res = await me(token, closed);
    expect(res.status).toBe(404);
    expect(res.body).toEqual(SCHOOL_NOT_FOUND);
  });
});

describe('authorize(...roles) on a route (AUTH-TC-309)', () => {
  test('holds the role -> 200, req.user from the session', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { token, session } = await tokenFor(user, ['teacher']);
    const res = await get('/api/__authz/role/teacher', token);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({
      id: user.id,
      schoolId: schoolA.id,
      roles: ['teacher'],
      sessionId: session.id,
    });
  });

  test('none of the roles -> 403 FORBIDDEN', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const { token } = await tokenFor(user, ['teacher']);
    const res = await get('/api/__authz/role/principal', token);
    expect(res.status).toBe(403);
    expect(res.body).toEqual(FORBIDDEN);
  });

  test('roles in the token do not count, only the roles the account holds now', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const session = await sessionFor(user);
    const token = signAccessToken({
      userId: user.id,
      schoolId: schoolA.id,
      roles: ['principal'],
      sessionId: session.id,
    });
    expect((await get('/api/__authz/role/principal', token)).body).toEqual(FORBIDDEN);
  });

  test('no token -> 401', async () => {
    expect((await get('/api/__authz/role/teacher')).body).toEqual(UNAUTHORIZED);
  });
});

describe('requirePermission(...permissions) on a route (AUTH-TC-310)', () => {
  test('needs every listed permission', async () => {
    const admissions = await makeAccount(schoolA, ['admissions_officer']); // view, no edit
    const principal = await makeAccount(schoolA, ['principal']); // both
    expect(seed.MATRIX.admissions_officer).toContain('students.view');
    expect(seed.MATRIX.admissions_officer).not.toContain('students.edit');
    const a = await tokenFor(admissions, ['admissions_officer']);
    const p = await tokenFor(principal, ['principal']);
    expect((await get('/api/__authz/both', a.token)).body).toEqual(FORBIDDEN);
    expect((await get('/api/__authz/both', p.token)).status).toBe(200);
  });

  test('no token -> 401', async () => {
    expect((await get('/api/__authz/permission/students.view')).body).toEqual(UNAUTHORIZED);
  });
});

// For EACH seeded role: one permission it has and one it does not, from the seeded matrix.
const ALL_PERMISSIONS = seed.PERMISSIONS.map(([code]) => code);
const casesFor = (role) => {
  const granted = seed.MATRIX[role];
  return {
    allowed: granted[0] ?? null,
    refused: ALL_PERMISSIONS.find((p) => !granted.includes(p)),
  };
};
const SEEDED_ROLES = seed.ROLES.map(([code]) => code);
// Roles that can sign in on a school portal (a staff role, AUTH-BR-05). super_admin (platform
// portal, AUTH-009), parent and student (no web login) are checked through the permission read.
const SCHOOL_STAFF_ROLES = seed.ROLES.filter(
  ([, , scope, isStaff]) => scope === 'school' && isStaff,
).map(([code]) => code);

describe('the seeded matrix, role by role (AUTH-TC-311)', () => {
  test('every seeded role is covered, and the test routes know every seeded permission', () => {
    expect([...SEEDED_ROLES].sort()).toEqual([...ALL_ROLE_CODES].sort());
    expect([...ALL_PERMISSIONS].sort()).toEqual([...PERMISSION_CODES].sort());
  });

  test.each(SEEDED_ROLES)(
    '%s: the permission read gives exactly its seeded permissions',
    async (role) => {
      const { allowed, refused } = casesFor(role);
      expect(refused).toBeDefined();
      if (seed.MATRIX[role].length) expect(allowed).toBeDefined();
      const granted = await findPermissionCodes([role]);
      expect(granted).toEqual([...seed.MATRIX[role]].sort());
      if (allowed) expect(granted).toContain(allowed);
      expect(granted).not.toContain(refused);
    },
  );

  test.each(SCHOOL_STAFF_ROLES)(
    '%s: one allowed and one refused permission over HTTP',
    async (role) => {
      const { allowed, refused } = casesFor(role);
      expect(refused).toBeDefined();
      if (seed.MATRIX[role].length) expect(allowed).toBeDefined();
      const user = await makeAccount(schoolA, [role]);
      const { token } = await tokenFor(user, [role]);
      if (allowed) {
        const ok = await get(`/api/__authz/permission/${allowed}`, token);
        expect(ok.status).toBe(200);
      } else {
        // office_staff and accountant have no permission yet (developer, 2026-11-30): every one
        // is refused.
        for (const code of ALL_PERMISSIONS) {
          expect((await get(`/api/__authz/permission/${code}`, token)).status).toBe(403);
        }
      }
      const refusedRes = await get(`/api/__authz/permission/${refused}`, token);
      expect(refusedRes.status).toBe(403);
      expect(refusedRes.body).toEqual(FORBIDDEN);
    },
  );

  test.each(['parent', 'student'])(
    '%s: cannot pass authenticate at all on the school portal (no staff role)',
    async (role) => {
      const user = await makeAccount(schoolA, [role]);
      const { token } = await tokenFor(user, [role]);
      expect((await me(token)).body).toEqual(UNAUTHORIZED);
    },
  );
});

describe('a sign-in is never written without its access token (AUTH-TC-325)', () => {
  test('createSignIn without onSessionCreated refuses before writing anything', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const expiresAt = new Date(Date.now() + HOUR_MS);
    const record = {
      user: { id: user.id },
      schoolId: schoolA.id,
      keepLoggedIn: false,
      expiresAt,
      ip: '127.0.0.1',
      userAgent: UA,
      refresh: { tokenHash: 'f'.repeat(64), jti: crypto.randomUUID(), expiresAt },
      now: new Date(),
    };
    await expect(createSignIn(record)).rejects.toThrow(/onSessionCreated/);
    expect(await SignInSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await AuthEvent.count({ where: { userId: user.id } })).toBe(0);
  });

  test('a throwing onSessionCreated rolls the whole sign-in back', async () => {
    const user = await makeAccount(schoolA, ['teacher']);
    const expiresAt = new Date(Date.now() + HOUR_MS);
    const record = {
      user: { id: user.id },
      schoolId: schoolA.id,
      keepLoggedIn: false,
      expiresAt,
      ip: '127.0.0.1',
      userAgent: UA,
      refresh: { tokenHash: 'e'.repeat(64), jti: crypto.randomUUID(), expiresAt },
      now: new Date(),
      onSessionCreated: () => {
        throw new Error('signing failed');
      },
    };
    await expect(createSignIn(record)).rejects.toThrow('signing failed');
    expect(await SignInSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await AuthEvent.count({ where: { userId: user.id } })).toBe(0);
  });
});
