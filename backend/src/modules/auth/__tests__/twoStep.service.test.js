// Unit tests of the two-step service (AUTH-004, AUTH-BR-11, 14..17) with both repositories mocked,
// a controlled clock and injected rules: no database. The fake updateChallenge keeps one attempt
// row and one account row in memory and applies the service's decision to them like the real
// repository's locked transaction: all or nothing (a throwing SMS or sign-in write keeps nothing).
// The clock starts at the current whole minute, because the sign-in tokens must lie in the future.
// AUTH-TC-200..
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { authMessages } from '@real-estate/shared';

const authRepository = {
  findAccountById: jest.fn(),
  findRoleCodes: jest.fn(),
  findPermissionCodes: jest.fn(),
  createSignIn: jest.fn(),
  writeSignIn: jest.fn(),
  recordAuthEvent: jest.fn(),
};
const twoStepRepository = {
  createChallenge: jest.fn(),
  findChallengeUserId: jest.fn(),
  updateChallenge: jest.fn(),
};
jest.unstable_mockModule('../auth.repository.js', () => authRepository);
jest.unstable_mockModule('../twoStep.repository.js', () => twoStepRepository);

const { startTwoStep, verifyTwoStep, resendTwoStep, codeMatches, generateTwoStepCode } =
  await import('../twoStep.service.js');
const { hashToken, hashTwoStepCode } = await import('../../../utils/jwt.js');

const school = { id: 7, slug: 'alpha', name: 'Alpha School', shortName: 'Alpha', timeZone: 'UTC' };
const portal = { kind: 'school', school };
const context = { ip: '203.0.113.9', userAgent: 'unit-test' };
const account = {
  id: 41,
  schoolId: 7,
  fullName: 'Meera Nair',
  email: 'meera@example.test',
  staffId: 'GIS-STF-0042',
  mobile: '+919845012345',
  status: 'active',
};
const T0 = new Date(Math.floor(Date.now() / 60_000) * 60_000);
const at = (seconds) => new Date(T0.getTime() + seconds * 1000);
const rules = {
  codeLength: 6,
  codeTtlSeconds: 300,
  resendWaitSeconds: 30,
  maxResends: 5,
  maxWrongCodes: 3,
  attemptTtlMinutes: 15,
};

let attempt; // the stored login_challenges row
let userRow; // the locked users row
let roles; // the account's role codes, read under the lock
const events = [];
const signIns = []; // sign-in records written in the attempt's transaction
let failSignInWrite;
let skipSessionCallback;
const sms = { send: jest.fn() };
let nextCode;
const codes = () => nextCode;

beforeEach(() => {
  for (const fn of [
    ...Object.values(authRepository),
    ...Object.values(twoStepRepository),
    sms.send,
  ]) {
    fn.mockReset();
  }
  events.length = 0;
  signIns.length = 0;
  failSignInWrite = false;
  skipSessionCallback = false;
  attempt = null;
  userRow = { id: 41, schoolId: 7, status: 'active', lockedUntil: null };
  roles = ['principal'];
  nextCode = '123456';
  authRepository.findAccountById.mockResolvedValue({ ...account });
  authRepository.findRoleCodes.mockResolvedValue(['principal']);
  authRepository.findPermissionCodes.mockResolvedValue(['students.view']);
  twoStepRepository.createChallenge.mockImplementation(
    async ({ userId, challenge, events: ev, deliver }) => {
      if (deliver) await deliver(); // inside the transaction: a throw keeps nothing
      if (attempt?.status === 'pending') {
        attempt.status = 'superseded';
        events.push(ev.superseded);
      }
      attempt = {
        id: 1,
        userId,
        wrongCodeCount: 0,
        resendCount: 0,
        status: 'pending',
        ...challenge,
      };
      events.push(ev.sent);
    },
  );
  twoStepRepository.findChallengeUserId.mockImplementation(async (tokenHash) =>
    attempt && attempt.tokenHash === tokenHash ? attempt.userId : null,
  );
  twoStepRepository.updateChallenge.mockImplementation(async (_userId, tokenHash, decide) => {
    const current = attempt && attempt.tokenHash === tokenHash ? { ...attempt } : null;
    const decision = await decide({ challenge: current, user: { ...userRow }, roles: [...roles] });
    const { changes, events: ev = [], signIn, deliver, outcome } = decision;
    if (signIn && failSignInWrite) throw new Error('sign-in write failed');
    if (deliver) await deliver();
    // Commit: everything at once.
    if (current && changes) Object.assign(attempt, changes);
    events.push(...ev);
    if (signIn) {
      if (!skipSessionCallback) signIn.onSessionCreated?.(77); // like writeSignIn: signs the access token (AUTH-006)
      signIns.push(signIn);
    }
    return outcome;
  });
});

