// Unit tests of authenticate, authorize and requirePermission (AUTH-006, README "Authorization
// contract for other modules"): the session read, the portal and the permission read are injected,
// so no database is touched. The real routes: modules/auth/__tests__/authorization.routes.test.js.
import jwt from 'jsonwebtoken';
import { describe, expect, jest, test } from '@jest/globals';
import { env } from '../../config/env.js';
import { signAccessToken } from '../../utils/jwt.js';
import {
  authorize,
  createAuthenticate,
  createRequirePermission,
  requireSchoolUser,
} from '../authenticate.js';

const T0 = new Date('2026-12-02T08:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const SCHOOL = { id: 7, slug: 'greenfield', name: 'Greenfield', shortName: 'GF', timeZone: 'UTC' };

const sessionRow = (overrides = {}) => ({
  id: 900,
  userId: 41,
  expiresAt: new Date(T0.getTime() + 12 * HOUR),
  revokedAt: null,
  schoolId: 7,
  status: 'active',
  roles: ['teacher'],
  ...overrides,
});

const tokenFor = (overrides = {}) =>
  signAccessToken({ userId: 41, schoolId: 7, roles: ['teacher'], sessionId: 900, ...overrides });

const requestWith = (authorization, portal = { kind: 'school', school: SCHOOL }) => ({
  get: (name) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
  portal,
});

const makeAuthenticate = ({ row = sessionRow(), now = T0, portals } = {}) => {
  const findSession = jest.fn(async (id) => (row && id === row.id ? { ...row } : null));
  return {
    findSession,
    authenticate: createAuthenticate({ findSession, clock: () => now, portals }),
  };
};

// Runs a middleware: -> { error } when it threw or called next(err), { passed: true } otherwise.
const run = async (middleware, req) => {
  let nextArg;
  let called = false;
  try {
    await middleware(req, {}, (arg) => {
      called = true;
      nextArg = arg;
    });
  } catch (error) {
    return { error };
  }
  if (nextArg) return { error: nextArg };
  return called ? { passed: true } : { error: new Error('next was not called') };
};

const expectCode = (outcome, code, status) => {
  expect(outcome.error).toBeDefined();
  expect(outcome.error).toMatchObject({ code, status });
};

describe('authenticate: refuses with 401 UNAUTHORIZED (AUTH-TC-300)', () => {
  test.each([
    ['no Authorization header', undefined],
    ['an empty header', ''],
    ['another scheme', `Basic ${tokenFor()}`],
    ['Bearer without a token', 'Bearer '],
    ['a malformed token', 'Bearer not-a-jwt'],
    ['a token with extra parts', `Bearer ${tokenFor()} extra`],
    ['an over-long token', `Bearer ${'a'.repeat(5000)}`],
  ])('%s', async (_name, header) => {
    const { authenticate, findSession } = makeAuthenticate();
    expectCode(await run(authenticate, requestWith(header)), 'UNAUTHORIZED', 401);
    expect(findSession).not.toHaveBeenCalled();
  });

  test('a token signed with another secret', async () => {
    const { authenticate, findSession } = makeAuthenticate();
    const token = jwt.sign({ schoolId: 7, roles: ['teacher'], sid: 900 }, 'other-secret', {
      algorithm: 'HS256',
      subject: '41',
    });
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
    expect(findSession).not.toHaveBeenCalled();
  });

  test('an expired token', async () => {
    const { authenticate } = makeAuthenticate();
    const token = jwt.sign(
      { schoolId: 7, roles: ['teacher'], sid: 900, exp: Math.floor(Date.now() / 1000) - 10 },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', subject: '41' },
    );
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
  });

  test('an unsigned (alg none) token', async () => {
    const { authenticate } = makeAuthenticate();
    const token = jwt.sign({ schoolId: 7, roles: ['teacher'], sid: 900 }, null, {
      algorithm: 'none',
      subject: '41',
    });
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
  });

  test.each([
    ['no sid', {}],
    ['sid as a string', { sid: '900' }],
    ['sid 0', { sid: 0 }],
    ['sid not an integer', { sid: 1.5 }],
  ])('a token with %s', async (_name, claim) => {
    const { authenticate, findSession } = makeAuthenticate();
    const token = jwt.sign({ schoolId: 7, roles: ['teacher'], ...claim }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: '41',
      expiresIn: '15m',
    });
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
    expect(findSession).not.toHaveBeenCalled();
  });

  test('a token with a non-numeric subject', async () => {
    const { authenticate } = makeAuthenticate();
    const token = jwt.sign({ schoolId: 7, roles: [], sid: 900 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: 'abc',
      expiresIn: '15m',
    });
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
  });
});

