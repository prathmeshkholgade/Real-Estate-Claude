// Two-step verification of admin roles (AUTH-004, AUTH-BR-11..18) against the *_test database:
// the two_step_required login, POST /api/auth/two-step/verify and /resend, and the test-only hook
// that reads the latest code. Each run creates its own schools ("tc-2step-...") and accounts and
// deletes them afterwards. Time is moved by shifting the attempt's stored times back (all CHECKs
// keep holding), never by waiting. AUTH-TC-189..
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import { AUTH_RULES, authMessages, commonMessages, twoStepVerifySchema } from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { models, sequelize } from '../../../models/index.js';
import { hashToken, hashTwoStepCode, verifyAccessToken } from '../../../utils/jwt.js';
import { hashPassword } from '../../../utils/password.js';
import { createApiRouter } from '../../../routes/index.js';
import { validate } from '../../../middlewares/validate.js';
import { requireSchoolPortal, resolvePortal } from '../portal.middleware.js';
import { resendTwoStep, startTwoStep, verifyTwoStep } from '../twoStep.service.js';

// Many real bcrypt checks per test: on a busy machine they need more than Jest's 5 seconds.
jest.setTimeout(30_000);

const { School, User, UserRole, Role, AuthEvent, SignInSession, LoginChallenge } = models;
const app = createApp();
const LOGIN = '/api/auth/login';
const VERIFY = '/api/auth/two-step/verify';
const RESEND = '/api/auth/two-step/resend';
const PASSWORD = 'Correct-horse-42';
const UA = 'jest-two-step-test/1.0';
const e = authMessages.errors;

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
    slug: `tc-2step-${tag}-${stamp}`,
    code: `TS${randomLetters(6)}`,
    name: `Two-step Test School ${tag.toUpperCase()}`,
    shortName,
  });
  schoolIds.push(school.id);
  return school;
};