const start = (now = T0, extra = {}) =>
  startTwoStep({
    user: { ...account, roles: ['principal'] },
    school,
    keepLoggedIn: true,
    context,
    now,
    rules,
    sms,
    generateCode: codes,
    ...extra,
  });
const verifyAt = (seconds, challengeToken, code, extra = {}) =>
  verifyTwoStep({
    portal,
    body: { challengeToken, code },
    context,
    now: at(seconds),
    rules,
    ...extra,
  });
const resendAt = (seconds, challengeToken, extra = {}) =>
  resendTwoStep({
    portal,
    body: { challengeToken },
    context,
    now: at(seconds),
    rules,
    sms,
    generateCode: codes,
    ...extra,
  });
const eventList = () => events.map((ev) => [ev.eventType, ev.reason ?? null]);

describe('startTwoStep (AUTH-TC-200)', () => {
  test('stores only hashes, times from the clock cut to whole seconds, sends the SMS, returns the contract body', async () => {
    const { body } = await start(new Date(T0.getTime() + 750));
    expect(body).toEqual({
      status: 'two_step_required',
      challengeToken: expect.stringMatching(/^[0-9a-f]{64}$/),
      fullName: 'Meera Nair',
      mobileMasked: '+91 98450 ••••5',
      codeExpiresAt: at(300).toISOString(),
      resendAvailableAt: at(30).toISOString(),
      triesLeft: 3,
    });
    expect(attempt).toMatchObject({
      tokenHash: hashToken(body.challengeToken),
      codeHash: hashTwoStepCode('123456'),
      codeSentAt: T0,
      codeExpiresAt: at(300),
      expiresAt: at(900),
      createdAt: T0,
      keepLoggedIn: true,
    });
    expect(JSON.stringify(attempt)).not.toContain('123456');
    expect(sms.send).toHaveBeenCalledWith({
      to: '+919845012345',
      message: '123456 is your Alpha verification code. It works for 5 minutes. Never share it.',
    });
    expect(eventList()).toEqual([['two_step_code_sent', null]]);
    expect(events[0]).toMatchObject({ userId: 41, schoolId: 7, ip: '203.0.113.9' });
  });

  test('the SMS goes out inside the attempt transaction: a failing sender keeps nothing (review fix 5)', async () => {
    const first = await start();
    sms.send.mockRejectedValueOnce(new Error('SMS provider down'));
    await expect(start(at(5))).rejects.toThrow('SMS provider down');
    // The earlier attempt is still the pending one, and no code_sent was recorded for the failure.
    expect(attempt).toMatchObject({
      tokenHash: hashToken(first.body.challengeToken),
      status: 'pending',
    });
    expect(eventList()).toEqual([['two_step_code_sent', null]]);
    expect(twoStepRepository.createChallenge.mock.calls[1][0].deliver).toEqual(
      expect.any(Function),
    );
  });

  test('the SMS text fills {minutes} from the code rule (review fix 8)', async () => {
    await start(T0, { rules: { ...rules, codeTtlSeconds: 600 } });
    expect(sms.send.mock.calls[0][0].message).toBe(
      '123456 is your Alpha verification code. It works for 10 minutes. Never share it.',
    );
  });

  test('injected rules change the times and tries', async () => {
    const { body } = await start(T0, {
      rules: { ...rules, codeTtlSeconds: 60, resendWaitSeconds: 10, maxWrongCodes: 5 },
    });
    expect(body).toMatchObject({
      codeExpiresAt: at(60).toISOString(),
      resendAvailableAt: at(10).toISOString(),
      triesLeft: 5,
    });
  });

  test('a second start supersedes the first (event with reason superseded)', async () => {
    await start();
    await start(at(5));
    expect(eventList()).toEqual([
      ['two_step_code_sent', null],
      ['two_step_attempt_ended', 'superseded'],
      ['two_step_code_sent', null],
    ]);
  });
});

