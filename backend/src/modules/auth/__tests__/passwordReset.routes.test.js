// POST /api/auth/password/forgot and /password/reset (AUTH-007, AUTH-BR-09, 22, 24..28, 37)
// against the *_test database. Each run creates its own schools ("tc-pwr-...") and accounts and
// deletes everything afterwards (links and sessions go with the accounts by ON DELETE CASCADE).
// The emailed link is read through the test-only hook GET /api/test/password/latest-reset-link.
// AUTH-TC-339..
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import { authMessages, commonMessages } from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { createRateLimiter } from '../../../middlewares/rateLimiter.js';
import { models, sequelize } from '../../../models/index.js';
import { hashToken } from '../../../utils/jwt.js';
import { hashPassword, verifyPassword } from '../../../utils/password.js';
import { createAuthRouter } from '../auth.routes.js';
import { verifyCredentials } from '../credentials.service.js';
import { forgotPassword } from '../passwordReset.service.js';
import { signIn } from '../signIn.service.js';
import { startTwoStep } from '../twoStep.service.js';

// Many real bcrypt checks per test: on a busy machine they need more than Jest's 5 seconds.
jest.setTimeout(30_000);

const { School, User, AuthEvent, SignInSession, PasswordResetToken, LoginChallenge } = models;
const app = createApp();
const PASSWORD = 'Correct-horse-42';
const NEW_PASSWORD = 'Brand-new-pass-7';
const UA = 'jest-pwr-test/1.0';
const FORGOT = '/api/auth/password/forgot';
const RESET = '/api/auth/password/reset';
const GENERIC = { success: true, data: { message: authMessages.success.forgotPassword } };
const LINK_INVALID = {
  success: false,
  error: { code: 'LINK_INVALID', message: authMessages.errors.linkInvalid },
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
    slug: `tc-pwr-${tag}-${stamp}`,
    code: `TP${randomLetters(6)}`,
    name: `Reset Test School ${tag.toUpperCase()}`,
    shortName,
  });
  schoolIds.push(school.id);
  return school;
};

