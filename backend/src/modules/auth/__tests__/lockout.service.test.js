// Unit tests of the account lockout inside verifyCredentials (AUTH-003, AUTH-BR-08..10), with the
// repository and bcrypt mocked and a controlled clock (`now`) and settings (`lockSettings`): no
// database. The fake updateLockState keeps one account row in memory and applies the service's
// decision to it, like the real repository does inside its transaction. AUTH-TC-153..
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { authMessages } from '@real-estate/shared';

const row = { failedLoginCount: 0, lockedUntil: null };
let rowGone = false; // the account was deleted between the lookup and the transaction
const repository = {
  findAccountForLogin: jest.fn(),
  findRoleCodes: jest.fn(),
  recordAuthEvent: jest.fn(),
  updateLockState: jest.fn(),
};
const password = { hashPassword: jest.fn(), verifyPassword: jest.fn() };

jest.unstable_mockModule('../auth.repository.js', () => repository);
jest.unstable_mockModule('../../../utils/password.js', () => password);
password.hashPassword.mockResolvedValue('$2b$12$dummy');

const { verifyCredentials } = await import('../credentials.service.js');

const school = { id: 7, slug: 'alpha', shortName: 'Alpha', timeZone: 'Asia/Kolkata' };
const portal = { kind: 'school', school };
const context = { ip: '203.0.113.9', userAgent: 'unit-test' };
const settings = { threshold: 5, lockMinutes: 5 };
const T0 = new Date('2026-12-01T05:10:00.000Z'); // 10:40 AM in Asia/Kolkata
const at = (minutes, seconds = 0) => new Date(T0.getTime() + minutes * 60_000 + seconds * 1000);

const accountRow = () => ({
  id: 41,
  schoolId: 7,
  fullName: 'Meera Nair',
  email: 'meera@example.test',
  passwordHash: '$2b$12$real.hash',
  status: 'active',
  ...row,
});

const attempt = ({ right = false, now, lockSettings = settings, onPortal = portal } = {}) => {
  password.verifyPassword.mockResolvedValue(right);
  return verifyCredentials({
    portal: onPortal,
    identifier: 'meera@example.test',
    password: right ? 'right-pw-1' : 'wrong-pw-1',
    context,
    now,
    lockSettings,
  });
};
const eventTypes = () => repository.recordAuthEvent.mock.calls.map(([e]) => e.eventType);

beforeEach(() => {
  Object.assign(row, { failedLoginCount: 0, lockedUntil: null });
  for (const fn of [...Object.values(repository), password.verifyPassword]) fn.mockReset();
  // The lookup reads the row as it is now (no lock); updateLockState reads it again "locked".
  repository.findAccountForLogin.mockImplementation(async () => accountRow());
  repository.findRoleCodes.mockResolvedValue(['teacher']);
  rowGone = false;
  // Like the real one: no account (unknown identifier: userId null, or a deleted row) -> decide(null).
  repository.updateLockState.mockImplementation(async (userId, decide) => {
    const current = userId == null || rowGone ? null : { id: userId, ...row };
    const { changes, events = [], outcome } = decide(current);
    if (current && changes) Object.assign(row, changes);
    for (const event of events) await repository.recordAuthEvent(event);
    return outcome;
  });
});