// Unique mobiles per run: +9161 + 8 digits from the run stamp and a sequence.
const mobileBase = Date.now() % 100000;
let seq = 0;
const makeAdmin = async (school = schoolA, { roles = ['principal'], ...fields } = {}) => {
  seq += 1;
  const user = await User.create({
    schoolId: school.id,
    fullName: `Admin Person ${seq}`,
    email: `tc-2step-${seq}-${stamp}@example.test`,
    staffId: `TCS-${stamp}-${seq}`.toUpperCase().slice(0, 20),
    mobile: `+9161${String(mobileBase).padStart(5, '0')}${String(seq).padStart(3, '0')}`,
    passwordHash,
    ...fields,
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
  await User.destroy({ where: { id: userIds } }); // cascades sessions, tokens, attempts
  await School.destroy({ where: { id: schoolIds } });
  await sequelize.close();
});

const hostOf = (school) => `${school.slug}.${env.APP_BASE_DOMAIN}`;
const post = (path, body, school = schoolA) =>
  request(app).post(path).set('Host', hostOf(school)).set('User-Agent', UA).send(body);
const login = (user, extra = {}) =>
  post(LOGIN, { identifier: user.email, password: PASSWORD, ...extra }, schoolForUser(user));
const schoolForUser = (user) => (user.schoolId === schoolB.id ? schoolB : schoolA);
const verify = (challengeToken, code, school = schoolA) =>
  post(VERIFY, { challengeToken, code }, school);
const resend = (challengeToken, school = schoolA) => post(RESEND, { challengeToken }, school);

// The test-only hook (AUTH-004): the latest code "sent" to this mobile.
const latestCode = async (mobile) => {
  const res = await request(app)
    .get(`/api/test/two-step/latest-code/${encodeURIComponent(mobile)}`)
    .set('Host', hostOf(schoolA));
  expect(res.status).toBe(200);
  return res.body.data.code;
};

// Starts an attempt: -> { token, code, res }
const startAttempt = async (user, extra) => {
  const res = await login(user, extra);
  expect(res.status).toBe(200);
  expect(res.body.data.status).toBe('two_step_required');
  return { res, token: res.body.data.challengeToken, code: await latestCode(user.mobile) };
};

const attemptOf = (token) =>
  LoginChallenge.findOne({ where: { tokenHash: hashToken(token) }, raw: true });
const eventsOf = (userId) =>
  AuthEvent.findAll({ where: { userId }, order: [['id', 'ASC']], raw: true });
const eventTypes = async (userId) => (await eventsOf(userId)).map((ev) => ev.eventType);
const sessionsOf = (userId) => SignInSession.findAll({ where: { userId }, raw: true });
const otherCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

// Moves an attempt into the past by `seconds`: the code times, or every time of the attempt.
const shiftCode = (token, seconds) =>
  sequelize.query(
    `UPDATE login_challenges SET code_sent_at = code_sent_at - INTERVAL ? SECOND,
       code_expires_at = code_expires_at - INTERVAL ? SECOND WHERE token_hash = ?`,
    { replacements: [seconds, seconds, hashToken(token)] },
  );
const shiftAttempt = (token, seconds) =>
  sequelize.query(
    `UPDATE login_challenges SET created_at = created_at - INTERVAL ? SECOND,
       expires_at = expires_at - INTERVAL ? SECOND, code_sent_at = code_sent_at - INTERVAL ? SECOND,
       code_expires_at = code_expires_at - INTERVAL ? SECOND WHERE token_hash = ?`,
    { replacements: [seconds, seconds, seconds, seconds, hashToken(token)] },
  );

const errorBody = (code, message, details) => ({
  success: false,
  error: { code, message, ...(details ? { details } : {}) },
});
const ended = errorBody('TWO_STEP_CHALLENGE_ENDED', e.challengeEnded);
const secondsBetween = (a, b) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 1000;

describe('login of an admin role starts the attempt (AUTH-TC-189, AUTH-BR-12/14/17/18)', () => {
  test('200 two_step_required with the full contract body, no session, no cookie', async () => {
    const user = await makeAdmin();
    const before = Date.now();
    const res = await login(user, { keepLoggedIn: true });

    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(Object.keys(data).sort()).toEqual([
      'challengeToken',
      'codeExpiresAt',
      'fullName',
      'mobileMasked',
      'resendAvailableAt',
      'status',
      'triesLeft',
    ]);
    expect(data.status).toBe('two_step_required');
    expect(data.challengeToken).toMatch(/^[0-9a-f]{64}$/);
    expect(data.fullName).toBe(user.fullName);
    expect(data.mobileMasked).toBe(`+91 ${user.mobile.slice(3, 8)} ••••${user.mobile.slice(-1)}`);
    expect(data.triesLeft).toBe(AUTH_RULES.twoStepMaxWrongCodes);
    const sentAt = new Date(data.codeExpiresAt).getTime() - 5 * 60_000;
    expect(Math.abs(sentAt - before)).toBeLessThan(5_000);
    expect(new Date(data.resendAvailableAt).getTime()).toBe(sentAt + 30_000);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await sessionsOf(user.id)).toHaveLength(0);
  });

  test('the attempt row: token and code stored only as hashes (code HMAC), 5 min code, 15 min attempt, keepLoggedIn', async () => {
    const user = await makeAdmin();
    const { res, token, code } = await startAttempt(user, { keepLoggedIn: true });
    expect(code).toMatch(/^\d{6}$/);

    const row = await attemptOf(token);
    expect(row).toMatchObject({
      userId: user.id,
      status: 'pending',
      wrongCodeCount: 0,
      resendCount: 0,
      endedAt: null,
    });
    expect(Boolean(row.keepLoggedIn)).toBe(true);
    expect(row.tokenHash).toBe(hashToken(token));
    expect(row.codeHash).toBe(hashTwoStepCode(code));
    expect(row.codeHash).not.toContain(code);
    // A plain SHA-256 of the code is NOT what is stored (db.md: HMAC with a server secret).
    expect(row.codeHash).not.toBe(hashToken(code));
    expect(secondsBetween(row.codeExpiresAt, row.codeSentAt)).toBe(300);
    expect(secondsBetween(row.expiresAt, row.createdAt)).toBe(900);
    expect(new Date(row.codeExpiresAt).toISOString()).toBe(res.body.data.codeExpiresAt);
  });

  test('records two_step_code_sent (no code or token in the event) and nothing else', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    const events = await eventsOf(user.id);
    expect(events.map((ev) => ev.eventType)).toEqual(['two_step_code_sent']);
    expect(events[0]).toMatchObject({ schoolId: schoolA.id, userAgent: UA, reason: null });
    expect(JSON.stringify(events)).not.toContain(token);
    expect(JSON.stringify(events)).not.toContain(code);
  });

  test('keepLoggedIn left out is remembered as false', async () => {
    const user = await makeAdmin();
    const { token } = await startAttempt(user);
    expect(Boolean((await attemptOf(token)).keepLoggedIn)).toBe(false);
  });
});