let seq = 0;
const makeAccount = async (
  school = schoolA,
  { roles = ['teacher'], status = 'active', withPassword = true, mobile = null } = {},
) => {
  seq += 1;
  const user = await User.create({
    schoolId: school.id,
    fullName: `Reset Person ${seq}`,
    email: `tc-pwr-${seq}-${stamp}@example.test`,
    staffId: `TCP-${stamp}-${seq}`.toUpperCase().slice(0, 20),
    passwordHash: withPassword ? passwordHash : null,
    status,
    mobile,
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
const post = (path, body, { school = schoolA, agent = app } = {}) =>
  request(agent).post(path).set('Host', hostOf(school)).set('User-Agent', UA).send(body);
const forgot = (identifier, options) => post(FORGOT, { identifier }, options);
const reset = (token, password = NEW_PASSWORD, options = {}) =>
  post(RESET, { token, password, confirmPassword: options.confirmPassword ?? password }, options);
const login = (user, password = PASSWORD, school = schoolA) =>
  post('/api/auth/login', { identifier: user.email, password }, { school });

const latestLink = (emailAddress) =>
  request(app)
    .get(`/api/test/password/latest-reset-link/${encodeURIComponent(emailAddress)}`)
    .set('Host', hostOf(schoolA));
const requestLink = async (user, school = schoolA) => {
  expect((await forgot(user.email, { school })).body).toEqual(GENERIC);
  const res = await latestLink(user.email);
  expect(res.status).toBe(200);
  return res.body.data.token;
};

const linksOf = (userId) =>
  PasswordResetToken.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
const eventsOf = (userId) =>
  AuthEvent.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
const typesOf = async (userId) => (await eventsOf(userId)).map((e) => e.eventType);
const passwordOf = async (userId) =>
  (await User.unscoped().findByPk(userId, { attributes: ['passwordHash'], raw: true }))
    .passwordHash;

describe('POST /password/forgot: one generic answer (AUTH-TC-339, AUTH-BR-24/25)', () => {
  test('unknown, disabled, non-staff, password-less and other-school accounts: same answer, no link', async () => {
    const disabled = await makeAccount(schoolA, { status: 'disabled' });
    const parent = await makeAccount(schoolA, { roles: ['parent'] });
    const noPassword = await makeAccount(schoolA, { withPassword: false });
    const otherSchool = await makeAccount(schoolB);
    const unknown = `tc-pwr-nobody-${stamp}@example.test`;
    for (const identifier of [
      unknown,
      disabled.email,
      parent.email,
      noPassword.email,
      otherSchool.email,
      disabled.staffId,
    ]) {
      const res = await forgot(identifier);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(GENERIC);
    }
    for (const user of [disabled, parent, noPassword, otherSchool]) {
      expect(await linksOf(user.id)).toEqual([]);
      expect((await latestLink(user.email)).status).toBe(404);
    }
    const reasons = async (user) => (await eventsOf(user.id)).map((e) => e.reason);
    expect(await reasons(disabled)).toEqual(['account_disabled', 'account_disabled']);
    expect(await reasons(parent)).toEqual(['not_staff']);
    expect(await reasons(noPassword)).toEqual(['no_password']);
    expect(await eventsOf(otherSchool.id)).toEqual([]);
    const anonymous = await AuthEvent.findAll({
      where: { schoolId: schoolA.id, userId: null, eventType: 'password_reset_requested' },
      raw: true,
    });
    expect(anonymous.length).toBeGreaterThanOrEqual(2); // unknown + the other school's account
  });

  test('422 with the shared identifier messages; 404 on a host without a school', async () => {
    const res = await post(FORGOT, {});
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ identifier: [authMessages.identifier.required] });
    const bad = await post(FORGOT, { identifier: 'a@', extra: 1 });
    expect(bad.body.error.fields).toEqual({
      identifier: [authMessages.identifier.emailInvalid],
      extra: [commonMessages.unknownField],
    });
    const none = await request(app)
      .post(FORGOT)
      .set('Host', `tc-pwr-none-${stamp}.${env.APP_BASE_DOMAIN}`)
      .send({ identifier: 'a@b.test' });
    expect(none.status).toBe(404);
  });
});

describe('POST /password/forgot: the link (AUTH-TC-340, AUTH-BR-25/28)', () => {
  test('an active staff account (by email or staff ID): one pending 30-minute link, hash only, emailed', async () => {
    const user = await makeAccount();
    const res = await forgot(user.staffId.toLowerCase());
    expect(res.body).toEqual(GENERIC);
    const hook = (await latestLink(user.email)).body.data;
    expect(hook.link).toBe(
      `http://${schoolA.slug}.${env.APP_BASE_DOMAIN}/reset-password?token=${hook.token}`,
    );
    expect(JSON.stringify(res.body)).not.toContain(hook.token);
    const [link] = await linksOf(user.id);
    expect(link).toMatchObject({
      purpose: 'reset',
      status: 'pending',
      tokenHash: hashToken(hook.token),
      requestedByUserId: null,
    });
    expect(new Date(link.expiresAt) - new Date(link.createdAt)).toBe(30 * 60 * 1000);
    const types = await typesOf(user.id);
    expect(types).toEqual(['password_reset_requested']);
    expect((await eventsOf(user.id))[0]).toMatchObject({ reason: null, schoolId: schoolA.id });
  });

  test('a new request supersedes the earlier link (AUTH-BR-25); only the newest works', async () => {
    const user = await makeAccount();
    const first = await requestLink(user);
    const second = await requestLink(user);
    expect(first).not.toBe(second);
    expect((await linksOf(user.id)).map((l) => l.status)).toEqual(['superseded', 'pending']);
    expect((await reset(first)).body).toEqual(LINK_INVALID);
    expect((await reset(second)).status).toBe(200);
  });

  test('the hook matches the email address case-insensitively and 404s without a link', async () => {
    const user = await makeAccount();
    const token = await requestLink(user);
    expect((await latestLink(user.email.toUpperCase())).body.data.token).toBe(token);
    expect((await latestLink(`tc-pwr-never-${stamp}@example.test`)).status).toBe(404);
  });
});

describe('POST /password/forgot: the same work for every case (AUTH-TC-341, timing)', () => {
  const statementsOf = async (send) => {
    const seen = [];
    sequelize.addHook('afterQuery', 'count-statements', (_options, query) =>
      seen.push(String(query.sql)),
    );
    try {
      await send();
    } finally {
      sequelize.removeHook('afterQuery', 'count-statements');
    }
    return seen.map((sql) => /^[A-Za-z]+/.exec(sql.trim())?.[0].toUpperCase() ?? '');
  };

  test('unknown, disabled, not-staff, no-password, no-email and limited send the statements of a sent link', async () => {
    const user = await makeAccount();
    const disabled = await makeAccount(schoolA, { status: 'disabled' });
    const parent = await makeAccount(schoolA, { roles: ['parent'] });
    const noPassword = await makeAccount(schoolA, { withPassword: false });
    const noEmail = await makeAccount();
    await User.update({ email: null }, { where: { id: noEmail.id } });
    const limited = await makeAccount();
    for (let i = 0; i < 3; i += 1) await requestLink(limited);

    const sent = await statementsOf(() => forgot(user.email));
    expect(sent).toContain('START');
    expect(sent).toContain('COMMIT');
    // The link INSERT (inside the transaction) is the one write a refused request replaces with a
    // read; the event INSERT comes after the COMMIT in every case (review D2).
    const commit = sent.indexOf('COMMIT');
    expect(sent.slice(commit)).toEqual(['COMMIT', 'INSERT']);
    const asRead = sent.map((kind, i) => (kind === 'INSERT' && i < commit ? 'SELECT' : kind));
    expect(asRead).not.toEqual(sent);
    for (const identifier of [
      `tc-pwr-shape-${stamp}@example.test`,
      disabled.email,
      parent.email,
      noPassword.email,
      noEmail.staffId,
      limited.email,
    ]) {
      expect(await statementsOf(() => forgot(identifier))).toEqual(asRead);
    }
    expect((await typesOf(limited.id)).at(-1)).toBe('password_reset_limited');
    // With an earlier link, the supersede UPDATE replaces a stand-in read: same kinds otherwise.
    const again = await statementsOf(() => forgot(user.email));
    expect(again.map((kind) => (kind === 'UPDATE' ? 'SELECT' : kind))).toEqual(sent);
  });
});

describe('POST /password/forgot: at most 3 per hour per account (AUTH-TC-342, AUTH-BR-26)', () => {
  test('the 4th within an hour: same answer, no link, no email, password_reset_limited', async () => {
    const user = await makeAccount();
    const tokens = [];
    for (let i = 0; i < 3; i += 1) tokens.push(await requestLink(user));
    const fourth = await forgot(user.email);
    expect(fourth.body).toEqual(GENERIC);
    expect(await linksOf(user.id)).toHaveLength(3);
    expect((await latestLink(user.email)).body.data.token).toBe(tokens[2]);
    expect((await typesOf(user.id)).at(-1)).toBe('password_reset_limited');
    // The third link still works after the ignored 4th request.
    expect((await reset(tokens[2])).status).toBe(200);
  });

  test('an hour later (injected clock) a request is sent again', async () => {
    const user = await makeAccount();
    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
    const portal = { kind: 'school', school: schoolA.get({ plain: true }) };
    const ask = (at) =>
      forgotPassword({ portal, body: { identifier: user.email }, now: at, context: { ip: '::1' } });
    for (let i = 0; i < 3; i += 1) await ask(now);
    await ask(new Date(now.getTime() + 59 * 60 * 1000));
    expect(await linksOf(user.id)).toHaveLength(3);
    await ask(new Date(now.getTime() + 60 * 60 * 1000 + 1000));
    expect(await linksOf(user.id)).toHaveLength(4);
  });

  test('the per-IP limit applies too (AUTH-BR-37): 429 TOO_MANY_REQUESTS', async () => {
    const limited = createApp({
      extraRoutes: Router().use(
        '/__test/auth',
        createAuthRouter({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) }),
      ),
    });
    for (const path of ['/api/__test/auth/password/forgot', '/api/__test/auth/password/reset']) {
      await post(path, {}, { agent: limited });
      const res = await post(path, {}, { agent: limited });
      expect(res.status).toBe(429);
      expect(res.body.error).toEqual({
        code: 'TOO_MANY_REQUESTS',
        message: commonMessages.tooManyRequests,
      });
    }
  });
});