describe('counting wrong passwords (AUTH-TC-153, AUTH-BR-08)', () => {
  test('wrong passwords 1-4: 401 INVALID_CREDENTIALS, the count goes up, login_failed each time', async () => {
    for (let n = 1; n <= 4; n += 1) {
      await expect(attempt({ now: at(n) })).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
        details: { threshold: 5, lockMinutes: 5 },
      });
      expect(row.failedLoginCount).toBe(n);
    }
    expect(row.lockedUntil).toBeNull();
    expect(eventTypes()).toEqual(Array(4).fill('login_failed'));
    expect(repository.updateLockState).toHaveBeenCalledWith(41, expect.any(Function));
  });

  test('the 5th wrong password locks for 5 minutes: 423 with the filled message and details', async () => {
    row.failedLoginCount = 4;
    const error = await attempt({ now: T0 }).catch((e) => e);
    expect(error).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      status: 423,
      message:
        'There were 5 wrong passwords in a row. Try again at 10:45 AM, or reset your password to unlock now.',
      details: {
        unlockAt: '2026-12-01T05:15:00.000Z',
        unlockTime: '10:45 AM',
        lockMinutes: 5,
        threshold: 5,
      },
    });
    expect(row.lockedUntil).toEqual(new Date('2026-12-01T05:15:00.000Z'));
    expect(row.failedLoginCount).toBe(0); // db.md: reset to 0 when the lock is set
    expect(eventTypes()).toEqual(['login_failed', 'account_locked']);
    expect(repository.recordAuthEvent).toHaveBeenLastCalledWith({
      eventType: 'account_locked',
      userId: 41,
      schoolId: 7,
      ip: '203.0.113.9',
      userAgent: 'unit-test',
    });
  });

  test('the message uses the shared lockedText template', async () => {
    row.failedLoginCount = 4;
    const error = await attempt({ now: T0 }).catch((e) => e);
    expect(
      authMessages.alerts.lockedText.replace('{count}', '5').replace('{time}', '10:45 AM'),
    ).toBe(error.message);
  });

  test('an unknown identifier changes no account and locks nothing, however often', async () => {
    repository.findAccountForLogin.mockResolvedValue(null);
    for (let n = 1; n <= 7; n += 1) {
      await expect(attempt({ now: at(n) })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: null });
    expect(repository.updateLockState).toHaveBeenCalledTimes(7);
    expect(repository.updateLockState).toHaveBeenCalledWith(null, expect.any(Function));
    expect(eventTypes()).toEqual(Array(7).fill('login_failed'));
    expect(repository.recordAuthEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'login_failed', userId: null, schoolId: 7 }),
    );
  });

  test('an account without a password yet counts like a wrong password (assumed)', async () => {
    repository.findAccountForLogin.mockImplementation(async () => ({
      ...accountRow(),
      passwordHash: null,
    }));
    await expect(attempt({ right: true, now: T0 })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(row.failedLoginCount).toBe(1);
  });
});

describe('during the lock (AUTH-TC-154, AUTH-BR-10)', () => {
  beforeEach(() => {
    row.lockedUntil = new Date('2026-12-01T05:15:00.000Z');
  });

  test.each([
    ['the right password', true],
    ['a wrong password', false],
  ])('%s: 423 before bcrypt, the lock and the count do not move', async (_name, right) => {
    const error = await attempt({ right, now: at(2) }).catch((e) => e);
    expect(error).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      details: { unlockAt: '2026-12-01T05:15:00.000Z', unlockTime: '10:45 AM' },
    });
    expect(password.verifyPassword).not.toHaveBeenCalled();
    expect(repository.updateLockState).not.toHaveBeenCalled();
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: new Date('2026-12-01T05:15:00.000Z') });
    expect(eventTypes()).toEqual(['login_refused_locked']);
    expect(repository.recordAuthEvent).toHaveBeenCalledWith({
      eventType: 'login_refused_locked',
      userId: 41,
      schoolId: 7,
      ip: '203.0.113.9',
      userAgent: 'unit-test',
    });
  });

  test('one second before the unlock time it is still locked', async () => {
    await expect(attempt({ right: true, now: at(4, 59) })).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
    });
  });

  test('locked by a parallel request after the lookup: still 423, nothing counted (race)', async () => {
    // The lookup saw 4 wrong passwords (so the right password also goes through the transaction,
    // which re-checks the lock); the 5th, sent in parallel, commits the lock right after it.
    row.lockedUntil = null;
    row.failedLoginCount = 4;
    repository.findAccountForLogin.mockImplementation(async () => {
      const seen = accountRow();
      Object.assign(row, {
        failedLoginCount: 0,
        lockedUntil: new Date('2026-12-01T05:15:00.000Z'), // the other request commits now
      });
      return seen;
    });
    for (const right of [false, true]) {
      await expect(attempt({ right, now: at(1) })).rejects.toMatchObject({
        code: 'ACCOUNT_LOCKED',
        details: { unlockAt: '2026-12-01T05:15:00.000Z' },
      });
    }
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: new Date('2026-12-01T05:15:00.000Z') });
    expect(eventTypes()).toEqual(['login_refused_locked', 'login_refused_locked']);
  });
});

