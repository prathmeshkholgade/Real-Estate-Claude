// The invitation (AUTH-008, AUTH-BR-07, 38) against the *_test database: createInvitation (the
// service a later staff-management module calls; no public route), POST /api/auth/invitation/accept
// and the invitation same-school trigger. Each run creates its own schools ("tc-inv-...") and
// accounts and deletes everything afterwards (links go with the accounts by ON DELETE CASCADE).
// The emailed link is read through the test-only hook GET /api/test/invitation/latest-link.
// AUTH-TC-354..
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { authMessages, commonMessages } from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { createRateLimiter } from '../../../middlewares/rateLimiter.js';
import { models, sequelize } from '../../../models/index.js';
import { hashToken } from '../../../utils/jwt.js';
import { hashPassword, verifyPassword } from '../../../utils/password.js';
import { createAuthRouter } from '../auth.routes.js';
import { createInvitation } from '../invitation.service.js';

const { School, User, AuthEvent, SignInSession, PasswordResetToken } = models;
const app = createApp();
const PASSWORD = 'Correct-horse-42';
const FIRST_PASSWORD = 'First-pass-word-7';
const UA = 'jest-inv-test/1.0';
const ACCEPT = '/api/auth/invitation/accept';
const RESET = '/api/auth/password/reset';
const PASSWORD_SET = { success: true, data: { message: authMessages.success.passwordSet } };
const LINK_INVALID = {
  success: false,
  error: { code: 'LINK_INVALID', message: authMessages.errors.linkInvalid },
};
const HOUR_MS = 60 * 60 * 1000;

const stamp = Date.now().toString(36);
const schoolIds = [];
const platformUserIds = [];
let passwordHash;
let schoolA;
let schoolB;
let inviterA; // a school admin of school A
let inviterB; // a school admin of school B
let superAdmin;

const randomLetters = (n) =>
  Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
    '',
  );

const makeSchool = async (tag, shortName) => {
  const school = await School.create({
    slug: `tc-inv-${tag}-${stamp}`,
    code: `TI${randomLetters(6)}`,
    name: `Invitation Test School ${tag.toUpperCase()}`,
    shortName,
  });
  schoolIds.push(school.id);
  return school;
};

