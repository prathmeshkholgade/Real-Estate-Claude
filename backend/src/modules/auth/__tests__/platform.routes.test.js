// The super admin on the platform portal admin.<APP_BASE_DOMAIN> (AUTH-009, AUTH-BR-01/05/08..18,
// DEC-002) against the *_test database: login (lookup on school_key 0 only, always two-step),
// two-step verify and resend, refresh, logout and GET /me on the platform host, and every
// cross-portal refusal in both directions. Lock settings pinned to the ticket's values (5 wrong
// passwords, 5 minutes). Each run creates its own super admins ("tc-plat-...") and one school with
// its accounts, and deletes them afterwards. AUTH-TC-363..
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';

process.env.AUTH_LOCK_THRESHOLD = '5';
process.env.AUTH_LOCK_MINUTES = '5';

const { AUTH_RULES, authMessages, formatMessage } = await import('@real-estate/shared');
const { createApp } = await import('../../../app.js');
const { env } = await import('../../../config/env.js');
const { models, sequelize } = await import('../../../models/index.js');
const { hashToken, verifyAccessToken } = await import('../../../utils/jwt.js');
const { hashPassword } = await import('../../../utils/password.js');
const { formatClockTime } = await import('../../../utils/time.js');
const { getTestOutbox } = await import('../auth.testOutbox.js');
const { authenticate, authenticateAnyPortal, authorize, requirePermission, requireSchoolUser } =
  await import('../../../middlewares/authenticate.js');

const { School, User, UserRole, AuthEvent, SignInSession, LoginChallenge } = models;
// Test-only routes of "another module" (review fix 1): authenticate is school-only by default;
// the any-portal variant is opt-in per route.
const ok = (req, res) => res.json({ success: true, data: { user: req.user } });
const testRoutes = Router();
testRoutes.get('/__plat/school-only', authenticate, ok);
testRoutes.get(
  '/__plat/any/students',
  authenticateAnyPortal,
  requirePermission('students.view'),
  ok,
);
testRoutes.get('/__plat/any/open', authenticateAnyPortal, authorize(), ok);
testRoutes.get('/__plat/any/school-data', authenticateAnyPortal, requireSchoolUser, ok);
const app = createApp({ extraRoutes: testRoutes });
const PASSWORD = 'Correct-horse-42';
const WRONG = 'Wrong-horse-42';
const UA = 'jest-platform-test/1.0';
const PLATFORM_HOST = `admin.${env.APP_BASE_DOMAIN}`;
const e = authMessages.errors;

const stamp = Date.now().toString(36);
const schoolIds = [];
const platformUserIds = [];
let passwordHash;
let school;

const randomLetters = (n) =>
  Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
    '',
  );

// Unique mobiles per run: +9163 + 5 digits from the clock + a 3-digit sequence (super admins
// share the platform key 0, so their mobiles must differ from every other super admin's).
const mobileBase = Date.now() % 100000;
let seq = 0;
const nextMobile = () => {
  seq += 1;
  return `+9163${String(mobileBase).padStart(5, '0')}${String(seq).padStart(3, '0')}`;
};

const makeSuperAdmin = async ({ roles = ['super_admin'], ...fields } = {}) => {
  const mobile = nextMobile();
  const user = await User.create({
    schoolId: null,
    fullName: `Platform Person ${seq}`,
    email: `tc-plat-${seq}-${stamp}@example.test`,
    mobile,
    passwordHash,
    ...fields,
  });
  platformUserIds.push(user.id);
  for (const role of roles) await User.assignRole(user.id, role);
  return user;
};