describe('POST /password/reset: success (AUTH-TC-343, AUTH-BR-09/22/27)', () => {
  test('new password works, account unlocked, every session revoked, access tokens refused at once', async () => {
    const user = await makeAccount();
    const first = await login(user);
    const second = await login(user);
    expect(first.status).toBe(200);
    await User.update(
      { failedLoginCount: 3, lockedUntil: new Date(Date.now() + 10 * 60 * 1000) },
      { where: { id: user.id } },
    );
    const token = await requestLink(user);

    const res = await reset(token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { message: authMessages.success.passwordReset },
    });
    expect(res.headers['set-cookie']).toBeUndefined(); // no auto-login

    const row = await User.unscoped().findByPk(user.id, { raw: true });
    expect(row).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    expect(row.passwordChangedAt).not.toBeNull();
    expect(await verifyPassword(NEW_PASSWORD, row.passwordHash)).toBe(true);
    const sessions = await SignInSession.findAll({ where: { userId: user.id }, raw: true });
    expect(sessions).toHaveLength(2);
    for (const s of sessions) {
      expect(s.revokeReason).toBe('password_reset');
      expect(s.revokedAt).not.toBeNull();
    }
    for (const signedIn of [first, second]) {
      const me = await request(app)
        .get('/api/auth/me')
        .set('Host', hostOf(schoolA))
        .set('Authorization', `Bearer ${signedIn.body.data.accessToken}`);
      expect(me.status).toBe(401);
    }
    const [link] = await linksOf(user.id);
    expect(link).toMatchObject({ status: 'used' });
    expect(link.endedAt).not.toBeNull();
    expect((await typesOf(user.id)).at(-1)).toBe('password_reset_completed');

    expect((await login(user)).status).toBe(401);
    expect((await login(user, NEW_PASSWORD)).status).toBe(200);
  });
});