describe('a new login supersedes the pending attempt (AUTH-TC-190, db.md one pending per account)', () => {
  test('the older attempt ends as superseded with an event; its token and code no longer work', async () => {
    const user = await makeAdmin();
    const first = await startAttempt(user);
    const second = await startAttempt(user);
    expect(second.token).not.toBe(first.token);

    const old = await attemptOf(first.token);
    expect(old.status).toBe('superseded');
    expect(old.endedAt).not.toBeNull();
    expect((await attemptOf(second.token)).status).toBe('pending');
    expect(await LoginChallenge.count({ where: { userId: user.id, status: 'pending' } })).toBe(1);

    const events = await eventsOf(user.id);
    expect(events.map((ev) => [ev.eventType, ev.reason])).toEqual([
      ['two_step_code_sent', null],
      ['two_step_attempt_ended', 'superseded'],
      ['two_step_code_sent', null],
    ]);

    const res = await verify(first.token, first.code);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ended);
  });

  test('5 simultaneous logins of one account: all 200, exactly one pending attempt, no 500', async () => {
    const user = await makeAdmin();
    const results = await Promise.all(Array.from({ length: 5 }, () => login(user)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await LoginChallenge.count({ where: { userId: user.id, status: 'pending' } })).toBe(1);
    expect(await LoginChallenge.count({ where: { userId: user.id, status: 'superseded' } })).toBe(
      4,
    );
  });
});

describe('POST /two-step/verify: the right code signs in (AUTH-TC-191, AUTH-BR-14)', () => {
  test('200 signed_in with access token and Me, refresh cookie; passed; events; single use', async () => {
    const user = await makeAdmin(schoolA, { roles: ['principal', 'teacher'] });
    const { token, code } = await startAttempt(user);
    const res = await verify(token, code);

    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(Object.keys(data).sort()).toEqual(['accessToken', 'status', 'user']);
    expect(data.status).toBe('signed_in');
    expect(verifyAccessToken(data.accessToken)).toMatchObject({
      sub: String(user.id),
      schoolId: schoolA.id,
      roles: ['principal', 'teacher'],
      sid: expect.any(Number),
    });
    // sid names the new sign-in session of this account (AUTH-006, AUTH-TC-305).
    const sid = verifyAccessToken(data.accessToken).sid;
    expect(await SignInSession.findByPk(sid, { raw: true })).toMatchObject({ userId: user.id });
    expect(data.user).toMatchObject({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      schoolId: schoolA.id,
      roles: ['principal', 'teacher'],
      school: { id: schoolA.id, slug: schoolA.slug, shortName: 'Alpha' },
    });
    expect(data.user.mobileMasked).toMatch(/••••\d$/);
    const cookie = (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).not.toMatch(/Expires=/); // keepLoggedIn false: browser-session cookie

    const row = await attemptOf(token);
    expect(row.status).toBe('passed');
    expect(row.endedAt).not.toBeNull();
    expect(await sessionsOf(user.id)).toHaveLength(1);
    expect(await eventTypes(user.id)).toEqual([
      'two_step_code_sent',
      'two_step_passed',
      'login_succeeded',
    ]);

    const again = await verify(token, code);
    expect(again.status).toBe(401);
    expect(again.body).toEqual(ended);
    expect(await sessionsOf(user.id)).toHaveLength(1);
  });

  test('keepLoggedIn chosen on the login page: a 30-day session and persistent cookie', async () => {
    const user = await makeAdmin(schoolA, { roles: ['school_admin'] });
    const { token, code } = await startAttempt(user, { keepLoggedIn: true });
    const res = await verify(token, code);
    expect(res.status).toBe(200);
    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('refresh_token='));
    expect(cookie).toMatch(/Expires=/);
    const [session] = await sessionsOf(user.id);
    expect(Boolean(session.keepLoggedIn)).toBe(true);
    expect(secondsBetween(session.expiresAt, new Date())).toBeGreaterThan(29 * 24 * 3600);
  });

  test('the code typed with spaces around it is accepted (trimmed by the shared schema)', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    expect((await verify(token, ` ${code} `)).status).toBe(200);
  });

  test('3 simultaneous verifies of the same code: exactly one sign-in, the others 401, no 500', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    const results = await Promise.all([1, 2, 3].map(() => verify(token, code)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 401, 401]);
    for (const r of results.filter((x) => x.status === 401)) expect(r.body).toEqual(ended);
    expect(await sessionsOf(user.id)).toHaveLength(1);
    expect((await eventTypes(user.id)).filter((t) => t === 'two_step_passed')).toHaveLength(1);
  });
});