const makeSchoolAccount = async (roles) => {
  const mobile = nextMobile();
  const user = await User.create({
    schoolId: school.id,
    fullName: `School Person ${seq}`,
    email: `tc-plat-s${seq}-${stamp}@example.test`,
    staffId: `TCP-${stamp}-${seq}`.toUpperCase().slice(0, 20),
    mobile,
    passwordHash,
  });
  for (const role of roles) await User.assignRole(user.id, role);
  return user;
};

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  school = await School.create({
    slug: `tc-plat-a-${stamp}`,
    code: `TP${randomLetters(6)}`,
    name: 'Platform Test School A',
    shortName: 'PlatA',
  });
  schoolIds.push(school.id);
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

const schoolHost = () => `${school.slug}.${env.APP_BASE_DOMAIN}`;
const post = (path, body, { host = PLATFORM_HOST, cookie } = {}) => {
  const req = request(app).post(path).set('Host', host).set('User-Agent', UA);
  if (cookie !== undefined) req.set('Cookie', `refresh_token=${cookie}`);
  return req.send(body);
};
const login = (user, { host, password = PASSWORD, keepLoggedIn } = {}) =>
  post(
    '/api/auth/login',
    { identifier: user.email, password, ...(keepLoggedIn ? { keepLoggedIn } : {}) },
    { host },
  );
const verify = (challengeToken, code, host) =>
  post('/api/auth/two-step/verify', { challengeToken, code }, { host });
const resend = (challengeToken, host) =>
  post('/api/auth/two-step/resend', { challengeToken }, { host });
const refresh = (cookie, host) => post('/api/auth/refresh', undefined, { host, cookie });
const logout = (cookie, host) => post('/api/auth/logout', undefined, { host, cookie });
const me = (accessToken, host = PLATFORM_HOST) =>
  request(app).get('/api/auth/me').set('Host', host).set('Authorization', `Bearer ${accessToken}`);