describe('after the lock and correct logins (AUTH-TC-155, AUTH-BR-09)', () => {
  test('at the unlock time the right password passes and the expired lock is cleared', async () => {
    row.lockedUntil = new Date('2026-12-01T05:15:00.000Z');
    const user = await attempt({ right: true, now: at(5) });
    expect(user).toMatchObject({ id: 41, roles: ['teacher'] });
    expect(user).not.toHaveProperty('passwordHash');
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: null });
    expect(eventTypes()).toEqual([]);
  });

  test('a correct login before the threshold resets the count; 4 more wrong ones do not lock', async () => {
    row.failedLoginCount = 4;
    await attempt({ right: true, now: T0 });
    expect(row.failedLoginCount).toBe(0);
    for (let n = 1; n <= 4; n += 1) {
      await expect(attempt({ now: at(n) })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }
    expect(row).toEqual({ failedLoginCount: 4, lockedUntil: null });
  });

  test('a correct login with nothing to reset skips the lockout transaction (review fix 6)', async () => {
    const user = await attempt({ right: true, now: T0 });
    expect(user).toMatchObject({ id: 41 });
    expect(repository.updateLockState).not.toHaveBeenCalled();
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: null });
  });

  test('accepted race: a clean read skips the re-check, so a lock committed meanwhile is not seen', async () => {
    repository.findAccountForLogin.mockImplementation(async () => {
      const seen = accountRow();
      row.lockedUntil = new Date('2026-12-01T05:15:00.000Z');
      return seen;
    });
    await expect(attempt({ right: true, now: at(1) })).resolves.toMatchObject({ id: 41 });
  });

  test('after an expired lock a wrong password starts a new count (the lock had reset it)', async () => {
    row.lockedUntil = new Date('2026-12-01T05:15:00.000Z');
    await expect(attempt({ now: at(6) })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(row).toEqual({ failedLoginCount: 1, lockedUntil: null });
  });
});

describe('review fixes: same work for unknown and known, deleted row, fresh clock (AUTH-TC-176)', () => {
  const callShape = () => ({
    lookups: repository.findAccountForLogin.mock.calls.length,
    bcrypt: password.verifyPassword.mock.calls.length,
    lockTransactions: repository.updateLockState.mock.calls.length,
    events: repository.recordAuthEvent.mock.calls.length,
    roles: repository.findRoleCodes.mock.calls.length,
  });

  test('unknown identifier and a wrong password of a known account: the same repository calls (AUTH-BR-04)', async () => {
    repository.findAccountForLogin.mockResolvedValueOnce(null);
    await expect(attempt({ now: T0 })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const unknown = callShape();
    for (const fn of [...Object.values(repository), password.verifyPassword]) fn.mockClear();
    await expect(attempt({ now: T0 })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const known = callShape();
    expect(unknown).toEqual({ lookups: 1, bcrypt: 1, lockTransactions: 1, events: 1, roles: 0 });
    expect(known).toEqual(unknown);
  });

  test.each([
    ['the right password', true],
    ['a wrong password', false],
  ])('%s for an account deleted after the lookup: 401, never signed in', async (_name, right) => {
    row.failedLoginCount = 2; // the right password must go through the transaction
    rowGone = true;
    await expect(attempt({ right, now: T0 })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
    expect(repository.findRoleCodes).not.toHaveBeenCalled();
    expect(repository.recordAuthEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'login_failed', userId: null }),
    );
  });

  test('without an injected now, the lock end comes from a fresh clock read inside the transaction', async () => {
    row.failedLoginCount = 4;
    // 1st read: the pre-bcrypt lock check; 2nd: inside decide, 3 s later (bcrypt + row lock wait).
    const times = [T0, at(0, 3)];
    const clock = jest.fn(() => times.shift() ?? at(0, 3));
    const error = await verifyCredentials({
      portal,
      identifier: 'meera@example.test',
      password: 'wrong-pw-1',
      context,
      clock,
      lockSettings: settings,
    }).catch((e) => e);
    expect(error.details.unlockAt).toBe('2026-12-01T05:15:03.000Z');
    expect(row.lockedUntil).toEqual(new Date('2026-12-01T05:15:03.000Z'));
  });

  test('a lock that is already over when the row is locked does not answer 423 (fresh clock)', async () => {
    // Lookup at 05:14:00: count 1, no lock; a parallel request then locks until 05:15:00; this
    // request gets the row lock only at 05:15:01. A clock read before bcrypt would answer 423 with
    // an unlock time in the past; the fresh read lets the right password through.
    row.failedLoginCount = 1;
    repository.findAccountForLogin.mockImplementation(async () => {
      const seen = accountRow();
      Object.assign(row, { failedLoginCount: 0, lockedUntil: at(5) });
      return seen;
    });
    password.verifyPassword.mockResolvedValue(true);
    const times = [at(4), at(5, 1)];
    const clock = () => times.shift() ?? at(5, 1);
    const user = await verifyCredentials({
      portal,
      identifier: 'meera@example.test',
      password: 'right-pw-1',
      context,
      clock,
      lockSettings: settings,
    });
    expect(user).toMatchObject({ id: 41 });
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: null });
  });

  test('a school with an invalid time zone still gets its 423 (unlock time in UTC)', async () => {
    row.failedLoginCount = 4;
    const onPortal = { kind: 'school', school: { ...school, timeZone: 'Not/AZone' } };
    const error = await attempt({ now: T0, onPortal }).catch((e) => e);
    expect(error).toMatchObject({ code: 'ACCOUNT_LOCKED', details: { unlockTime: '5:15 AM' } });
    expect(row.lockedUntil).toEqual(new Date('2026-12-01T05:15:00.000Z'));
  });
});