describe('POST /two-step/verify: wrong codes (AUTH-TC-192, AUTH-BR-15)', () => {
  test('1st and 2nd wrong: 401 TWO_STEP_CODE_WRONG with tries left; 3rd: ATTEMPTS_EXHAUSTED, attempt ended', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    const wrong = otherCode(code);

    const first = await verify(token, wrong);
    expect(first.status).toBe(401);
    expect(first.body).toEqual(
      errorBody('TWO_STEP_CODE_WRONG', "That code doesn't match. You have 2 tries left.", {
        triesLeft: 2,
      }),
    );
    const second = await verify(token, wrong);
    expect(second.body).toEqual(errorBody('TWO_STEP_CODE_WRONG', e.codeWrongOne, { triesLeft: 1 }));
    const third = await verify(token, wrong);
    expect(third.status).toBe(401);
    expect(third.body).toEqual(errorBody('TWO_STEP_ATTEMPTS_EXHAUSTED', e.attemptsExhausted));

    const row = await attemptOf(token);
    expect(row).toMatchObject({ status: 'failed', wrongCodeCount: 3 });
    expect(row.endedAt).not.toBeNull();

    // The right code after the attempt ended, and a resend: both refused.
    expect((await verify(token, code)).body).toEqual(ended);
    expect((await resend(token)).body).toEqual(ended);
    expect(await sessionsOf(user.id)).toHaveLength(0);

    const events = await eventsOf(user.id);
    expect(events.map((ev) => [ev.eventType, ev.reason])).toEqual([
      ['two_step_code_sent', null],
      ['two_step_code_wrong', null],
      ['two_step_code_wrong', null],
      ['two_step_code_wrong', null],
      ['two_step_attempt_ended', 'too_many_wrong_codes'],
    ]);
  });

  test('a wrong code then the right one signs in', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    expect((await verify(token, otherCode(code))).status).toBe(401);
    expect((await verify(token, code)).status).toBe(200);
  });

  test('wrong codes never touch the password lock count (AUTH-TC-193, AUTH-BR-11)', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    // A count left by earlier wrong passwords stays exactly as it is.
    await User.update({ failedLoginCount: 3 }, { where: { id: user.id } });
    for (let i = 0; i < 3; i += 1) await verify(token, otherCode(code));
    const fresh = await User.findByPk(user.id, { raw: true });
    expect(fresh.failedLoginCount).toBe(3);
    expect(fresh.lockedUntil).toBeNull();
    const types = await eventTypes(user.id);
    expect(types).not.toContain('login_failed');
    expect(types).not.toContain('account_locked');
  });
});