describe('POST /password/reset: refusals (AUTH-TC-344)', () => {
  test('the current password again: 422 fields.password = sameAsCurrent, link still live', async () => {
    const user = await makeAccount();
    const token = await requestLink(user);
    const res = await reset(token, PASSWORD);
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: commonMessages.invalidInput,
      fields: { password: [authMessages.password.sameAsCurrent] },
    });
    expect((await linksOf(user.id))[0].status).toBe('pending');
    expect(await passwordOf(user.id)).toBe(passwordHash);
  });

  test('unknown, used, expired, invitation-purpose and other-school links: 400 LINK_INVALID', async () => {
    expect((await reset('0'.repeat(64))).body).toEqual(LINK_INVALID);

    const used = await makeAccount();
    const usedToken = await requestLink(used);
    expect((await reset(usedToken)).status).toBe(200);
    expect((await reset(usedToken, 'Another-pass-8')).body).toEqual(LINK_INVALID);

    const expired = await makeAccount();
    const expiredToken = await requestLink(expired);
    await sequelize.query(
      `UPDATE password_reset_tokens
       SET created_at = created_at - INTERVAL 31 MINUTE, expires_at = expires_at - INTERVAL 31 MINUTE
       WHERE user_id = ?`,
      { replacements: [expired.id] },
    );
    expect((await reset(expiredToken)).body).toEqual(LINK_INVALID);

    const invited = await makeAccount();
    const invitationToken = 'c'.repeat(63) + String(seq % 10);
    await PasswordResetToken.create({
      userId: invited.id,
      purpose: 'invitation',
      tokenHash: hashToken(invitationToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      requestedIp: '127.0.0.1',
    });
    expect((await reset(invitationToken)).body).toEqual(LINK_INVALID);

    const other = await makeAccount(schoolB);
    const otherToken = await requestLink(other, schoolB);
    expect((await reset(otherToken, NEW_PASSWORD, { school: schoolA })).body).toEqual(LINK_INVALID);

    // None of the refused links changed a password.
    for (const user of [expired, invited, other]) {
      expect(await passwordOf(user.id)).toBe(passwordHash);
    }
    expect((await typesOf(expired.id)).includes('password_reset_completed')).toBe(false);
  });

  test('a disabled account cannot use its link', async () => {
    const user = await makeAccount();
    const token = await requestLink(user);
    await User.update({ status: 'disabled' }, { where: { id: user.id } });
    expect((await reset(token)).body).toEqual(LINK_INVALID);
  });

  test('422 with the shared password, confirm and token messages', async () => {
    const res = await post(RESET, { token: 'xyz', password: 'abc', confirmPassword: 'abd' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({
      token: [authMessages.linkToken.invalid],
      password: [authMessages.password.min, authMessages.password.number],
      confirmPassword: [authMessages.confirmPassword.mismatch],
    });
    const empty = await post(RESET, {});
    expect(empty.body.error.fields).toEqual({
      token: [authMessages.linkToken.invalid],
      password: [authMessages.password.required],
      confirmPassword: [authMessages.confirmPassword.required],
    });
  });
});

describe('concurrency (AUTH-TC-345)', () => {
  test('two resets with one link at once: one 200, one LINK_INVALID, no 500', async () => {
    const user = await makeAccount();
    const token = await requestLink(user);
    const results = await Promise.all([
      reset(token, 'Parallel-one-1'),
      reset(token, 'Parallel-two-2'),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 400]);
    expect((await typesOf(user.id)).filter((t) => t === 'password_reset_completed')).toHaveLength(
      1,
    );
  });

  test('two forgot requests of one account at once: one live link, no 500', async () => {
    const user = await makeAccount();
    const results = await Promise.all([forgot(user.email), forgot(user.email)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const statuses = (await linksOf(user.id)).map((l) => l.status).sort();
    expect(statuses).toEqual(['pending', 'superseded']);
  });

  test('first requests of different fresh accounts at once: no deadlock, each one live link', async () => {
    const users = await Promise.all([makeAccount(), makeAccount(), makeAccount(), makeAccount()]);
    const results = await Promise.all(users.map((u) => forgot(u.email)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    for (const user of users) {
      expect((await linksOf(user.id)).map((l) => l.status)).toEqual(['pending']);
    }
  });

  test('resets of different accounts at once (sessions revoked in parallel): no 500', async () => {
    const users = await Promise.all([makeAccount(), makeAccount(), makeAccount()]);
    for (const user of users) await login(user);
    const tokens = [];
    for (const user of users) tokens.push(await requestLink(user));
    const results = await Promise.all(tokens.map((t) => reset(t)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  });
});

describe('review fixes: a failing email on the real database (AUTH-TC-348, review D2/fix 3)', () => {
  test('generic answer; the new link is gone, the earlier one pending again; only a failure event', async () => {
    const user = await makeAccount();
    const earlier = await requestLink(user);
    const [first] = await linksOf(user.id);
    const eventsBefore = await eventsOf(user.id);
    const portal = { kind: 'school', school: schoolA.get({ plain: true }) };
    const logged = [];
    const result = await forgotPassword({
      portal,
      body: { identifier: user.email },
      context: { ip: '::1', userAgent: UA },
      email: { send: async () => Promise.reject(new Error(`smtp refused ${user.email}`)) },
      logger: { error: (...args) => logged.push(args) },
    });
    expect(result).toEqual({ body: { message: authMessages.success.forgotPassword } });
    const links = await linksOf(user.id);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ id: first.id, status: 'pending', endedAt: null });
    const added = (await eventsOf(user.id)).slice(eventsBefore.length);
    expect(added.map((e) => [e.eventType, e.reason])).toEqual([
      ['password_reset_requested', 'email_failed'],
    ]);
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain(user.email);
    // The earlier link still works.
    expect((await reset(earlier)).status).toBe(200);
  });

  test('a failing first email leaves no link at all', async () => {
    const user = await makeAccount();
    const portal = { kind: 'school', school: schoolA.get({ plain: true }) };
    await forgotPassword({
      portal,
      body: { identifier: user.email },
      email: { send: async () => Promise.reject(new Error('down')) },
      logger: { error: () => {} },
    });
    expect(await linksOf(user.id)).toEqual([]);
    expect((await eventsOf(user.id)).map((e) => e.reason)).toEqual(['email_failed']);
  });
});

describe('review fixes: a reset cuts out old-password sign-ins (AUTH-TC-349, review fix 1)', () => {
  test('a pending two-step attempt ends (superseded); its code no longer signs in', async () => {
    const admin = await makeAccount(schoolA, {
      roles: ['school_admin'],
      mobile: `+9161${String(Date.now()).slice(-6)}${seq % 10}${Math.floor(Math.random() * 10)}`,
    });
    const started = await login(admin);
    expect(started.body.data.status).toBe('two_step_required');
    const codeRes = await request(app)
      .get(`/api/test/two-step/latest-code/${encodeURIComponent(admin.mobile)}`)
      .set('Host', hostOf(schoolA));
    const { code } = codeRes.body.data;

    expect((await reset(await requestLink(admin))).status).toBe(200);
    const [attempt] = await LoginChallenge.findAll({ where: { userId: admin.id }, raw: true });
    expect(attempt).toMatchObject({ status: 'superseded' });
    expect(attempt.endedAt).not.toBeNull();
    const ended = (await eventsOf(admin.id)).filter(
      (e) => e.eventType === 'two_step_attempt_ended',
    );
    expect(ended.map((e) => e.reason)).toEqual(['superseded']);

    const verify = await post('/api/auth/two-step/verify', {
      challengeToken: started.body.data.challengeToken,
      code,
    });
    expect(verify.status).toBe(401);
    expect(verify.body.error.code).toBe('TWO_STEP_CHALLENGE_ENDED');
    expect(await SignInSession.count({ where: { userId: admin.id } })).toBe(0);
  });

  test('a password that changes between the check and the sign-in commit: 401, no session', async () => {
    const user = await makeAccount();
    const portal = { kind: 'school', school: schoolA.get({ plain: true }) };
    const verified = await verifyCredentials({
      portal,
      identifier: user.email,
      password: PASSWORD,
    });
    // A reset commits now, after bcrypt and before the sign-in's transaction.
    await User.update(
      { passwordHash: await hashPassword(NEW_PASSWORD), passwordChangedAt: new Date() },
      { where: { id: user.id } },
    );
    await expect(
      signIn({ user: verified, school: portal.school, keepLoggedIn: false }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(await SignInSession.count({ where: { userId: user.id } })).toBe(0);
    expect((await typesOf(user.id)).includes('login_succeeded')).toBe(false);

    // Control: with nothing changed the same call signs in.
    const fresh = await verifyCredentials({
      portal,
      identifier: user.email,
      password: NEW_PASSWORD,
    });
    const done = await signIn({ user: fresh, school: portal.school, keepLoggedIn: false });
    expect(typeof done.body.accessToken).toBe('string');
    expect(JSON.stringify(done.body)).not.toMatch(/passwordStamp|passwordHash/);
  });
});

describe('review fix: a reset between the password check and the two-step start (AUTH-TC-400)', () => {
  test('401 INVALID_CREDENTIALS, no attempt, no event, no SMS; an unchanged password still starts one', async () => {
    const admin = await makeAccount(schoolA, {
      roles: ['school_admin'],
      mobile: `+9162${String(Date.now()).slice(-6)}${seq % 10}${Math.floor(Math.random() * 10)}`,
    });
    const token = await requestLink(admin);
    const portal = { kind: 'school', school: schoolA.get({ plain: true }) };
    const check = (password) =>
      verifyCredentials({ portal, identifier: admin.email, password, context: { ip: '::1' } });
    const sent = [];
    const start = (user) =>
      startTwoStep({
        user,
        school: portal.school,
        context: { ip: '::1' },
        sms: { send: async (message) => sent.push(message) },
      });

    const verified = await check(PASSWORD);
    // The reset commits now: after bcrypt, before the attempt is written.
    expect((await reset(token)).status).toBe(200);
    const before = await typesOf(admin.id);

    // The same answer as a wrong password.
    const wrong = await login(admin, 'Not-the-password-1');
    await User.update({ failedLoginCount: 0 }, { where: { id: admin.id } });
    const refused = await start(verified).catch((err) => err);
    expect(refused).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: wrong.body.error.message,
      details: wrong.body.error.details,
    });
    expect(sent).toEqual([]);
    expect(await LoginChallenge.count({ where: { userId: admin.id } })).toBe(0);
    expect(await typesOf(admin.id)).toEqual([...before, 'login_failed']); // the wrong login above

    const started = await start(await check(NEW_PASSWORD));
    expect(started.body.status).toBe('two_step_required');
    expect(JSON.stringify(started.body)).not.toMatch(/passwordStamp|passwordHash/);
    expect(sent).toHaveLength(1);
  });
});

describe('review fix: forgot for an account without an email (AUTH-TC-401)', () => {
  test('the generic answer, no link, reason no_email, an earlier link untouched', async () => {
    const user = await makeAccount();
    await requestLink(user);
    const [earlier] = await linksOf(user.id);
    await User.update({ email: null }, { where: { id: user.id } });
    const res = await forgot(user.staffId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(GENERIC);
    expect(await linksOf(user.id)).toEqual([earlier]);
    expect((await eventsOf(user.id)).map((e) => [e.eventType, e.reason])).toEqual([
      ['password_reset_requested', null],
      ['password_reset_requested', 'no_email'],
    ]);
  });
});

describe('review fixes: more refusals (AUTH-TC-350, review fix 4)', () => {
  test('refresh with a cookie from before the reset: 401 SESSION_EXPIRED', async () => {
    const user = await makeAccount();
    const signedIn = await login(user);
    const cookie = (signedIn.headers['set-cookie'] ?? []).find((c) =>
      c.startsWith('refresh_token='),
    );
    expect(cookie).toBeDefined();
    expect((await reset(await requestLink(user))).status).toBe(200);
    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Host', hostOf(schoolA))
      .set('Cookie', cookie.split(';')[0]);
    expect(res.status).toBe(401);
    expect(res.body.error).toEqual({
      code: 'SESSION_EXPIRED',
      message: authMessages.errors.sessionExpired,
    });
  });

  test('reset on a host without a school: 404 SCHOOL_NOT_FOUND, the link untouched', async () => {
    const user = await makeAccount();
    const token = await requestLink(user);
    const res = await request(app)
      .post(RESET)
      .set('Host', `tc-pwr-none-${stamp}.${env.APP_BASE_DOMAIN}`)
      .send({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SCHOOL_NOT_FOUND');
    expect((await linksOf(user.id))[0].status).toBe('pending');
  });
});
