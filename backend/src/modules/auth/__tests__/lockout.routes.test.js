// POST /api/auth/login lockout (AUTH-003, AUTH-BR-08..10) against the *_test database, with the
// settings pinned to the ticket's values (5 wrong passwords, 5 minutes): process.env wins over
// backend/.env (config/loadEnv.cjs), and the app is imported after setting it. Each run creates its
// own schools ("tc-lock-...") and accounts and deletes them afterwards. The clock is the real one;
// "after the lock" is reached by moving locked_until into the past in the fixture.
// AUTH-TC-158..
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';

// Many real bcrypt checks per test: on a busy machine they need more than Jest's 5 seconds.
jest.setTimeout(30_000);

process.env.AUTH_LOCK_THRESHOLD = '5';
process.env.AUTH_LOCK_MINUTES = '5';

const { authMessages, formatMessage } = await import('@real-estate/shared');
const { createApp } = await import('../../../app.js');
const { env } = await import('../../../config/env.js');
const { models, sequelize } = await import('../../../models/index.js');
const { hashPassword } = await import('../../../utils/password.js');

const { School, User, AuthEvent, SignInSession } = models;
const app = createApp();
const PASSWORD = 'Correct-horse-42';
const WRONG = 'Wrong-horse-42';
const MINUTE_MS = 60_000;

const stamp = Date.now().toString(36);
const schoolIds = [];
let passwordHash;
let schoolIn; // Asia/Kolkata (the default zone)
let schoolNy; // America/New_York

const randomLetters = (n) =>
  Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
    '',
  );
const makeSchool = async (tag, fields = {}) => {
  const school = await School.create({
    slug: `tc-lock-${tag}-${stamp}`,
    code: `TK${randomLetters(6)}`,
    name: `Lock Test School ${tag.toUpperCase()}`,
    shortName: `Lock${tag.toUpperCase()}`,
    ...fields,
  });
  schoolIds.push(school.id);
  return school;
};

let seq = 0;
const makeAccount = async (school, { roles = ['teacher'], ...fields } = {}) => {
  seq += 1;
  const user = await User.create({
    schoolId: school.id,
    fullName: `Lock Person ${seq}`,
    email: `tc-lock-${seq}-${stamp}@example.test`,
    staffId: `TCK-${stamp}-${seq}`.toUpperCase().slice(0, 20),
    mobile: `+91900000${String(200 + seq).padStart(4, '0')}`,
    passwordHash,
    ...fields,
  });
  for (const role of roles) await User.assignRole(user.id, role);
  return user;
};

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  schoolIn = await makeSchool('in');
  schoolNy = await makeSchool('ny', { timeZone: 'America/New_York' });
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

const login = (school, identifier, password) =>
  request(app)
    .post('/api/auth/login')
    .set('Host', `${school.slug}.${env.APP_BASE_DOMAIN}`)
    .set('User-Agent', 'jest-lockout-test/1.0')
    .send({ identifier, password });
const wrongTimes = async (school, user, n) => {
  const statuses = [];
  for (let i = 0; i < n; i += 1) statuses.push((await login(school, user.email, WRONG)).status);
  return statuses;
};
const stateOf = (user) =>
  User.findByPk(user.id, { attributes: ['failedLoginCount', 'lockedUntil'], raw: true });
const eventTypesOf = async (user) =>
  (await AuthEvent.findAll({ where: { userId: user.id }, order: [['id', 'ASC']], raw: true })).map(
    (e) => e.eventType,
  );
const sessionsOf = (user) => SignInSession.count({ where: { userId: user.id } });
const expireLock = (user) =>
  User.update({ lockedUntil: new Date(Date.now() - 1000) }, { where: { id: user.id } });