describe('expiry (AUTH-TC-194, AUTH-BR-14/17)', () => {
  test('a code older than 5 minutes: 401 TWO_STEP_CODE_EXPIRED, nothing counted, resend still works', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    await shiftCode(token, 5 * 60);

    for (const typed of [code, otherCode(code)]) {
      const res = await verify(token, typed);
      expect(res.status).toBe(401);
      expect(res.body).toEqual(errorBody('TWO_STEP_CODE_EXPIRED', e.codeExpired));
    }
    expect(await attemptOf(token)).toMatchObject({ status: 'pending', wrongCodeCount: 0 });
    expect(await eventTypes(user.id)).toEqual(['two_step_code_sent']);

    expect((await resend(token)).status).toBe(200);
    expect((await verify(token, await latestCode(user.mobile))).status).toBe(200);
  });

  test('one second before the 5 minutes end the code still works', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    await shiftCode(token, 5 * 60 - 3); // leaves ~3 s: the request takes well under that
    expect((await verify(token, code)).status).toBe(200);
  });

  test('the attempt 15 minutes after the password step: TWO_STEP_CHALLENGE_ENDED, ended as expired', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    await shiftAttempt(token, 15 * 60);

    const res = await verify(token, code);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ended);
    const row = await attemptOf(token);
    expect(row.status).toBe('expired');
    expect(row.endedAt).not.toBeNull();
    expect((await eventsOf(user.id)).map((ev) => [ev.eventType, ev.reason])).toEqual([
      ['two_step_code_sent', null],
      ['two_step_attempt_ended', 'expired'],
    ]);
    expect((await resend(token)).body).toEqual(ended);
  });

  test('resend on an expired attempt: CHALLENGE_ENDED too', async () => {
    const user = await makeAdmin();
    const { token } = await startAttempt(user);
    await shiftAttempt(token, 15 * 60);
    const res = await resend(token);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ended);
    expect((await attemptOf(token)).status).toBe('expired');
  });
});

describe('TWO_STEP_CHALLENGE_ENDED for every unusable attempt (AUTH-TC-195)', () => {
  test('an unknown challenge token', async () => {
    const res = await verify('a'.repeat(64), '123456');
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ended);
    expect((await resend('b'.repeat(64))).body).toEqual(ended);
  });

  test("another school's portal: refused, the attempt is untouched and still works at home", async () => {
    const user = await makeAdmin(schoolA);
    const { token, code } = await startAttempt(user);
    const res = await verify(token, code, schoolB);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ended);
    expect((await resend(token, schoolB)).body).toEqual(ended);
    expect(await attemptOf(token)).toMatchObject({ status: 'pending', wrongCodeCount: 0 });
    expect(await eventTypes(user.id)).toEqual(['two_step_code_sent']);
    expect((await verify(token, code)).status).toBe(200);
  });

  test('an account disabled after the password step', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    await User.update({ status: 'disabled' }, { where: { id: user.id } });
    expect((await verify(token, code)).body).toEqual(ended);
    expect((await resend(token)).body).toEqual(ended);
    expect(await sessionsOf(user.id)).toHaveLength(0);
  });
});