describe('verifyTwoStep with a controlled clock (AUTH-TC-201)', () => {
  test('the right code 1 s before the code expires: signed in with keepLoggedIn from the login', async () => {
    const { body } = await start();
    const result = await verifyAt(299, body.challengeToken, '123456');
    expect(result.body.status).toBe('signed_in');
    expect(result.refreshCookie.keepLoggedIn).toBe(true);
    expect(attempt).toMatchObject({ status: 'passed', endedAt: at(299) });
    // The sign-in rows are written in the attempt's transaction, with the injected time.
    expect(signIns).toHaveLength(1);
    expect(signIns[0]).toMatchObject({
      user: { id: 41, roles: ['principal'] },
      keepLoggedIn: true,
      now: at(299),
    });
    expect(authRepository.createSignIn).not.toHaveBeenCalled();
    expect(eventList()).toEqual([
      ['two_step_code_sent', null],
      ['two_step_passed', null],
    ]);
  });

  test('a failing permission read or sign-in write keeps the attempt pending; the same code then works (review fix 3)', async () => {
    const { body } = await start();
    authRepository.findPermissionCodes.mockRejectedValueOnce(new Error('db down'));
    await expect(verifyAt(1, body.challengeToken, '123456')).rejects.toThrow('db down');
    expect(attempt).toMatchObject({ status: 'pending', wrongCodeCount: 0 });
    failSignInWrite = true;
    await expect(verifyAt(2, body.challengeToken, '123456')).rejects.toThrow(
      'sign-in write failed',
    );
    expect(attempt.status).toBe('pending');
    expect(eventList()).toEqual([['two_step_code_sent', null]]);
    failSignInWrite = false;
    await expect(verifyAt(3, body.challengeToken, '123456')).resolves.toMatchObject({
      body: { status: 'signed_in' },
    });
  });

  test('a sign-in written without its access token is never answered (AUTH-TC-325)', async () => {
    const { body } = await start();
    skipSessionCallback = true;
    await expect(verifyAt(1, body.challengeToken, '123456')).rejects.toThrow(/access token/);
  });

  test('single use: the attempt is passed in the same commit as the sign-in', async () => {
    const { body } = await start();
    await verifyAt(1, body.challengeToken, '123456');
    expect(signIns).toHaveLength(1);
    await expect(verifyAt(2, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CHALLENGE_ENDED',
    });
  });

  test('exactly at code_expires_at: TWO_STEP_CODE_EXPIRED, nothing counted or written', async () => {
    const { body } = await start();
    await expect(verifyAt(300, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CODE_EXPIRED',
      status: 401,
      message: authMessages.errors.codeExpired,
    });
    expect(attempt).toMatchObject({ status: 'pending', wrongCodeCount: 0 });
    expect(eventList()).toEqual([['two_step_code_sent', null]]);
  });

  test('exactly at the 15-minute attempt end: CHALLENGE_ENDED and the attempt becomes expired', async () => {
    const { body } = await start();
    await expect(verifyAt(900, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CHALLENGE_ENDED',
    });
    expect(attempt).toMatchObject({ status: 'expired', endedAt: at(900) });
    expect(eventList()).toEqual([
      ['two_step_code_sent', null],
      ['two_step_attempt_ended', 'expired'],
    ]);
  });

  test('wrong codes: tries left 2, 1, then exhausted; filled messages and details', async () => {
    const { body } = await start();
    await expect(verifyAt(1, body.challengeToken, '000000')).rejects.toMatchObject({
      code: 'TWO_STEP_CODE_WRONG',
      message: "That code doesn't match. You have 2 tries left.",
      details: { triesLeft: 2 },
    });
    await expect(verifyAt(2, body.challengeToken, '000000')).rejects.toMatchObject({
      message: authMessages.errors.codeWrongOne,
      details: { triesLeft: 1 },
    });
    await expect(verifyAt(3, body.challengeToken, '000000')).rejects.toMatchObject({
      code: 'TWO_STEP_ATTEMPTS_EXHAUSTED',
    });
    expect(attempt).toMatchObject({ status: 'failed', wrongCodeCount: 3, endedAt: at(3) });
    expect(eventList().slice(-2)).toEqual([
      ['two_step_code_wrong', null],
      ['two_step_attempt_ended', 'too_many_wrong_codes'],
    ]);
  });

  test('wrong codes never reach the password lock (AUTH-BR-11): no lock repository call', async () => {
    const { body } = await start();
    for (let i = 1; i <= 3; i += 1) {
      await verifyAt(i, body.challengeToken, '999999').catch(() => {});
    }
    expect(authRepository).not.toHaveProperty('updateLockState');
    expect(events.map((ev) => ev.eventType)).not.toContain('login_failed');
  });

  test('injected maxWrongCodes = 2: the 2nd wrong code ends the attempt', async () => {
    const { body } = await start(T0, { rules: { ...rules, maxWrongCodes: 2 } });
    const two = { rules: { ...rules, maxWrongCodes: 2 } };
    await expect(verifyAt(1, body.challengeToken, '000000', two)).rejects.toMatchObject({
      details: { triesLeft: 1 },
    });
    await expect(verifyAt(2, body.challengeToken, '000000', two)).rejects.toMatchObject({
      code: 'TWO_STEP_ATTEMPTS_EXHAUSTED',
    });
  });

  test('another school, a disabled account, an account without a two-step role: CHALLENGE_ENDED, nothing written', async () => {
    const { body } = await start();
    authRepository.findAccountById.mockResolvedValueOnce({ ...account, schoolId: 8 });
    await expect(verifyAt(1, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CHALLENGE_ENDED',
    });
    expect(twoStepRepository.updateChallenge).not.toHaveBeenCalled();

    userRow.status = 'disabled';
    await expect(verifyAt(2, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CHALLENGE_ENDED',
    });
    userRow.status = 'active';

    // Roles read under the lock (review fix 4): no two-step role any more, or no staff role.
    for (const current of [['teacher'], ['super_admin']]) {
      roles = current;
      await expect(verifyAt(3, body.challengeToken, '123456')).rejects.toMatchObject({
        code: 'TWO_STEP_CHALLENGE_ENDED',
      });
    }
    roles = ['principal'];
    expect(attempt).toMatchObject({ status: 'pending', wrongCodeCount: 0 });
    expect(signIns).toHaveLength(0);
  });

  test('the token carries the roles read under the lock (review fix 4)', async () => {
    const { body } = await start();
    roles = ['school_admin', 'teacher'];
    const result = await verifyAt(1, body.challengeToken, '123456');
    expect(result.body.user.roles).toEqual(['school_admin', 'teacher']);
    expect(authRepository.findPermissionCodes).toHaveBeenCalledWith(['school_admin', 'teacher']);
  });

  test('an account locked after its password step still signs in with the right code (developer decision 2026-12-02)', async () => {
    const { body } = await start();
    userRow.lockedUntil = at(600);
    await expect(verifyAt(1, body.challengeToken, '123456')).resolves.toMatchObject({
      body: { status: 'signed_in' },
    });
  });

  test('a host that is neither a school nor the platform: SCHOOL_NOT_FOUND', async () => {
    await expect(
      verifyTwoStep({ portal: { kind: 'none' }, body: { challengeToken: 'a', code: '1' } }),
    ).rejects.toMatchObject({ code: 'SCHOOL_NOT_FOUND' });
  });

  test("a school account's attempt on the platform portal: CHALLENGE_ENDED, nothing written (AUTH-009)", async () => {
    const { body } = await start();
    await expect(
      verifyTwoStep({
        portal: { kind: 'platform', school: null },
        body: { challengeToken: body.challengeToken, code: '123456' },
        now: at(1),
      }),
    ).rejects.toMatchObject({ code: 'TWO_STEP_CHALLENGE_ENDED' });
    expect(twoStepRepository.updateChallenge).not.toHaveBeenCalled();
  });
});