let seq = 0;
const makeAccount = async (
  school = schoolA,
  { roles = ['teacher'], status = 'active', withPassword = false, mobile = null } = {},
) => {
  seq += 1;
  const user = await User.create({
    schoolId: school?.id ?? null,
    fullName: `Invited Person ${seq}`,
    email: `tc-inv-${seq}-${stamp}@example.test`,
    staffId: school ? `TCI-${stamp}-${seq}`.toUpperCase().slice(0, 20) : null,
    passwordHash: withPassword ? passwordHash : null,
    status,
    mobile,
  });
  for (const role of roles) await User.assignRole(user.id, role);
  if (!school) platformUserIds.push(user.id);
  return user;
};

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  schoolA = await makeSchool('a', 'Alpha');
  schoolB = await makeSchool('b', 'Beta');
  inviterA = await makeAccount(schoolA, {
    roles: ['school_admin'],
    withPassword: true,
    mobile: '+919000000171',
  });
  inviterB = await makeAccount(schoolB, {
    roles: ['school_admin'],
    withPassword: true,
    mobile: '+919000000172',
  });
  superAdmin = await makeAccount(null, {
    roles: ['super_admin'],
    withPassword: true,
    mobile: '+919000000173',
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
const post = (path, body, { school = schoolA, agent = app } = {}) =>
  request(agent).post(path).set('Host', hostOf(school)).set('User-Agent', UA).send(body);
const accept = (token, password = FIRST_PASSWORD, options = {}) =>
  post(ACCEPT, { token, password, confirmPassword: options.confirmPassword ?? password }, options);
const login = (user, password, school = schoolA) =>
  post('/api/auth/login', { identifier: user.email, password }, { school });

const latestInvitation = (emailAddress) =>
  request(app)
    .get(`/api/test/invitation/latest-link/${encodeURIComponent(emailAddress)}`)
    .set('Host', hostOf(schoolA));
const invite = async (user, inviter = inviterA, extra = {}) => {
  const result = await createInvitation({
    userId: user.id,
    requestedByUserId: inviter.id,
    context: { ip: '::1', userAgent: UA },
    ...extra,
  });
  const hook = await latestInvitation(user.email);
  expect(hook.status).toBe(200);
  expect(hook.body.data.link).toBe(result.link);
  return { ...result, token: hook.body.data.token };
};

const linksOf = (userId) =>
  PasswordResetToken.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
const eventsOf = (userId) =>
  AuthEvent.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
// A pending invitation row written straight to the DB, for accounts createInvitation refuses
// (review fix 1) but the acceptance must still refuse on its own.
const rawLink = async (user, purpose = 'invitation') => {
  seq += 1;
  const token = (seq % 16).toString(16).repeat(63) + String(seq % 10);
  await PasswordResetToken.create({
    userId: user.id,
    purpose,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + HOUR_MS),
    requestedIp: '127.0.0.1',
    requestedByUserId: purpose === 'invitation' ? inviterA.id : null,
  });
  return token;
};
const typesOf = async (userId) => (await eventsOf(userId)).map((e) => e.eventType);
const passwordOf = async (userId) =>
  (await User.unscoped().findByPk(userId, { attributes: ['passwordHash'], raw: true }))
    .passwordHash;

describe('createInvitation on the database (AUTH-TC-354, AUTH-BR-38)', () => {
  test('one pending 72-hour link, hash only, with the inviter; emailed; invitation_sent', async () => {
    const user = await makeAccount();
    const { link, token, expiresAt } = await invite(user);
    expect(link).toBe(
      `http://${schoolA.slug}.${env.APP_BASE_DOMAIN}/accept-invitation?token=${token}`,
    );
    const [row] = await linksOf(user.id);
    expect(row).toMatchObject({
      purpose: 'invitation',
      status: 'pending',
      tokenHash: hashToken(token),
      requestedByUserId: inviterA.id,
      requestedIp: '::1',
    });
    expect(new Date(row.expiresAt) - new Date(row.createdAt)).toBe(72 * HOUR_MS);
    expect(new Date(row.expiresAt)).toEqual(expiresAt);
    expect(JSON.stringify(row)).not.toContain(token);
    const events = await eventsOf(user.id);
    expect(events.map((e) => [e.eventType, e.schoolId, e.reason])).toEqual([
      ['invitation_sent', schoolA.id, null],
    ]);
    expect(JSON.stringify(events)).not.toContain(token);
  });

  test('a new invitation supersedes the earlier live link (an invitation or a reset link); only the newest works', async () => {
    const user = await makeAccount();
    const resetToken = await rawLink(user, 'reset');
    const first = await invite(user);
    const second = await invite(user);
    expect((await linksOf(user.id)).map((l) => [l.purpose, l.status])).toEqual([
      ['reset', 'superseded'],
      ['invitation', 'superseded'],
      ['invitation', 'pending'],
    ]);
    expect((await accept(first.token)).body).toEqual(LINK_INVALID);
    expect(
      (
        await post(RESET, {
          token: resetToken,
          password: FIRST_PASSWORD,
          confirmPassword: FIRST_PASSWORD,
        })
      ).body,
    ).toEqual(LINK_INVALID);
    expect((await accept(second.token)).body).toEqual(PASSWORD_SET);
  });

  test('a failing email: INTERNAL_ERROR, the new link gone, the earlier one pending again, no event', async () => {
    const user = await makeAccount();
    const earlier = await invite(user);
    const [first] = await linksOf(user.id);
    const logged = [];
    let sentText;
    await expect(
      createInvitation({
        userId: user.id,
        requestedByUserId: inviterA.id,
        email: {
          send: async ({ text }) => {
            sentText = text;
            throw new Error(`smtp refused ${user.email}`);
          },
        },
        logger: { error: (...args) => logged.push(args) },
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    const withdrawnToken = /token=([0-9a-f]{64})/.exec(sentText)[1];
    expect(JSON.stringify(logged)).not.toContain(withdrawnToken);
    const links = await linksOf(user.id);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ id: first.id, status: 'pending', endedAt: null });
    expect(await typesOf(user.id)).toEqual(['invitation_sent']);
    expect(JSON.stringify(logged)).not.toContain(user.email);
    expect((await accept(earlier.token)).status).toBe(200);
  });

  test('an account with a password and a live reset link: 409 CONFLICT, the reset link still pending, no email (review fix 1)', async () => {
    const user = await makeAccount(schoolA, { withPassword: true });
    const resetToken = await rawLink(user, 'reset');
    await expect(
      createInvitation({ userId: user.id, requestedByUserId: inviterA.id }),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    expect((await linksOf(user.id)).map((l) => [l.purpose, l.status])).toEqual([
      ['reset', 'pending'],
    ]);
    expect((await latestInvitation(user.email)).status).toBe(404);
    expect(await typesOf(user.id)).toEqual([]);
    expect(
      (
        await post(RESET, {
          token: resetToken,
          password: FIRST_PASSWORD,
          confirmPassword: FIRST_PASSWORD,
        })
      ).status,
    ).toBe(200);
  });

  test('a disabled, a parent, a student account and an inactive school: 404 NOT_FOUND, nothing written (review fix 1)', async () => {
    const inactive = await makeSchool('off', 'Off');
    await School.update({ status: 'inactive' }, { where: { id: inactive.id } });
    const targets = [
      await makeAccount(schoolA, { status: 'disabled' }),
      await makeAccount(schoolA, { roles: ['parent'] }),
      await makeAccount(schoolA, { roles: ['student'] }),
      await makeAccount(inactive),
    ];
    for (const user of targets) {
      await expect(
        createInvitation({ userId: user.id, requestedByUserId: superAdmin.id }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await linksOf(user.id)).toEqual([]);
      expect((await latestInvitation(user.email)).status).toBe(404);
      expect(await typesOf(user.id)).toEqual([]);
    }
  });

  test('forgot for an invited password-less account: generic 200, the invitation still pending and accepted, no reset email (review fix 2)', async () => {
    const user = await makeAccount();
    const { token } = await invite(user);
    const res = await post('/api/auth/password/forgot', { identifier: user.email });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { message: authMessages.success.forgotPassword },
    });
    expect((await linksOf(user.id)).map((l) => [l.purpose, l.status])).toEqual([
      ['invitation', 'pending'],
    ]);
    const resetHook = await request(app)
      .get(`/api/test/password/latest-reset-link/${encodeURIComponent(user.email)}`)
      .set('Host', hostOf(schoolA));
    expect(resetHook.status).toBe(404);
    expect((await accept(token)).body).toEqual(PASSWORD_SET);
  });

  test('an unknown account: 404 NOT_FOUND, nothing written', async () => {
    await expect(
      createInvitation({ userId: 2_000_000_000, requestedByUserId: inviterA.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('the inviter (AUTH-TC-355, trg_password_reset_tokens_same_school)', () => {
  test('an inviter of another school is refused by the trigger: 404 NOT_FOUND, nothing changed, nothing sent', async () => {
    const user = await makeAccount();
    const earlier = await invite(user);
    await expect(
      createInvitation({ userId: user.id, requestedByUserId: inviterB.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    // The whole transaction rolled back: the earlier link was not superseded.
    expect((await linksOf(user.id)).map((l) => l.status)).toEqual(['pending']);
    expect((await latestInvitation(user.email)).body.data.token).toBe(earlier.token);
    expect(await typesOf(user.id)).toEqual(['invitation_sent']);
  });

  test('an unknown inviter: 404 NOT_FOUND (the trigger fires before the FK check)', async () => {
    const user = await makeAccount();
    await expect(
      createInvitation({ userId: user.id, requestedByUserId: 2_000_000_000 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await linksOf(user.id)).toEqual([]);
  });

  test('a super admin inviter is allowed; a same-school inviter too', async () => {
    const user = await makeAccount(schoolB);
    await invite(user, superAdmin);
    expect((await linksOf(user.id))[0]).toMatchObject({
      requestedByUserId: superAdmin.id,
      status: 'pending',
    });
    const other = await makeAccount(schoolB);
    await invite(other, inviterB);
    expect(
      (
        await accept((await latestInvitation(user.email)).body.data.token, FIRST_PASSWORD, {
          school: schoolB,
        })
      ).body,
    ).toEqual(PASSWORD_SET);
  });
});

describe('POST /invitation/accept: success (AUTH-TC-356, AUTH-BR-38)', () => {
  test('sets the first password; no sign-in; the person can then log in; the link works once', async () => {
    const user = await makeAccount();
    const { token } = await invite(user);
    const res = await accept(token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(PASSWORD_SET);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await SignInSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await verifyPassword(FIRST_PASSWORD, await passwordOf(user.id))).toBe(true);
    const [link] = await linksOf(user.id);
    expect(link).toMatchObject({ status: 'used' });
    expect(link.endedAt).not.toBeNull();
    const events = await eventsOf(user.id);
    expect(events.map((e) => e.eventType)).toEqual(['invitation_sent', 'invitation_accepted']);
    expect(events[1]).toMatchObject({ schoolId: schoolA.id, userAgent: UA });

    expect((await accept(token, 'Another-pass-8')).body).toEqual(LINK_INVALID);
    const signedIn = await login(user, FIRST_PASSWORD);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.data.accessToken).toEqual(expect.any(String));
  });

  test('a locked password-less account is unlocked by accepting (assumed, as a reset)', async () => {
    const user = await makeAccount();
    await User.update(
      { failedLoginCount: 5, lockedUntil: new Date(Date.now() + 10 * 60 * 1000) },
      { where: { id: user.id } },
    );
    const { token } = await invite(user);
    expect((await accept(token)).status).toBe(200);
    expect((await login(user, FIRST_PASSWORD)).status).toBe(200);
  });
});

describe('POST /invitation/accept: refusals (AUTH-TC-357)', () => {
  test('unknown, expired, other-school and reset-purpose links: 400 LINK_INVALID (used: AUTH-TC-356; the 72-hour edge: AUTH-TC-353)', async () => {
    expect((await accept('0'.repeat(64))).body).toEqual(LINK_INVALID);

    const expired = await makeAccount();
    const expiredToken = (await invite(expired)).token;
    await sequelize.query(
      `UPDATE password_reset_tokens
       SET created_at = created_at - INTERVAL 72 HOUR, expires_at = expires_at - INTERVAL 72 HOUR
       WHERE user_id = ?`,
      { replacements: [expired.id] },
    );
    expect((await accept(expiredToken)).body).toEqual(LINK_INVALID);

    const other = await makeAccount(schoolB);
    const otherToken = (await invite(other, inviterB)).token;
    expect((await accept(otherToken, FIRST_PASSWORD, { school: schoolA })).body).toEqual(
      LINK_INVALID,
    );

    const withReset = await makeAccount(schoolA, { withPassword: true });
    const resetToken = await rawLink(withReset, 'reset');
    expect((await accept(resetToken)).body).toEqual(LINK_INVALID);

    for (const user of [expired, other]) expect(await passwordOf(user.id)).toBeNull();
    expect(await passwordOf(withReset.id)).toBe(passwordHash);
    expect((await linksOf(other.id))[0].status).toBe('pending');
    expect((await typesOf(expired.id)).includes('invitation_accepted')).toBe(false);
  });

  test.each([
    ['an account that already has a password', { withPassword: true }],
    ['a disabled account', { status: 'disabled' }],
    ['a parent account (developer decision 2026-12-02)', { roles: ['parent'] }],
    ['a student account', { roles: ['student'] }],
  ])('%s: 400 LINK_INVALID, the password unchanged, the link still pending', async (_n, opts) => {
    // createInvitation refuses these accounts (review fix 1); the link can still exist (the
    // account changed after its invitation), so the acceptance refuses on its own.
    const user = await makeAccount(schoolA, opts);
    const before = await passwordOf(user.id);
    const token = await rawLink(user);
    expect((await accept(token)).body).toEqual(LINK_INVALID);
    expect(await passwordOf(user.id)).toBe(before);
    expect((await linksOf(user.id))[0].status).toBe('pending');
    expect(await typesOf(user.id)).toEqual([]);
  });

  test('an account disabled after its invitation: 400 LINK_INVALID', async () => {
    const user = await makeAccount();
    const { token } = await invite(user);
    await User.update({ status: 'disabled' }, { where: { id: user.id } });
    expect((await accept(token)).body).toEqual(LINK_INVALID);
    expect(await passwordOf(user.id)).toBeNull();
  });

  test('the reset endpoint refuses an invitation link (AUTH-BR-38: its own flow)', async () => {
    const user = await makeAccount();
    const { token } = await invite(user);
    expect(
      (await post(RESET, { token, password: FIRST_PASSWORD, confirmPassword: FIRST_PASSWORD }))
        .body,
    ).toEqual(LINK_INVALID);
    expect(await passwordOf(user.id)).toBeNull();
    expect((await accept(token)).status).toBe(200);
  });

  test('422 with the shared password, confirm and token messages (parity with acceptInvitationSchema)', async () => {
    const res = await post(ACCEPT, { token: 'xyz', password: 'abc', confirmPassword: 'abd' });
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: commonMessages.invalidInput,
      fields: {
        token: [authMessages.linkToken.invalid],
        password: [authMessages.password.min, authMessages.password.number],
        confirmPassword: [authMessages.confirmPassword.mismatch],
      },
    });
    const empty = await post(ACCEPT, {});
    expect(empty.body.error.fields).toEqual({
      token: [authMessages.linkToken.invalid],
      password: [authMessages.password.required],
      confirmPassword: [authMessages.confirmPassword.required],
    });
    const token = 'a'.repeat(64);
    const cases = [
      ['a'.repeat(73) + '1', authMessages.password.max],
      ['é'.repeat(40) + '1', authMessages.password.maxBytes],
      ['12345678', authMessages.password.letter],
      ['abcdefgh', authMessages.password.number],
    ];
    for (const [password, message] of cases) {
      const r = await post(ACCEPT, { token, password, confirmPassword: password });
      expect(r.body.error.fields).toEqual({ password: [message] });
    }
    const unknown = await post(ACCEPT, {
      token,
      password: FIRST_PASSWORD,
      confirmPassword: FIRST_PASSWORD,
      schoolId: 1,
    });
    expect(unknown.body.error.fields).toEqual({ schoolId: [commonMessages.unknownField] });
  });

  test('a host without a school: 404 SCHOOL_NOT_FOUND, the link untouched', async () => {
    const user = await makeAccount();
    const { token } = await invite(user);
    const res = await request(app)
      .post(ACCEPT)
      .set('Host', `tc-inv-none-${stamp}.${env.APP_BASE_DOMAIN}`)
      .send({ token, password: FIRST_PASSWORD, confirmPassword: FIRST_PASSWORD });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SCHOOL_NOT_FOUND');
    expect((await linksOf(user.id))[0].status).toBe('pending');
  });

  test('the per-IP limit applies (AUTH-BR-37): 429 TOO_MANY_REQUESTS', async () => {
    const limited = createApp({
      extraRoutes: Router().use(
        '/__test/auth',
        createAuthRouter({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) }),
      ),
    });
    const path = '/api/__test/auth/invitation/accept';
    await post(path, {}, { agent: limited });
    const res = await post(path, {}, { agent: limited });
    expect(res.status).toBe(429);
    expect(res.body.error).toEqual({
      code: 'TOO_MANY_REQUESTS',
      message: commonMessages.tooManyRequests,
    });
  });
});

describe('concurrency (AUTH-TC-358)', () => {
  test('two accepts with one link at once: one 200, one LINK_INVALID, one invitation_accepted', async () => {
    const user = await makeAccount();
    const { token } = await invite(user);
    const results = await Promise.all([
      accept(token, 'Parallel-one-1'),
      accept(token, 'Parallel-two-2'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await typesOf(user.id)).filter((t) => t === 'invitation_accepted')).toHaveLength(1);
  });

  test('two invitations of one account at once: one live link, no 500', async () => {
    const user = await makeAccount();
    const both = await Promise.all([
      createInvitation({ userId: user.id, requestedByUserId: inviterA.id }),
      createInvitation({ userId: user.id, requestedByUserId: superAdmin.id }),
    ]);
    expect(both[0].link).not.toBe(both[1].link);
    expect((await linksOf(user.id)).map((l) => l.status).sort()).toEqual(['pending', 'superseded']);
  });

  test('first invitations of different fresh accounts at once: no deadlock, each one live link', async () => {
    const users = await Promise.all([makeAccount(), makeAccount(), makeAccount(), makeAccount()]);
    await Promise.all(
      users.map((u) => createInvitation({ userId: u.id, requestedByUserId: inviterA.id })),
    );
    for (const user of users) {
      expect((await linksOf(user.id)).map((l) => l.status)).toEqual(['pending']);
    }
  });

  test('accepts of different accounts at once: no 500', async () => {
    const users = await Promise.all([makeAccount(), makeAccount(), makeAccount()]);
    const tokens = [];
    for (const user of users) tokens.push((await invite(user)).token);
    const results = await Promise.all(tokens.map((t) => accept(t)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  });
});