describe('POST /two-step/resend (AUTH-TC-196, AUTH-BR-16)', () => {
  test('before 30 s: 429 TWO_STEP_RESEND_TOO_EARLY with retryAfterSeconds and the filled message', async () => {
    const user = await makeAdmin();
    const { token } = await startAttempt(user);
    await shiftCode(token, 10);
    const res = await resend(token);
    expect(res.status).toBe(429);
    const { retryAfterSeconds } = res.body.error.details;
    expect(retryAfterSeconds).toBeGreaterThanOrEqual(18);
    expect(retryAfterSeconds).toBeLessThanOrEqual(20);
    expect(res.body).toEqual(
      errorBody(
        'TWO_STEP_RESEND_TOO_EARLY',
        `You can resend the code in ${retryAfterSeconds} seconds.`,
        { retryAfterSeconds },
      ),
    );
    expect((await attemptOf(token)).resendCount).toBe(0);
  });

  test('after 30 s: 200 with the new times; the older code fails, the new one works', async () => {
    const user = await makeAdmin();
    const { token, code: oldCode } = await startAttempt(user);
    await shiftCode(token, 30);
    const before = Date.now();
    const res = await resend(token);

    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(Object.keys(data).sort()).toEqual([
      'codeExpiresAt',
      'codeSentAt',
      'mobileMasked',
      'resendAvailableAt',
      'resendsLeft',
    ]);
    expect(Math.abs(new Date(data.codeSentAt).getTime() - before)).toBeLessThan(5_000);
    expect(secondsBetween(data.codeExpiresAt, data.codeSentAt)).toBe(300);
    expect(secondsBetween(data.resendAvailableAt, data.codeSentAt)).toBe(30);
    expect(data.resendsLeft).toBe(4);
    expect(data.mobileMasked).toMatch(/^\+91 \d{5} ••••\d$/);

    const newCode = await latestCode(user.mobile);
    const row = await attemptOf(token);
    expect(row.codeHash).toBe(hashTwoStepCode(newCode));
    expect(row.resendCount).toBe(1);
    expect(new Date(row.codeSentAt).toISOString()).toBe(data.codeSentAt);

    if (newCode !== oldCode) {
      const old = await verify(token, oldCode);
      expect(old.status).toBe(401);
      expect(old.body.error.code).toBe('TWO_STEP_CODE_WRONG');
    }
    expect((await verify(token, newCode)).status).toBe(200);
    expect(await eventTypes(user.id)).toEqual(
      expect.arrayContaining(['two_step_code_sent', 'two_step_code_resent', 'two_step_passed']),
    );
  });

  test('the wrong-code count is per attempt: it stays after a resend', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    await verify(token, otherCode(code));
    await verify(token, otherCode(code));
    await shiftCode(token, 30);
    expect((await resend(token)).status).toBe(200);
    const newCode = await latestCode(user.mobile);
    const res = await verify(token, otherCode(newCode));
    expect(res.body.error.code).toBe('TWO_STEP_ATTEMPTS_EXHAUSTED');
  });

  test('5 resends are allowed; the 6th: 429 TWO_STEP_RESEND_LIMIT and the attempt ends (review fix 2)', async () => {
    const user = await makeAdmin();
    const { token } = await startAttempt(user);
    for (let n = 1; n <= 5; n += 1) {
      await shiftCode(token, 30);
      const res = await resend(token);
      expect(res.status).toBe(200);
      expect(res.body.data.resendsLeft).toBe(5 - n);
    }
    await shiftCode(token, 30);
    const sixth = await resend(token);
    expect(sixth.status).toBe(429);
    expect(sixth.body).toEqual(errorBody('TWO_STEP_RESEND_LIMIT', e.resendLimit));
    const row = await attemptOf(token);
    expect(row).toMatchObject({ resendCount: 5, status: 'failed' });
    expect(row.endedAt).not.toBeNull();
    const events = await eventsOf(user.id);
    expect(events.filter((ev) => ev.eventType === 'two_step_code_resent')).toHaveLength(5);
    expect(events.at(-1)).toMatchObject({
      eventType: 'two_step_attempt_ended',
      reason: 'resend_limit',
    });
    // The attempt is over: the latest code and another resend are refused.
    expect((await verify(token, await latestCode(user.mobile))).body).toEqual(ended);
    expect((await resend(token)).body).toEqual(ended);
  });
});