describe('resendTwoStep with a controlled clock (AUTH-TC-202)', () => {
  test('29 s after the last SMS: TOO_EARLY with retryAfterSeconds 1; at 30 s: a new code', async () => {
    const { body } = await start();
    nextCode = '654321';
    await expect(resendAt(29, body.challengeToken)).rejects.toMatchObject({
      code: 'TWO_STEP_RESEND_TOO_EARLY',
      status: 429,
      message: 'You can resend the code in 1 seconds.',
      details: { retryAfterSeconds: 1 },
    });
    expect(sms.send).toHaveBeenCalledTimes(1);

    const result = await resendAt(30, body.challengeToken);
    expect(result.body).toEqual({
      codeSentAt: at(30).toISOString(),
      codeExpiresAt: at(330).toISOString(),
      resendAvailableAt: at(60).toISOString(),
      resendsLeft: 4,
      mobileMasked: '+91 98450 ••••5',
    });
    expect(attempt).toMatchObject({
      codeHash: hashTwoStepCode('654321'),
      codeSentAt: at(30),
      resendCount: 1,
    });
    expect(sms.send).toHaveBeenLastCalledWith({
      to: '+919845012345',
      message: expect.stringContaining('654321'),
    });
    expect(eventList().at(-1)).toEqual(['two_step_code_resent', null]);

    // The old code now fails, the new one works.
    await expect(verifyAt(31, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CODE_WRONG',
    });
    await expect(verifyAt(32, body.challengeToken, '654321')).resolves.toMatchObject({
      body: { status: 'signed_in' },
    });
  });

  test('a resent code works for 5 minutes from the resend, the attempt still ends at 15 minutes', async () => {
    const { body } = await start();
    await resendAt(800, body.challengeToken);
    await expect(verifyAt(900, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CHALLENGE_ENDED',
    });
  });

  test('the 6th resend: RESEND_LIMIT, even when the wait is over; nothing sent; the attempt ends (review fix 2)', async () => {
    const { body } = await start();
    for (let n = 1; n <= 5; n += 1) await resendAt(30 * n, body.challengeToken);
    expect(sms.send).toHaveBeenCalledTimes(6);
    await expect(resendAt(400, body.challengeToken)).rejects.toMatchObject({
      code: 'TWO_STEP_RESEND_LIMIT',
      status: 429,
      message: authMessages.errors.resendLimit,
    });
    expect(sms.send).toHaveBeenCalledTimes(6);
    expect(attempt).toMatchObject({ status: 'failed', resendCount: 5, endedAt: at(400) });
    expect(eventList().at(-1)).toEqual(['two_step_attempt_ended', 'resend_limit']);
    await expect(verifyAt(401, body.challengeToken, '123456')).rejects.toMatchObject({
      code: 'TWO_STEP_CHALLENGE_ENDED',
    });
  });

  test('a failing SMS on resend keeps the old code, counters and wait; no code_resent (review fix 5)', async () => {
    const { body } = await start();
    const before = { ...attempt };
    nextCode = '654321';
    sms.send.mockRejectedValueOnce(new Error('SMS provider down'));
    await expect(resendAt(30, body.challengeToken)).rejects.toThrow('SMS provider down');
    expect(attempt).toEqual(before);
    expect(eventList()).toEqual([['two_step_code_sent', null]]);
    // The resend is allowed again at once and the old code still works until then.
    await expect(resendAt(31, body.challengeToken)).resolves.toMatchObject({
      body: { resendsLeft: 4 },
    });
  });

  test('injected maxResends and wait', async () => {
    const custom = { rules: { ...rules, maxResends: 1, resendWaitSeconds: 5 } };
    const { body } = await start(T0, custom);
    await expect(resendAt(5, body.challengeToken, custom)).resolves.toMatchObject({
      body: { resendsLeft: 0 },
    });
    await expect(resendAt(60, body.challengeToken, custom)).rejects.toMatchObject({
      code: 'TWO_STEP_RESEND_LIMIT',
    });
  });
});

describe('code helpers (AUTH-TC-203)', () => {
  test('generateTwoStepCode: always 6 digits, leading zeros kept', () => {
    for (let i = 0; i < 200; i += 1) expect(generateTwoStepCode()).toMatch(/^\d{6}$/);
  });

  test('codeMatches compares HMACs in constant time and refuses a malformed stored hash', () => {
    const stored = hashTwoStepCode('012345');
    expect(codeMatches('012345', stored)).toBe(true);
    expect(codeMatches('012346', stored)).toBe(false);
    expect(codeMatches('012345', 'abc')).toBe(false);
    expect(codeMatches('012345', null)).toBe(false);
  });
});