describe('authenticate: the sign-in session is checked on every request (AUTH-TC-301)', () => {
  test('a live session: req.user = { id, schoolId, roles, sessionId } with roles from the database', async () => {
    const { authenticate, findSession } = makeAuthenticate({
      row: sessionRow({ roles: ['accountant', 'teacher'] }),
    });
    const req = requestWith(`Bearer ${tokenFor({ roles: ['teacher'] })}`);
    expect(await run(authenticate, req)).toEqual({ passed: true });
    expect(findSession).toHaveBeenCalledTimes(1);
    expect(findSession).toHaveBeenCalledWith(900);
    expect(req.user).toEqual({
      id: 41,
      schoolId: 7,
      roles: ['accountant', 'teacher'],
      sessionId: 900,
    });
  });

  test.each([
    ['unknown session', null],
    ['revoked session', sessionRow({ revokedAt: new Date(T0.getTime() - 1000) })],
    ['session past its end', sessionRow({ expiresAt: T0 })],
    ['session of another account', sessionRow({ userId: 42 })],
    ['disabled account (AUTH-BR-06/22)', sessionRow({ status: 'disabled' })],
    ['account of another school', sessionRow({ schoolId: 8 })],
    ['account without a staff role any more (AUTH-BR-22/23)', sessionRow({ roles: ['parent'] })],
    ['account with no roles', sessionRow({ roles: [] })],
  ])('%s -> 401', async (_name, row) => {
    const { authenticate } = makeAuthenticate({ row });
    const req = requestWith(`Bearer ${tokenFor()}`);
    expectCode(await run(authenticate, req), 'UNAUTHORIZED', 401);
    expect(req.user).toBeUndefined();
  });

  test('a database failure is passed on (500), not turned into 401', async () => {
    const failure = new Error('db down');
    const authenticate = createAuthenticate({
      findSession: async () => {
        throw failure;
      },
      clock: () => T0,
    });
    expect((await run(authenticate, requestWith(`Bearer ${tokenFor()}`))).error).toBe(failure);
  });
});

describe('authenticate: the token school must be the host school (AUTH-TC-302)', () => {
  test("another school's token on this host -> 401, no session read", async () => {
    const { authenticate, findSession } = makeAuthenticate();
    const req = requestWith(`Bearer ${tokenFor({ schoolId: 8 })}`);
    expectCode(await run(authenticate, req), 'UNAUTHORIZED', 401);
    expect(findSession).not.toHaveBeenCalled();
  });

  test('a super admin token (schoolId null) on a school portal -> 401', async () => {
    const { authenticate } = makeAuthenticate();
    const req = requestWith(`Bearer ${tokenFor({ schoolId: null, roles: ['super_admin'] })}`);
    expectCode(await run(authenticate, req), 'UNAUTHORIZED', 401);
  });

  test.each([
    ['a school token on the platform portal (AUTH-009)', { kind: 'platform', school: null }],
    ['an unknown host', { kind: 'none', school: null }],
  ])('%s -> 401', async (_name, portal) => {
    const { authenticate } = makeAuthenticate();
    expectCode(
      await run(authenticate, requestWith(`Bearer ${tokenFor()}`, portal)),
      'UNAUTHORIZED',
      401,
    );
  });

  test('resolves the portal itself when no earlier middleware did', async () => {
    const resolvePortal = jest.fn(async (req, _res, next) => {
      req.portal = { kind: 'school', school: SCHOOL };
      next();
    });
    const authenticate = createAuthenticate({
      findSession: async () => sessionRow(),
      resolvePortal,
      clock: () => T0,
    });
    const req = requestWith(`Bearer ${tokenFor()}`);
    delete req.portal;
    expect(await run(authenticate, req)).toEqual({ passed: true });
    expect(resolvePortal).toHaveBeenCalledTimes(1);
  });
});