describe('the 5th wrong password in a row locks the account (AUTH-TC-158)', () => {
  test('wrong 1-4: 401 with threshold/lockMinutes; the 5th: 423 ACCOUNT_LOCKED with details', async () => {
    const user = await makeAccount(schoolIn);
    const first = await login(schoolIn, user.email, WRONG);
    expect(first.status).toBe(401);
    expect(first.body.error).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: authMessages.errors.invalidCredentials,
      details: { threshold: 5, lockMinutes: 5 },
    });
    expect(await wrongTimes(schoolIn, user, 3)).toEqual([401, 401, 401]);
    expect((await stateOf(user)).failedLoginCount).toBe(4);

    const before = Date.now();
    const res = await login(schoolIn, user.email, WRONG);
    expect(res.status).toBe(423);
    expect(res.body.success).toBe(false);
    const { error } = res.body;
    expect(Object.keys(error).sort()).toEqual(['code', 'details', 'message']);
    expect(error.code).toBe('ACCOUNT_LOCKED');
    expect(Object.keys(error.details).sort()).toEqual([
      'lockMinutes',
      'threshold',
      'unlockAt',
      'unlockTime',
    ]);
    expect(error.details).toMatchObject({ lockMinutes: 5, threshold: 5 });
    expect(error.details.unlockTime).toMatch(/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/);
    expect(error.message).toBe(
      formatMessage(authMessages.alerts.lockedText, {
        count: 5,
        time: error.details.unlockTime,
      }),
    );
    const unlockAt = new Date(error.details.unlockAt).getTime();
    expect(Math.abs(unlockAt - (before + 5 * MINUTE_MS))).toBeLessThan(5000);

    const state = await stateOf(user);
    expect(state.lockedUntil.toISOString()).toBe(error.details.unlockAt);
    expect(state.failedLoginCount).toBe(0);
    expect(await eventTypesOf(user)).toEqual([...Array(5).fill('login_failed'), 'account_locked']);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('during the lock (AUTH-TC-159, AUTH-BR-10)', () => {
  test('the right password also gets 423; the unlock time does not move; no session', async () => {
    const user = await makeAccount(schoolIn);
    await wrongTimes(schoolIn, user, 5);
    const locked = await stateOf(user);

    const right = await login(schoolIn, user.email, PASSWORD);
    expect(right.status).toBe(423);
    expect(right.body.error.details.unlockAt).toBe(locked.lockedUntil.toISOString());
    const wrong = await login(schoolIn, user.staffId, WRONG);
    expect(wrong.status).toBe(423);

    expect(await stateOf(user)).toEqual(locked);
    expect(await sessionsOf(user)).toBe(0);
    expect((await eventTypesOf(user)).slice(-2)).toEqual([
      'login_refused_locked',
      'login_refused_locked',
    ]);
  });
});

describe('after the lock (AUTH-TC-160, AUTH-BR-09)', () => {
  test('non-admin staff: the right password signs in and the count and lock are cleared', async () => {
    const user = await makeAccount(schoolIn, { roles: ['accountant'] });
    await wrongTimes(schoolIn, user, 5);
    await expireLock(user);

    const res = await login(schoolIn, user.email, PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('signed_in');
    expect(await stateOf(user)).toEqual({ failedLoginCount: 0, lockedUntil: null });
  });

  test('after the lock, 4 wrong passwords do not lock again (a new count)', async () => {
    const user = await makeAccount(schoolIn);
    await wrongTimes(schoolIn, user, 5);
    await expireLock(user);
    expect(await wrongTimes(schoolIn, user, 4)).toEqual([401, 401, 401, 401]);
    expect(await stateOf(user)).toEqual({ failedLoginCount: 4, lockedUntil: null });
  });
});

describe('a correct login resets the count (AUTH-TC-161, AUTH-BR-09)', () => {
  test('4 wrong, right, 4 wrong: never locked', async () => {
    const user = await makeAccount(schoolIn);
    expect(await wrongTimes(schoolIn, user, 4)).toEqual([401, 401, 401, 401]);
    expect((await login(schoolIn, user.email, PASSWORD)).status).toBe(200);
    expect((await stateOf(user)).failedLoginCount).toBe(0);
    expect(await wrongTimes(schoolIn, user, 4)).toEqual([401, 401, 401, 401]);
    expect(await stateOf(user)).toEqual({ failedLoginCount: 4, lockedUntil: null });
    expect(await eventTypesOf(user)).not.toContain('account_locked');
  });
});

describe('admin-role account at the password step (AUTH-TC-162)', () => {
  test.each([['principal'], ['school_admin']])(
    '%s: locks after 5 wrong passwords, 423 with the right one, then two_step_required after the lock',
    async (role) => {
      const user = await makeAccount(schoolIn, { roles: [role] });
      expect(await wrongTimes(schoolIn, user, 5)).toEqual([401, 401, 401, 401, 423]);
      expect((await login(schoolIn, user.email, PASSWORD)).status).toBe(423);
      await expireLock(user);
      const res = await login(schoolIn, user.email, PASSWORD);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('two_step_required');
      expect(await stateOf(user)).toEqual({ failedLoginCount: 0, lockedUntil: null });
    },
  );

  test('a disabled account is locked like any other (the refusal comes only after the right password)', async () => {
    const user = await makeAccount(schoolIn, { status: 'disabled' });
    expect(await wrongTimes(schoolIn, user, 5)).toEqual([401, 401, 401, 401, 423]);
    expect((await login(schoolIn, user.email, PASSWORD)).status).toBe(423);
  });
});

describe('parallel wrong passwords are counted one by one (AUTH-TC-163)', () => {
  test('5 at once: four 401 and one 423, locked, 5 login_failed + 1 account_locked, no 500', async () => {
    const user = await makeAccount(schoolIn);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => login(schoolIn, user.email, WRONG)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([401, 401, 401, 401, 423]);
    const state = await stateOf(user);
    expect(state.failedLoginCount).toBe(0);
    expect(state.lockedUntil.getTime()).toBeGreaterThan(Date.now());
    const types = await eventTypesOf(user);
    expect(types.filter((t) => t === 'login_failed')).toHaveLength(5);
    expect(types.filter((t) => t === 'account_locked')).toHaveLength(1);
  });

  test('8 at once: exactly one lock; the others after it are refused as locked', async () => {
    const user = await makeAccount(schoolIn);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => login(schoolIn, user.email, WRONG)),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([401, 401, 401, 401, 423, 423, 423, 423]);
    const unlockAts = new Set(
      results.filter((r) => r.status === 423).map((r) => r.body.error.details.unlockAt),
    );
    expect(unlockAts.size).toBe(1);
    const types = await eventTypesOf(user);
    expect(types.filter((t) => t === 'login_failed')).toHaveLength(5);
    expect(types.filter((t) => t === 'account_locked')).toHaveLength(1);
    expect(types.filter((t) => t === 'login_refused_locked')).toHaveLength(3);
  });
});

describe('the unlock time is in the school time zone (AUTH-TC-164)', () => {
  test.each([
    ['Asia/Kolkata', () => schoolIn, '10:45 AM'],
    ['America/New_York', () => schoolNy, '12:15 AM'],
  ])('%s school: unlockTime and message', async (_zone, schoolOf, unlockTime) => {
    const school = schoolOf();
    const user = await makeAccount(school);
    const lockedUntil = new Date('2099-12-01T05:15:00.000Z');
    await User.update({ lockedUntil }, { where: { id: user.id } });
    const res = await login(school, user.email, PASSWORD);
    expect(res.status).toBe(423);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ACCOUNT_LOCKED',
        message: `There were 5 wrong passwords in a row. Try again at ${unlockTime}, or reset your password to unlock now.`,
        details: {
          unlockAt: '2099-12-01T05:15:00.000Z',
          unlockTime,
          lockMinutes: 5,
          threshold: 5,
        },
      },
    });
  });
});