describe('settings, not constants (AUTH-TC-156)', () => {
  test('threshold 3 and 15 minutes: the 3rd wrong password locks until 10:55 AM', async () => {
    const lockSettings = { threshold: 3, lockMinutes: 15 };
    await expect(attempt({ now: T0, lockSettings })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      details: { threshold: 3, lockMinutes: 15 },
    });
    await expect(attempt({ now: T0, lockSettings })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    const error = await attempt({ now: T0, lockSettings }).catch((e) => e);
    expect(error).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      message:
        'There were 3 wrong passwords in a row. Try again at 10:55 AM, or reset your password to unlock now.',
      details: {
        unlockAt: '2026-12-01T05:25:00.000Z',
        unlockTime: '10:55 AM',
        lockMinutes: 15,
        threshold: 3,
      },
    });
  });

  test('without lockSettings the env values are used', async () => {
    const { env } = await import('../../../config/env.js');
    await expect(
      verifyCredentials({ portal, identifier: 'meera@example.test', password: 'x', context }),
    ).rejects.toMatchObject({
      details: { threshold: env.AUTH_LOCK_THRESHOLD, lockMinutes: env.AUTH_LOCK_MINUTES },
    });
  });
});

describe('unlock time in the school time zone (AUTH-TC-157)', () => {
  test.each([
    ['Asia/Kolkata', '10:45 AM'],
    ['America/New_York', '12:15 AM'],
    ['Asia/Tokyo', '2:15 PM'],
    ['UTC', '5:15 AM'],
  ])('%s -> %s', async (timeZone, unlockTime) => {
    row.failedLoginCount = 4;
    const onPortal = { kind: 'school', school: { ...school, timeZone } };
    const error = await attempt({ now: T0, onPortal }).catch((e) => e);
    expect(error.details.unlockTime).toBe(unlockTime);
    expect(error.details.unlockAt).toBe('2026-12-01T05:15:00.000Z');
    expect(error.message).toContain(`Try again at ${unlockTime},`);
  });

  test('an unlock time with seconds is shown as the next whole minute (assumed)', async () => {
    row.failedLoginCount = 4;
    const error = await attempt({ now: at(0, 20) }).catch((e) => e);
    expect(error.details.unlockAt).toBe('2026-12-01T05:15:20.000Z');
    expect(error.details.unlockTime).toBe('10:46 AM');
  });

  test('the lock end is stored in whole seconds (DATETIME), rounded up', async () => {
    row.failedLoginCount = 4;
    const error = await attempt({ now: new Date('2026-12-01T05:10:00.400Z') }).catch((e) => e);
    expect(error.details.unlockAt).toBe('2026-12-01T05:15:01.000Z');
    expect(row.lockedUntil).toEqual(new Date('2026-12-01T05:15:01.000Z'));
  });

  test('platform portal (no school): the unlock time is shown in Asia/Kolkata (developer, AUTH-009)', async () => {
    row.failedLoginCount = 4;
    const onPortal = { kind: 'platform', school: null };
    const error = await attempt({ now: T0, onPortal }).catch((e) => e);
    // 05:15 UTC = 10:45 AM in Asia/Kolkata (UTC+05:30).
    expect(error.details.unlockTime).toBe('10:45 AM');
    expect(repository.recordAuthEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ eventType: 'account_locked', schoolId: null }),
    );
  });
});