describe('authorize(...roles) (AUTH-TC-303)', () => {
  const withUser = (roles) => ({ user: { id: 41, schoolId: 7, roles, sessionId: 900 } });

  test('passes when the account holds one of the roles', async () => {
    expect(await run(authorize('principal', 'teacher'), withUser(['teacher']))).toEqual({
      passed: true,
    });
  });

  test('403 FORBIDDEN when it holds none of them', async () => {
    expectCode(await run(authorize('principal'), withUser(['teacher'])), 'FORBIDDEN', 403);
  });

  test('with no roles listed any signed-in account passes', async () => {
    expect(await run(authorize(), withUser(['teacher']))).toEqual({ passed: true });
  });

  test('401 UNAUTHORIZED without req.user', async () => {
    expectCode(await run(authorize('teacher'), {}), 'UNAUTHORIZED', 401);
  });

  test('an unknown role code is a programming error, refused when the route is built', () => {
    expect(() => authorize('admin')).toThrow(TypeError);
  });
});

describe('requirePermission(...permissions) (AUTH-TC-304)', () => {
  const make = (granted) => {
    const loadPermissions = jest.fn(async () => granted);
    return { loadPermissions, requirePermission: createRequirePermission({ loadPermissions }) };
  };
  const withUser = (roles = ['teacher']) => ({
    user: { id: 41, schoolId: 7, roles, sessionId: 900 },
  });

  test("reads the account's permissions for its roles and passes when it holds every one", async () => {
    const { loadPermissions, requirePermission } = make(['parents.view', 'students.view']);
    const req = withUser(['teacher']);
    expect(await run(requirePermission('students.view', 'parents.view'), req)).toEqual({
      passed: true,
    });
    expect(loadPermissions).toHaveBeenCalledWith(['teacher']);
    expect(req.user.permissions).toEqual(['parents.view', 'students.view']);
  });

  test('403 FORBIDDEN when one of the listed permissions is missing', async () => {
    const { requirePermission } = make(['students.view']);
    expectCode(
      await run(requirePermission('students.view', 'students.edit'), withUser()),
      'FORBIDDEN',
      403,
    );
  });

  test('reads once per request, also with two checks on one route', async () => {
    const { loadPermissions, requirePermission } = make(['students.view', 'students.edit']);
    const req = withUser();
    await run(requirePermission('students.view'), req);
    await run(requirePermission('students.edit'), req);
    expect(loadPermissions).toHaveBeenCalledTimes(1);
  });

  test('401 UNAUTHORIZED without req.user, no read', async () => {
    const { loadPermissions, requirePermission } = make(['students.view']);
    expectCode(await run(requirePermission('students.view'), {}), 'UNAUTHORIZED', 401);
    expect(loadPermissions).not.toHaveBeenCalled();
  });

  test('no permission or an unknown code is a programming error, refused when the route is built', () => {
    const { requirePermission } = make([]);
    expect(() => requirePermission()).toThrow(TypeError);
    expect(() => requirePermission('students.fly')).toThrow(TypeError);
  });
});