describe('review fixes: deadlock, atomic sign-in, roles, SMS failure, lock (AUTH-TC-226..231)', () => {
  test('5 different new admins logging in at once: all 200, one pending attempt each, no deadlock (fix 1)', async () => {
    // Fresh accounts have the newest ids: their first attempts share the supremum gap of
    // idx_login_challenges_user_id_status, which deadlocked with a locking UPDATE by that index.
    for (let run = 0; run < 3; run += 1) {
      const users = [];
      for (let i = 0; i < 5; i += 1) users.push(await makeAdmin());
      const results = await Promise.all(users.map((u) => login(u)));
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      for (const u of users) {
        expect(await LoginChallenge.count({ where: { userId: u.id, status: 'pending' } })).toBe(1);
      }
    }
  }, 30_000); // 15 real bcrypt checks: about 5 s on a slow machine (the default timeout)

  test('a failure while preparing the sign-in: 500, attempt still pending, the same code then works (fix 3)', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    const failing = createApp({
      extraRoutes: Router().post(
        '/__test/verify-failing',
        resolvePortal,
        requireSchoolPortal,
        validate({ body: twoStepVerifySchema }),
        async (req, res) => {
          const result = await verifyTwoStep({
            portal: req.portal,
            body: req.validated.body,
            loadPermissions: async () => {
              throw new Error('permissions unavailable');
            },
          });
          res.json(result.body);
        },
      ),
    });
    const res = await request(failing)
      .post('/api/__test/verify-failing')
      .set('Host', hostOf(schoolA))
      .send({ challengeToken: token, code });
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(await attemptOf(token)).toMatchObject({ status: 'pending', wrongCodeCount: 0 });
    expect(await sessionsOf(user.id)).toHaveLength(0);
    expect(await eventTypes(user.id)).toEqual(['two_step_code_sent']);

    const retry = await verify(token, code);
    expect(retry.status).toBe(200);
    expect(await eventTypes(user.id)).toEqual([
      'two_step_code_sent',
      'two_step_passed',
      'login_succeeded',
    ]);
  });

  test.each([
    ['the admin role removed (still a teacher)', ['principal', 'teacher']],
    ['every staff role removed', ['principal']],
  ])('%s after the password step: CHALLENGE_ENDED, nothing written (fix 4)', async (_l, roles) => {
    const user = await makeAdmin(schoolA, { roles });
    const { token, code } = await startAttempt(user);
    const role = await Role.findOne({ where: { code: 'principal' }, raw: true });
    await UserRole.destroy({ where: { userId: user.id, roleId: role.id } });
    const res = await verify(token, code);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(ended);
    expect(await attemptOf(token)).toMatchObject({ status: 'pending' });
    expect(await sessionsOf(user.id)).toHaveLength(0);
    expect((await resend(token)).body).toEqual(ended);
  });

  test('a failing SMS sender on start: nothing stored, no code_sent, the earlier attempt still pending (fix 5)', async () => {
    const user = await makeAdmin();
    const earlier = await startAttempt(user);
    const failingSms = { send: async () => Promise.reject(new Error('SMS provider down')) };
    await expect(
      startTwoStep({
        user: { ...user.get({ plain: true }), roles: ['principal'] },
        school: schoolA.get({ plain: true }),
        sms: failingSms,
      }),
    ).rejects.toThrow('SMS provider down');
    expect(await LoginChallenge.count({ where: { userId: user.id } })).toBe(1);
    expect((await attemptOf(earlier.token)).status).toBe('pending');
    expect(await eventTypes(user.id)).toEqual(['two_step_code_sent']);
    expect((await verify(earlier.token, earlier.code)).status).toBe(200);
  });

  test('a failing SMS sender on resend: old code, counters and wait kept; no code_resent (fix 5)', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    await shiftCode(token, 30);
    const before = await attemptOf(token);
    const portal = { kind: 'school', school: schoolA.get({ plain: true }) };
    await expect(
      resendTwoStep({
        portal,
        body: { challengeToken: token },
        sms: { send: async () => Promise.reject(new Error('SMS provider down')) },
      }),
    ).rejects.toThrow('SMS provider down');
    expect(await attemptOf(token)).toEqual(before);
    expect(await eventTypes(user.id)).toEqual(['two_step_code_sent']);
    // A resend is allowed again at once; afterwards only the new code works.
    expect((await resend(token)).status).toBe(200);
    const newCode = await latestCode(user.mobile);
    if (newCode !== code) expect((await verify(token, code)).status).toBe(401);
    expect((await verify(token, newCode)).status).toBe(200);
  });

  test('an account locked after the password step still signs in with the right code; the lock stays (developer decision 2026-12-02)', async () => {
    const user = await makeAdmin();
    const { token, code } = await startAttempt(user);
    const lockedUntil = new Date(Math.floor(Date.now() / 1000) * 1000 + 10 * 60_000);
    await User.update({ lockedUntil }, { where: { id: user.id } });
    const res = await verify(token, code);
    expect(res.status).toBe(200);
    const fresh = await User.findByPk(user.id, { raw: true });
    expect(new Date(fresh.lockedUntil).getTime()).toBe(lockedUntil.getTime());
  });
});