describe('unknown identifiers (AUTH-TC-165)', () => {
  test('6 wrong attempts with an unknown email: always 401, never 423', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await login(schoolIn, `nobody-lock-${stamp}@example.test`, WRONG)).status);
    }
    expect(statuses).toEqual(Array(6).fill(401));
  });
});

describe('review fixes: the same database work for unknown and known accounts (AUTH-TC-179)', () => {
  // Every SQL statement the login sends (START TRANSACTION and COMMIT included), by kind.
  const statementsOf = async (send) => {
    const seen = [];
    const hook = (_options, query) => seen.push(String(query.sql));
    sequelize.addHook('afterQuery', 'count-statements', hook);
    try {
      await send();
    } finally {
      sequelize.removeHook('afterQuery', 'count-statements');
    }
    return seen.map((sql) => /^[A-Za-z]+/.exec(sql.trim())?.[0].toUpperCase() ?? '');
  };

  test('unknown identifier and a wrong password of a known account send the same statements', async () => {
    const user = await makeAccount(schoolIn);
    const unknown = await statementsOf(() =>
      login(schoolIn, `nobody-shape-${stamp}@example.test`, WRONG),
    );
    const known = await statementsOf(() => login(schoolIn, user.email, WRONG));
    expect(known.length).toBeGreaterThan(3);
    expect(unknown).toEqual(known.map((kind) => (kind === 'UPDATE' ? 'SELECT' : kind)));
    expect(unknown.length).toBe(known.length);
    expect(unknown).toContain('START');
    expect(unknown).toContain('COMMIT');
  });
});

describe('review fixes: a right password in parallel with the 5th wrong one (AUTH-TC-180)', () => {
  test.each([[1], [2], [3]])(
    'run %i: no 500, and the final state matches who came first',
    async () => {
      const user = await makeAccount(schoolIn);
      await wrongTimes(schoolIn, user, 4);
      const [wrong, right] = await Promise.all([
        login(schoolIn, user.email, WRONG),
        login(schoolIn, user.email, PASSWORD),
      ]);
      const state = await stateOf(user);
      if (right.status === 200) {
        // The right password committed first: the count was reset, the wrong one counts 1.
        expect(wrong.status).toBe(401);
        expect(state).toEqual({ failedLoginCount: 1, lockedUntil: null });
      } else {
        // The 5th wrong password locked first: the right one is refused with the same unlock time.
        expect(wrong.status).toBe(423);
        expect(right.status).toBe(423);
        expect(right.body.error.details.unlockAt).toBe(wrong.body.error.details.unlockAt);
        expect(state.lockedUntil.toISOString()).toBe(wrong.body.error.details.unlockAt);
        expect(state.failedLoginCount).toBe(0);
        expect(await sessionsOf(user)).toBe(0);
      }
    },
  );

  test('a right password sent after the lock is set gets 423 with the same unlock time', async () => {
    const user = await makeAccount(schoolIn);
    await wrongTimes(schoolIn, user, 4);
    const fifth = await login(schoolIn, user.email, WRONG);
    expect(fifth.status).toBe(423);
    const right = await login(schoolIn, user.email, PASSWORD);
    expect(right.status).toBe(423);
    expect(right.body.error.details.unlockAt).toBe(fifth.body.error.details.unlockAt);
    expect(await sessionsOf(user)).toBe(0);
  });
});