const latestCode = async (mobile) => {
  const res = await request(app)
    .get(`/api/test/two-step/latest-code/${encodeURIComponent(mobile)}`)
    .set('Host', PLATFORM_HOST);
  expect(res.status).toBe(200);
  return res.body.data.code;
};
const refreshCookieOf = (res) =>
  (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
const cookieValue = (cookie) => decodeURIComponent(cookie.split(';')[0].split('=')[1]);
const eventsOf = (userId) =>
  AuthEvent.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
const typesOf = async (userId) => (await eventsOf(userId)).map((ev) => ev.eventType);
const sessionsOf = (userId) => SignInSession.findAll({ where: { userId }, raw: true });
const attemptOf = (token) =>
  LoginChallenge.findOne({ where: { tokenHash: hashToken(token) }, raw: true });
const otherCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const shiftCode = (token, seconds) =>
  sequelize.query(
    `UPDATE login_challenges SET code_sent_at = code_sent_at - INTERVAL ? SECOND,
       code_expires_at = code_expires_at - INTERVAL ? SECOND WHERE token_hash = ?`,
    { replacements: [seconds, seconds, hashToken(token)] },
  );
const errorBody = (code, message, details) => ({
  success: false,
  error: { code, message, ...(details ? { details } : {}) },
});
const INVALID = errorBody('INVALID_CREDENTIALS', e.invalidCredentials, {
  threshold: 5,
  lockMinutes: 5,
});
const ENDED = errorBody('TWO_STEP_CHALLENGE_ENDED', e.challengeEnded);
const SESSION_EXPIRED = errorBody('SESSION_EXPIRED', e.sessionExpired);
const UNAUTHORIZED = {
  success: false,
  error: { code: 'UNAUTHORIZED', message: expect.any(String) },
};

// Password step on the given host: -> { token, code }
const startAttempt = async (user, host = PLATFORM_HOST) => {
  const res = await login(user, { host });
  expect(res.status).toBe(200);
  expect(res.body.data.status).toBe('two_step_required');
  return { token: res.body.data.challengeToken, code: await latestCode(user.mobile) };
};
// Full platform sign-in: -> { accessToken, cookie, body }
const signInOnPlatform = async (user) => {
  const { token, code } = await startAttempt(user);
  const res = await verify(token, code);
  expect(res.status).toBe(200);
  return {
    accessToken: res.body.data.accessToken,
    cookie: cookieValue(refreshCookieOf(res)),
    body: res.body.data,
  };
};
// Full school sign-in of a non-admin staff account: -> { accessToken, cookie }
const signInOnSchool = async (user) => {
  const res = await login(user, { host: schoolHost() });
  expect(res.status).toBe(200);
  return { accessToken: res.body.data.accessToken, cookie: cookieValue(refreshCookieOf(res)) };
};

describe('POST /api/auth/login on the platform portal (AUTH-TC-363, AUTH-BR-05/12)', () => {
  test('a super admin with the right password: 200 two_step_required, no session, no cookie; code_sent with school NULL', async () => {
    const admin = await makeSuperAdmin();
    const res = await login(admin, { keepLoggedIn: true });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data).sort()).toEqual([
      'challengeToken',
      'codeExpiresAt',
      'fullName',
      'mobileMasked',
      'resendAvailableAt',
      'status',
      'triesLeft',
    ]);
    expect(res.body.data).toMatchObject({
      status: 'two_step_required',
      fullName: admin.fullName,
      mobileMasked: `+91 ${admin.mobile.slice(3, 8)} ••••${admin.mobile.slice(-1)}`,
      triesLeft: AUTH_RULES.twoStepMaxWrongCodes,
    });
    expect(refreshCookieOf(res)).toBeUndefined();
    expect(await sessionsOf(admin.id)).toHaveLength(0);
    const events = await eventsOf(admin.id);
    expect(events.map((ev) => ev.eventType)).toEqual(['two_step_code_sent']);
    expect(events[0]).toMatchObject({ schoolId: null, userAgent: UA });
  });

  test('the SMS names no school (platform text) and holds the code', async () => {
    const admin = await makeSuperAdmin();
    const { code } = await startAttempt(admin);
    const sms = getTestOutbox({ enabled: true }).latest('sms', admin.mobile);
    expect(sms.message).toBe(
      formatMessage(authMessages.sms.twoStepCodePlatform, {
        code,
        minutes: AUTH_RULES.twoStepCodeTtlSeconds / 60,
      }),
    );
  });

  test.each([
    ['a teacher', ['teacher']],
    ['a principal', ['principal']],
  ])(
    '%s of a school with the right password: 401 INVALID_CREDENTIALS, nothing about the account',
    async (_n, roles) => {
      const user = await makeSchoolAccount(roles);
      const res = await login(user);
      expect(res.status).toBe(401);
      expect(res.body).toEqual(INVALID);
      expect(await sessionsOf(user.id)).toHaveLength(0);
      expect(await eventsOf(user.id)).toHaveLength(0);
    },
  );

  test('a school account by staff ID on the platform: 401 INVALID_CREDENTIALS', async () => {
    const user = await makeSchoolAccount(['teacher']);
    const res = await post('/api/auth/login', { identifier: user.staffId, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(INVALID);
  });

  test('a super admin on a school portal: 401 INVALID_CREDENTIALS (the other direction)', async () => {
    const admin = await makeSuperAdmin();
    const res = await login(admin, { host: schoolHost() });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(INVALID);
    expect(await eventsOf(admin.id)).toHaveLength(0);
  });

  test('a wrong password: 401 INVALID_CREDENTIALS, login_failed with school NULL', async () => {
    const admin = await makeSuperAdmin();
    const res = await login(admin, { password: WRONG });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(INVALID);
    const events = await eventsOf(admin.id);
    expect(events.map((ev) => ev.eventType)).toEqual(['login_failed']);
    expect(events[0].schoolId).toBeNull();
    expect((await User.findByPk(admin.id, { raw: true })).failedLoginCount).toBe(1);
  });

  test('a disabled super admin: 403 ACCOUNT_DISABLED after the right password, event with school NULL', async () => {
    const admin = await makeSuperAdmin({ status: 'disabled' });
    const res = await login(admin);
    expect(res.status).toBe(403);
    expect(res.body).toEqual(errorBody('ACCOUNT_DISABLED', e.accountDisabled));
    const events = await eventsOf(admin.id);
    expect(events.map((ev) => ev.eventType)).toEqual(['login_refused_disabled']);
    expect(events[0].schoolId).toBeNull();
  });

  test('a platform account without the super_admin role: the right password counts as a wrong one (401, login_failed, count +1; assumed)', async () => {
    const nobody = await makeSuperAdmin({ roles: [] });
    await User.update({ failedLoginCount: 2 }, { where: { id: nobody.id } });
    const res = await login(nobody);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(INVALID);
    const events = await eventsOf(nobody.id);
    expect(events.map((ev) => ev.eventType)).toEqual(['login_failed']);
    expect(events[0].schoolId).toBeNull();
    // Not reset by the right password: one more wrong attempt.
    expect((await User.findByPk(nobody.id, { raw: true })).failedLoginCount).toBe(3);
  });

  test('a DISABLED platform account without super_admin: the same 401 (not ACCOUNT_DISABLED), counted', async () => {
    const nobody = await makeSuperAdmin({ roles: [], status: 'disabled' });
    const res = await login(nobody);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(INVALID);
    expect(await typesOf(nobody.id)).toEqual(['login_failed']);
    expect((await User.findByPk(nobody.id, { raw: true })).failedLoginCount).toBe(1);
  });

  test('a platform account without super_admin: 5 right passwords lock it (423), like 5 wrong ones', async () => {
    const nobody = await makeSuperAdmin({ roles: [] });
    for (let i = 1; i <= 4; i += 1) expect((await login(nobody)).status).toBe(401);
    const res = await login(nobody);
    expect(res.status).toBe(423);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
    expect((await User.findByPk(nobody.id, { raw: true })).lockedUntil).not.toBeNull();
  });

  test('an unknown email on the platform host: the same 401 body; only an account-less login_failed (school NULL)', async () => {
    const ua = `jest-platform-unknown-${stamp}`;
    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', PLATFORM_HOST)
      .set('User-Agent', ua)
      .send({ identifier: `tc-plat-nobody-${stamp}@example.test`, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(INVALID);
    const events = await AuthEvent.findAll({ where: { userAgent: ua }, raw: true });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ eventType: 'login_failed', userId: null, schoolId: null });
    await AuthEvent.destroy({ where: { userAgent: ua } });
  });

  test("5 wrong passwords with a super admin's email on a school host leave the super admin unlocked", async () => {
    const admin = await makeSuperAdmin();
    for (let i = 1; i <= 5; i += 1) {
      expect((await login(admin, { host: schoolHost(), password: WRONG })).status).toBe(401);
    }
    const row = await User.findByPk(admin.id, { raw: true });
    expect(row).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    expect(await eventsOf(admin.id)).toHaveLength(0);
    expect((await login(admin)).status).toBe(200);
  });

  test("5 wrong passwords with a teacher's email on the platform host leave the teacher unlocked", async () => {
    const teacher = await makeSchoolAccount(['teacher']);
    for (let i = 1; i <= 5; i += 1) {
      expect((await login(teacher, { password: WRONG })).status).toBe(401);
    }
    const row = await User.findByPk(teacher.id, { raw: true });
    expect(row).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    expect(await eventsOf(teacher.id)).toHaveLength(0);
    expect((await login(teacher, { host: schoolHost() })).status).toBe(200);
  });

  test('a super admin without a mobile cannot exist (chk_users_platform_identity), so NO_MOBILE is a unit test', async () => {
    await expect(
      User.create({
        schoolId: null,
        fullName: 'No Mobile',
        email: `tc-plat-nomobile-${stamp}@example.test`,
        passwordHash,
      }),
    ).rejects.toThrow(/chk_users_platform_identity/);
  });
});

describe('lockout of the super admin (AUTH-TC-364, AUTH-BR-08..10)', () => {
  test('5 wrong passwords: 423 ACCOUNT_LOCKED with the unlock time in Asia/Kolkata; the right password stays locked', async () => {
    const admin = await makeSuperAdmin();
    for (let i = 1; i <= 4; i += 1) {
      expect((await login(admin, { password: WRONG })).status).toBe(401);
    }
    const res = await login(admin, { password: WRONG });
    expect(res.status).toBe(423);
    const row = await User.findByPk(admin.id, { raw: true });
    const unlockAt = new Date(row.lockedUntil).toISOString();
    const unlockTime = formatClockTime(row.lockedUntil, 'Asia/Kolkata', { roundUp: true });
    expect(res.body).toEqual(
      errorBody(
        'ACCOUNT_LOCKED',
        formatMessage(authMessages.alerts.lockedText, { count: 5, time: unlockTime }),
        { unlockAt, unlockTime, lockMinutes: 5, threshold: 5 },
      ),
    );
    // Asia/Kolkata is UTC+05:30, never UTC itself.
    expect(unlockTime).not.toBe(formatClockTime(row.lockedUntil, 'UTC', { roundUp: true }));

    const during = await login(admin);
    expect(during.status).toBe(423);
    expect(during.body.error.details.unlockAt).toBe(unlockAt);
    expect(await LoginChallenge.count({ where: { userId: admin.id } })).toBe(0);

    const events = await eventsOf(admin.id);
    expect(events.map((ev) => ev.eventType)).toEqual([
      'login_failed',
      'login_failed',
      'login_failed',
      'login_failed',
      'login_failed',
      'account_locked',
      'login_refused_locked',
    ]);
    expect(events.every((ev) => ev.schoolId === null)).toBe(true);
  });

  test('after the lock ends the right password starts the two-step again', async () => {
    const admin = await makeSuperAdmin();
    await User.update(
      { lockedUntil: new Date(Date.now() - 60_000), failedLoginCount: 0 },
      { where: { id: admin.id } },
    );
    const res = await login(admin);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('two_step_required');
  });
});

describe('two-step on the platform portal (AUTH-TC-365, AUTH-BR-12..17)', () => {
  test('the right code: 200 signed_in, schoolId null, school null, token schoolId null with sid, cookie', async () => {
    const admin = await makeSuperAdmin();
    const { token, code } = await startAttempt(admin);
    const res = await verify(token, code);
    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.status).toBe('signed_in');
    expect(data.user).toEqual({
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      staffId: null,
      mobileMasked: `+91 ${admin.mobile.slice(3, 8)} ••••${admin.mobile.slice(-1)}`,
      schoolId: null,
      roles: ['super_admin'],
      permissions: ['schools.manage', 'schools.view'],
      school: null,
    });
    const payload = verifyAccessToken(data.accessToken);
    expect(payload).toMatchObject({
      sub: String(admin.id),
      schoolId: null,
      roles: ['super_admin'],
    });
    const [session] = await sessionsOf(admin.id);
    expect(payload.sid).toBe(Number(session.id));
    expect(refreshCookieOf(res)).toBeDefined();
    expect((await attemptOf(token)).status).toBe('passed');

    const events = await eventsOf(admin.id);
    expect(events.map((ev) => ev.eventType)).toEqual([
      'two_step_code_sent',
      'two_step_passed',
      'login_succeeded',
    ]);
    expect(events.every((ev) => ev.schoolId === null)).toBe(true);
  });

  test('a wrong code: 401 TWO_STEP_CODE_WRONG with tries left, event with school NULL', async () => {
    const admin = await makeSuperAdmin();
    const { token, code } = await startAttempt(admin);
    const res = await verify(token, otherCode(code));
    expect(res.status).toBe(401);
    expect(res.body).toEqual(
      errorBody('TWO_STEP_CODE_WRONG', formatMessage(e.codeWrong, { n: 2 }), { triesLeft: 2 }),
    );
    const events = await eventsOf(admin.id);
    expect(events.at(-1)).toMatchObject({ eventType: 'two_step_code_wrong', schoolId: null });
  });

  test('resend on the platform: 200 with a new code (platform SMS), event with school NULL', async () => {
    const admin = await makeSuperAdmin();
    const { token, code } = await startAttempt(admin);
    await shiftCode(token, AUTH_RULES.twoStepResendWaitSeconds);
    const res = await resend(token);
    expect(res.status).toBe(200);
    expect(res.body.data.resendsLeft).toBe(AUTH_RULES.twoStepMaxResends - 1);
    const fresh = await latestCode(admin.mobile);
    const sms = getTestOutbox({ enabled: true }).latest('sms', admin.mobile);
    expect(sms.message).toContain(fresh);
    expect(sms.message).not.toContain('{schoolShortName}');
    if (fresh !== code) expect((await verify(token, code)).status).toBe(401);
    expect((await verify(token, fresh)).status).toBe(200);
    expect(
      (await eventsOf(admin.id)).find((ev) => ev.eventType === 'two_step_code_resent'),
    ).toMatchObject({
      schoolId: null,
    });
  });

  test("a super admin's challenge on a school host: verify and resend 401 TWO_STEP_CHALLENGE_ENDED, attempt untouched", async () => {
    const admin = await makeSuperAdmin();
    const { token, code } = await startAttempt(admin);
    await shiftCode(token, AUTH_RULES.twoStepResendWaitSeconds);
    const before = await attemptOf(token);
    const v = await verify(token, code, schoolHost());
    expect(v.status).toBe(401);
    expect(v.body).toEqual(ENDED);
    const r = await resend(token, schoolHost());
    expect(r.status).toBe(401);
    expect(r.body).toEqual(ENDED);
    expect(await attemptOf(token)).toEqual(before);
    expect(await sessionsOf(admin.id)).toHaveLength(0);
    // Still usable on its own portal.
    expect((await verify(token, code)).status).toBe(200);
  });

  test("a school admin's challenge on the platform host: verify and resend 401 TWO_STEP_CHALLENGE_ENDED, attempt untouched", async () => {
    const principal = await makeSchoolAccount(['principal']);
    const { token, code } = await startAttempt(principal, schoolHost());
    await shiftCode(token, AUTH_RULES.twoStepResendWaitSeconds);
    const before = await attemptOf(token);
    const v = await verify(token, code);
    expect(v.status).toBe(401);
    expect(v.body).toEqual(ENDED);
    const r = await resend(token);
    expect(r.status).toBe(401);
    expect(r.body).toEqual(ENDED);
    expect(await attemptOf(token)).toEqual(before);
    expect(await sessionsOf(principal.id)).toHaveLength(0);
    expect((await verify(token, code, schoolHost())).status).toBe(200);
  });

  test('a super admin disabled after the password step: verify 401 TWO_STEP_CHALLENGE_ENDED', async () => {
    const admin = await makeSuperAdmin();
    const { token, code } = await startAttempt(admin);
    await User.update({ status: 'disabled' }, { where: { id: admin.id } });
    const res = await verify(token, code);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ENDED);
    expect(await sessionsOf(admin.id)).toHaveLength(0);
    expect((await attemptOf(token)).status).toBe('pending');
  });

  test('a super admin who lost super_admin after the password step: verify 401 TWO_STEP_CHALLENGE_ENDED', async () => {
    const admin = await makeSuperAdmin();
    const { token, code } = await startAttempt(admin);
    await UserRole.destroy({ where: { userId: admin.id } });
    const res = await verify(token, code);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ENDED);
    expect(await sessionsOf(admin.id)).toHaveLength(0);
  });
});