describe('review fix: verify never needs a second pool connection (AUTH-TC-399)', () => {
  test('more admins than pool connections verify at once, with an older cookie: all 200, quickly', async () => {
    const { pool } = sequelize.connectionManager;
    const count = pool.maxSize + 3;
    expect(count).toBeGreaterThanOrEqual(6);
    const attempts = [];
    for (let i = 0; i < count; i += 1) {
      const user = await makeAdmin();
      // An earlier sign-in, so the verify also looks up the browser's older session.
      const first = await startAttempt(user);
      const signedIn = await verify(first.token, first.code);
      const cookie = signedIn.headers['set-cookie'][0].split(';')[0];
      attempts.push({ ...(await startAttempt(user)), user, cookie });
    }
    // With a second connection per verify, every connection waits for another one until the
    // acquire timeout (60 s by default): shortened here so a failure is quick.
    const acquire = pool.acquireTimeoutMillis;
    pool.acquireTimeoutMillis = 3_000;
    const started = Date.now();
    let results;
    try {
      results = await Promise.all(
        attempts.map(({ token, code, cookie }) => verify(token, code).set('Cookie', cookie)),
      );
    } finally {
      pool.acquireTimeoutMillis = acquire;
    }
    expect(results.map((r) => r.status)).toEqual(attempts.map(() => 200));
    expect(Date.now() - started).toBeLessThan(3_000);
    for (const { user } of attempts) {
      const sessions = await sessionsOf(user.id);
      expect(sessions.map((s) => s.revokeReason).sort()).toEqual(['logout', null]);
    }
  }, 60_000);
});

describe('validation: 422 with the shared messages (AUTH-TC-197)', () => {
  const token = 'c'.repeat(64);
  const fieldsOf = async (path, body) => {
    const res = await post(path, body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toBe(commonMessages.invalidInput);
    return res.body.error.fields;
  };

  test.each([
    ['missing', undefined, authMessages.code.required],
    ['empty', '', authMessages.code.required],
    ['non-digit', '12a456', authMessages.code.invalid],
    ['too short', '12345', authMessages.code.invalid],
    ['too long', '1234567', authMessages.code.invalid],
    ['a number', 123456, authMessages.code.invalid],
  ])('verify: code %s', async (_label, code, message) => {
    expect(await fieldsOf(VERIFY, { challengeToken: token, code })).toEqual({ code: [message] });
  });

  test('verify and resend: a missing or malformed challenge token', async () => {
    expect(await fieldsOf(VERIFY, { code: '123456' })).toEqual({
      challengeToken: [authMessages.challengeToken.invalid],
    });
    expect(await fieldsOf(RESEND, { challengeToken: 'XYZ' })).toEqual({
      challengeToken: [authMessages.challengeToken.invalid],
    });
  });

  test('unknown keys are refused (the school never comes from the body)', async () => {
    const fields = await fieldsOf(RESEND, { challengeToken: token, schoolId: 1 });
    expect(fields).toEqual({ schoolId: [commonMessages.unknownField] });
  });
});

describe('routes: authLimiter and school portal (AUTH-TC-198)', () => {
  test.each([VERIFY, RESEND])('%s carries the per-IP authLimiter', async (path) => {
    const res = await post(path, {});
    expect(res.headers['ratelimit-policy']).toContain(`q=${env.AUTH_RATE_LIMIT_MAX}`);
  });

  test.each([VERIFY, RESEND])('%s on a host that is not a school portal: 404', async (path) => {
    const res = await request(app)
      .post(path)
      .set('Host', `no-such-school-${stamp}.${env.APP_BASE_DOMAIN}`)
      .send({ challengeToken: 'd'.repeat(64), code: '123456' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SCHOOL_NOT_FOUND');
  });
});

describe('the test-only hook (AUTH-TC-199)', () => {
  test('returns the latest code sent to a mobile; 404 for a mobile that got none', async () => {
    const user = await makeAdmin();
    const { token } = await startAttempt(user);
    const code = await latestCode(user.mobile);
    expect((await attemptOf(token)).codeHash).toBe(hashTwoStepCode(code));
    const none = await request(app)
      .get(`/api/test/two-step/latest-code/${encodeURIComponent('+916199999999')}`)
      .set('Host', hostOf(schoolA));
    expect(none.status).toBe(404);
  });

  test('does not exist when test hooks are off (as outside NODE_ENV=test)', async () => {
    const user = await makeAdmin();
    await startAttempt(user);
    const noHooks = createApp({ apiRouter: createApiRouter({ testHooks: false }) });
    const res = await request(noHooks)
      .get(`/api/test/two-step/latest-code/${encodeURIComponent(user.mobile)}`)
      .set('Host', hostOf(schoolA));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