describe('authenticate: token hardening (AUTH-TC-326)', () => {
  const signed = (payload, options = {}) =>
    jwt.sign(payload, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', subject: '41', ...options });

  test('a token without exp (never expires) -> 401, no session read', async () => {
    const { authenticate, findSession } = makeAuthenticate();
    const token = signed({ schoolId: 7, roles: ['teacher'], sid: 900 });
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
    expect(findSession).not.toHaveBeenCalled();
  });

  test('schoolId as a string -> 401', async () => {
    const { authenticate } = makeAuthenticate();
    const token = signed({ schoolId: '7', roles: ['teacher'], sid: 900 }, { expiresIn: '15m' });
    expectCode(await run(authenticate, requestWith(`Bearer ${token}`)), 'UNAUTHORIZED', 401);
  });

  test.each(['bearer', 'BEARER', 'BeArEr'])(
    'the scheme is case-insensitive (RFC 7235): "%s" passes',
    async (scheme) => {
      const { authenticate } = makeAuthenticate();
      const req = requestWith(`${scheme} ${tokenFor()}`);
      expect(await run(authenticate, req)).toEqual({ passed: true });
    },
  );
});

describe('authenticate on the platform portal (AUTH-009, AUTH-TC-371)', () => {
  const PLATFORM = { kind: 'platform', school: null };
  const ANY = ['school', 'platform'];
  const superRow = (overrides = {}) =>
    sessionRow({ schoolId: null, roles: ['super_admin'], ...overrides });
  const superToken = () => tokenFor({ schoolId: null, roles: ['super_admin'] });

  test('a super admin token: passes, req.user.schoolId null, roles from the DB', async () => {
    const { authenticate } = makeAuthenticate({ row: superRow(), portals: ANY });
    const req = requestWith(`Bearer ${superToken()}`, PLATFORM);
    expect(await run(authenticate, req)).toEqual({ passed: true });
    expect(req.user).toEqual({ id: 41, schoolId: null, roles: ['super_admin'], sessionId: 900 });
  });

  test.each([
    ['lost super_admin', { roles: [] }],
    ['disabled', { status: 'disabled' }],
    ['revoked', { revokedAt: T0 }],
    ['a school account behind a null-school token', { schoolId: 7 }],
  ])('a super admin session %s -> 401', async (_name, overrides) => {
    const { authenticate } = makeAuthenticate({ row: superRow(overrides), portals: ANY });
    expectCode(
      await run(authenticate, requestWith(`Bearer ${superToken()}`, PLATFORM)),
      'UNAUTHORIZED',
      401,
    );
  });

  test('the default authenticate is school-only: a valid super admin session on the platform -> 401 (review fix 1)', async () => {
    const { authenticate, findSession } = makeAuthenticate({ row: superRow() });
    expectCode(
      await run(authenticate, requestWith(`Bearer ${superToken()}`, PLATFORM)),
      'UNAUTHORIZED',
      401,
    );
    expect(findSession).not.toHaveBeenCalled();
  });

  test('a token without the schoolId claim -> 401 (review fix 6)', async () => {
    const { authenticate } = makeAuthenticate({ row: superRow(), portals: ANY });
    const token = jwt.sign({ roles: ['super_admin'], sid: 900 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: '41',
      expiresIn: '5m',
    });
    expectCode(
      await run(authenticate, requestWith(`Bearer ${token}`, PLATFORM)),
      'UNAUTHORIZED',
      401,
    );
  });

  test('an unknown portal kind in portals throws when built', () => {
    expect(() => createAuthenticate({ portals: ['school', 'moon'] })).toThrow(TypeError);
  });

  test('requireSchoolUser: 403 for a super admin (schoolId null), passes a school user, 401 without req.user', async () => {
    expectCode(
      await run(requireSchoolUser, { user: { id: 41, schoolId: null } }),
      'FORBIDDEN',
      403,
    );
    expect(await run(requireSchoolUser, { user: { id: 41, schoolId: 7 } })).toEqual({
      passed: true,
    });
    expectCode(await run(requireSchoolUser, {}), 'UNAUTHORIZED', 401);
  });

  test('a school token (schoolId 7) on the platform: 401 before any session read', async () => {
    const { authenticate, findSession } = makeAuthenticate({ portals: ANY });
    expectCode(
      await run(authenticate, requestWith(`Bearer ${tokenFor()}`, PLATFORM)),
      'UNAUTHORIZED',
      401,
    );
    expect(findSession).not.toHaveBeenCalled();
  });
});