describe('refresh and logout on the platform portal (AUTH-TC-366, AUTH-BR-19..23)', () => {
  test('refresh: 200 { accessToken (schoolId null), user (school null) } and a rotated cookie', async () => {
    const admin = await makeSuperAdmin();
    const { cookie } = await signInOnPlatform(admin);
    const res = await refresh(cookie);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: admin.id, schoolId: null, school: null });
    const payload = verifyAccessToken(res.body.data.accessToken);
    expect(payload).toMatchObject({
      sub: String(admin.id),
      schoolId: null,
      roles: ['super_admin'],
    });
    const next = cookieValue(refreshCookieOf(res));
    expect(next).not.toBe(cookie);
    // The old one is now replaced: a second use is reuse (session revoked).
    expect((await refresh(cookie)).status).toBe(401);
    expect(await typesOf(admin.id)).toContain('refresh_token_reused');
    expect(
      (await eventsOf(admin.id)).filter((ev) => ev.eventType === 'refresh_token_reused')[0]
        .schoolId,
    ).toBeNull();
  });

  test('a super admin who lost super_admin: refresh 401 SESSION_EXPIRED', async () => {
    const admin = await makeSuperAdmin();
    const { cookie } = await signInOnPlatform(admin);
    await UserRole.destroy({ where: { userId: admin.id } });
    const res = await refresh(cookie);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(SESSION_EXPIRED);
  });

  test("a super admin's cookie on a school host: refresh 401 SESSION_EXPIRED, logout 204 without revoking", async () => {
    const admin = await makeSuperAdmin();
    const { cookie } = await signInOnPlatform(admin);
    const r = await refresh(cookie, schoolHost());
    expect(r.status).toBe(401);
    expect(r.body).toEqual(SESSION_EXPIRED);
    expect((await logout(cookie, schoolHost())).status).toBe(204);
    const [session] = await sessionsOf(admin.id);
    expect(session.revokedAt).toBeNull();
    expect((await refresh(cookie)).status).toBe(200);
  });

  test("a school account's cookie on the platform host: refresh 401 SESSION_EXPIRED, logout 204 without revoking", async () => {
    const teacher = await makeSchoolAccount(['teacher']);
    const { cookie } = await signInOnSchool(teacher);
    const r = await refresh(cookie);
    expect(r.status).toBe(401);
    expect(r.body).toEqual(SESSION_EXPIRED);
    expect((await logout(cookie)).status).toBe(204);
    const [session] = await sessionsOf(teacher.id);
    expect(session.revokedAt).toBeNull();
    expect(await typesOf(teacher.id)).toEqual(['login_succeeded']);
    expect((await refresh(cookie, schoolHost())).status).toBe(200);
  });

  test('logout on the platform: 204, cookie cleared, session revoked (logout), event with school NULL', async () => {
    const admin = await makeSuperAdmin();
    const { cookie, accessToken } = await signInOnPlatform(admin);
    const res = await logout(cookie);
    expect(res.status).toBe(204);
    expect(cookieValue(refreshCookieOf(res))).toBe('');
    const [session] = await sessionsOf(admin.id);
    expect(session.revokeReason).toBe('logout');
    const last = (await eventsOf(admin.id)).at(-1);
    expect(last).toMatchObject({ eventType: 'logout', schoolId: null });
    expect((await refresh(cookie)).status).toBe(401);
    expect((await me(accessToken)).status).toBe(401);
  });
});

describe('GET /api/auth/me on the platform portal (AUTH-TC-367, AUTH-006 contract)', () => {
  test('a super admin token: 200 Me with schoolId null and school null', async () => {
    const admin = await makeSuperAdmin();
    const { accessToken, body } = await signInOnPlatform(admin);
    const res = await me(accessToken);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(body.user);
    expect(res.body.data).toMatchObject({ schoolId: null, school: null, roles: ['super_admin'] });
  });

  test('a super admin token on a school host: 401 UNAUTHORIZED', async () => {
    const admin = await makeSuperAdmin();
    const { accessToken } = await signInOnPlatform(admin);
    const res = await me(accessToken, schoolHost());
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  test('a school token on the platform host: 401 UNAUTHORIZED', async () => {
    const teacher = await makeSchoolAccount(['teacher']);
    const { accessToken } = await signInOnSchool(teacher);
    const res = await me(accessToken);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  test('roles are fresh: a super admin who lost super_admin, or was disabled, gets 401', async () => {
    const admin = await makeSuperAdmin();
    const { accessToken } = await signInOnPlatform(admin);
    await UserRole.destroy({ where: { userId: admin.id } });
    expect((await me(accessToken)).status).toBe(401);

    const other = await makeSuperAdmin();
    const signedIn = await signInOnPlatform(other);
    await User.update({ status: 'disabled' }, { where: { id: other.id } });
    expect((await me(signedIn.accessToken)).status).toBe(401);
  });
});

describe('forgot, reset, invitation and branding stay school-only (AUTH-TC-368)', () => {
  const NOT_FOUND = errorBody('SCHOOL_NOT_FOUND', e.schoolNotFound);
  const token = 'a'.repeat(64);

  test.each([
    ['/api/auth/password/forgot', { identifier: 'someone@example.test' }],
    ['/api/auth/password/reset', { token, password: PASSWORD, confirmPassword: PASSWORD }],
    ['/api/auth/invitation/accept', { token, password: PASSWORD, confirmPassword: PASSWORD }],
  ])('POST %s on the platform host: 404 SCHOOL_NOT_FOUND', async (path, body) => {
    const res = await post(path, body);
    expect(res.status).toBe(404);
    expect(res.body).toEqual(NOT_FOUND);
  });

  test('GET /api/schools/current/branding on the platform host: 404', async () => {
    const res = await request(app).get('/api/schools/current/branding').set('Host', PLATFORM_HOST);
    expect(res.status).toBe(404);
  });
});

describe('other modules: authenticate is school-only by default, the platform is opt-in (AUTH-TC-372, review fix 1)', () => {
  const get = (path, accessToken, host = PLATFORM_HOST) =>
    request(app).get(`/api${path}`).set('Host', host).set('Authorization', `Bearer ${accessToken}`);
  const FORBIDDEN = { success: false, error: { code: 'FORBIDDEN', message: expect.any(String) } };

  test('a super admin token on the platform host: 401 on a school-only route (plain authenticate)', async () => {
    const admin = await makeSuperAdmin();
    const { accessToken } = await signInOnPlatform(admin);
    const res = await get('/__plat/school-only', accessToken);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  test('a super admin on an any-portal route: 403 from requirePermission(students.view); 403 from requireSchoolUser', async () => {
    const admin = await makeSuperAdmin();
    const { accessToken } = await signInOnPlatform(admin);
    const perm = await get('/__plat/any/students', accessToken);
    expect(perm.status).toBe(403);
    expect(perm.body).toEqual(FORBIDDEN);
    const schoolData = await get('/__plat/any/school-data', accessToken);
    expect(schoolData.status).toBe(403);
    expect(schoolData.body).toEqual(FORBIDDEN);
  });

  test('authorize() with no roles on an any-portal route admits the super admin (documented)', async () => {
    const admin = await makeSuperAdmin();
    const { accessToken } = await signInOnPlatform(admin);
    const res = await get('/__plat/any/open', accessToken);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({
      id: admin.id,
      schoolId: null,
      roles: ['super_admin'],
    });
  });

  test('a teacher on its school host: passes the school-only route, requireSchoolUser and students.view', async () => {
    const teacher = await makeSchoolAccount(['teacher']);
    const { accessToken } = await signInOnSchool(teacher);
    for (const path of ['/__plat/school-only', '/__plat/any/school-data', '/__plat/any/students']) {
      expect((await get(path, accessToken, schoolHost())).status).toBe(200);
    }
  });
});
