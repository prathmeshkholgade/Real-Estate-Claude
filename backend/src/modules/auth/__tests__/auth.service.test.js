// Unit tests of the credential check and the login decision (AUTH-002), with the repository and the
// bcrypt helpers mocked: no database. AUTH-TC-122..126.
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { authMessages } from '@real-estate/shared';

const repository = {
  findAccountForLogin: jest.fn(),
  findRoleCodes: jest.fn(),
  recordAuthEvent: jest.fn(),
  createSignIn: jest.fn(),
  findPermissionCodes: jest.fn(),
  updateLockState: jest.fn(),
  findAccountById: jest.fn(),
};
const password = { hashPassword: jest.fn(), verifyPassword: jest.fn() };

jest.unstable_mockModule('../auth.repository.js', () => repository);
jest.unstable_mockModule('../../../utils/password.js', () => password);
// The two-step attempt itself is tested in twoStep.service.test.js (AUTH-004).
const twoStep = { startTwoStep: jest.fn() };
jest.unstable_mockModule('../twoStep.service.js', () => twoStep);

const DUMMY_HASH = '$2b$12$dummy.hash.for.unknown.accounts.only.................';
password.hashPassword.mockResolvedValue(DUMMY_HASH);

const { verifyCredentials } = await import('../credentials.service.js');
const { getMe, login, maskMobile, signIn } = await import('../auth.service.js');
const { env } = await import('../../../config/env.js');
const { verifyAccessToken } = await import('../../../utils/jwt.js');

const school = {
  id: 7,
  slug: 'alpha',
  name: 'Alpha School',
  shortName: 'Alpha',
  timeZone: 'Asia/Kolkata',
};
const portal = { kind: 'school', school };
const context = { ip: '203.0.113.9', userAgent: 'unit-test' };
const account = (fields = {}) => ({
  id: 41,
  schoolId: 7,
  fullName: 'Meera Nair',
  email: 'meera@example.test',
  staffId: 'GIS-STF-0042',
  mobile: '+919845012345',
  passwordHash: '$2b$12$real.hash',
  status: 'active',
  roles: ['teacher'],
  ...fields,
});
// The lookup returns the account without roles; its role codes come from findRoleCodes, which
// verifyCredentials calls only after the right password (review fix 3).
const found = (acc) => {
  if (!acc) {
    repository.findAccountForLogin.mockResolvedValue(null);
    return;
  }
  const { roles, ...row } = acc;
  repository.findAccountForLogin.mockResolvedValue(row);
  repository.findRoleCodes.mockResolvedValue(roles);
};

beforeEach(() => {
  for (const fn of [...Object.values(repository), password.verifyPassword, twoStep.startTwoStep])
    fn.mockReset();
  repository.findPermissionCodes.mockResolvedValue(['students.view']);
  // Like the real writeSignIn: the access token is signed with the new session id (AUTH-006).
  repository.createSignIn.mockImplementation(async (record) => {
    record.onSessionCreated?.(1);
    return { signInSessionId: 1 };
  });
  // The lockout transaction (AUTH-003) on an unlocked account with no wrong passwords (null: an
  // unknown identifier): its events go to recordAuthEvent like the real repository's (lockout
  // itself: lockout.service.test.js).
  repository.updateLockState.mockImplementation(async (userId, decide) => {
    const row = userId == null ? null : { id: userId, failedLoginCount: 0, lockedUntil: null };
    const { events = [], outcome } = decide(row);
    for (const event of events) await repository.recordAuthEvent(event);
    return outcome;
  });
});

describe('verifyCredentials: the one password check (AUTH-TC-122)', () => {
  test('looks the identifier up only in the portal school (school_key) as email or staff ID', async () => {
    found(account());
    password.verifyPassword.mockResolvedValue(true);
    await verifyCredentials({ portal, identifier: 'meera@example.test', password: 'pw1', context });
    expect(repository.findAccountForLogin).toHaveBeenLastCalledWith(7, {
      email: 'meera@example.test',
    });
    await verifyCredentials({ portal, identifier: 'GIS-STF-0042', password: 'pw1', context });
    expect(repository.findAccountForLogin).toHaveBeenLastCalledWith(7, { staffId: 'GIS-STF-0042' });
  });

  test('the platform portal looks up school_key 0 (ready for AUTH-009)', async () => {
    found(null);
    password.verifyPassword.mockResolvedValue(false);
    await expect(
      verifyCredentials({
        portal: { kind: 'platform', school: null },
        identifier: 'a@b.in',
        password: 'x',
        context,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(repository.findAccountForLogin).toHaveBeenCalledWith(0, { email: 'a@b.in' });
    expect(repository.recordAuthEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'login_failed', userId: null, schoolId: null }),
    );
  });

  test('right password: returns the account without its password hash', async () => {
    found(account());
    password.verifyPassword.mockResolvedValue(true);
    const user = await verifyCredentials({
      portal,
      identifier: 'meera@example.test',
      password: 'pw1',
      context,
    });
    expect(password.verifyPassword).toHaveBeenCalledWith('pw1', '$2b$12$real.hash');
    expect(user).not.toHaveProperty('passwordHash');
    expect(user).toMatchObject({ id: 41, roles: ['teacher'] });
    expect(repository.recordAuthEvent).not.toHaveBeenCalled();
  });

  test.each([
    ['unknown account', null],
    ['account without a password (invitation pending)', account({ passwordHash: null })],
  ])('%s: still runs bcrypt against the dummy hash, then 401', async (_name, existing) => {
    found(existing);
    password.verifyPassword.mockResolvedValue(true); // even a "match" against the dummy is refused
    await expect(
      verifyCredentials({ portal, identifier: 'meera@example.test', password: 'pw1', context }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: authMessages.errors.invalidCredentials,
      details: { threshold: env.AUTH_LOCK_THRESHOLD, lockMinutes: env.AUTH_LOCK_MINUTES },
    });
    expect(password.verifyPassword).toHaveBeenCalledTimes(1);
    expect(password.verifyPassword).toHaveBeenCalledWith('pw1', DUMMY_HASH);
    expect(repository.recordAuthEvent).toHaveBeenCalledWith({
      eventType: 'login_failed',
      userId: existing?.id ?? null,
      schoolId: 7,
      ip: '203.0.113.9',
      userAgent: 'unit-test',
    });
  });

  test('wrong password: 401 and login_failed with the account; the password is never in the event', async () => {
    found(account());
    password.verifyPassword.mockResolvedValue(false);
    await expect(
      verifyCredentials({
        portal,
        identifier: 'meera@example.test',
        password: 'secret-pw-9',
        context,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const [event] = repository.recordAuthEvent.mock.calls[0];
    expect(event).toMatchObject({ eventType: 'login_failed', userId: 41, schoolId: 7 });
    expect(JSON.stringify(event)).not.toContain('secret-pw-9');
    expect(JSON.stringify(event)).not.toContain('meera@example.test');
  });

  test.each([
    ['unknown identifier', null, false],
    ['known identifier, wrong password', account(), false],
  ])(
    '%s: only the one lookup before bcrypt, roles never loaded (AUTH-TC-146)',
    async (_name, existing, matches) => {
      found(existing);
      password.verifyPassword.mockResolvedValue(matches);
      await expect(
        verifyCredentials({ portal, identifier: 'meera@example.test', password: 'pw1', context }),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      expect(repository.findAccountForLogin).toHaveBeenCalledTimes(1);
      expect(repository.findRoleCodes).not.toHaveBeenCalled();
    },
  );

  test('right password: the roles are loaded after bcrypt, for that account (AUTH-TC-146)', async () => {
    found(account({ roles: ['accountant', 'teacher'] }));
    password.verifyPassword.mockResolvedValue(true);
    const user = await verifyCredentials({
      portal,
      identifier: 'meera@example.test',
      password: 'pw1',
      context,
    });
    expect(user.roles).toEqual(['accountant', 'teacher']);
    expect(repository.findRoleCodes).toHaveBeenCalledWith(41);
    const [lookupOrder] = repository.findAccountForLogin.mock.invocationCallOrder;
    const [bcryptOrder] = password.verifyPassword.mock.invocationCallOrder;
    const [rolesOrder] = repository.findRoleCodes.mock.invocationCallOrder;
    expect(lookupOrder).toBeLessThan(bcryptOrder);
    expect(bcryptOrder).toBeLessThan(rolesOrder);
  });

  test('refuses to run without a school or platform portal', async () => {
    await expect(
      verifyCredentials({ portal: { kind: 'none', school: null }, identifier: 'x', password: 'y' }),
    ).rejects.toThrow(TypeError);
  });
});

describe('login: decisions after the right password (AUTH-TC-123)', () => {
  const body = { identifier: 'meera@example.test', password: 'pw1', keepLoggedIn: false };
  const withAccount = (fields) => {
    found(account(fields));
    password.verifyPassword.mockResolvedValue(true);
  };

  test.each([
    [
      'disabled',
      { status: 'disabled', roles: ['principal'], mobile: null },
      'ACCOUNT_DISABLED',
      'login_refused_disabled',
    ],
    ['no staff role', { roles: ['parent'] }, 'NOT_STAFF', 'login_refused_not_staff'],
    ['no role at all', { roles: [] }, 'NOT_STAFF', 'login_refused_not_staff'],
    [
      'admin without mobile',
      { roles: ['school_admin'], mobile: null },
      'NO_MOBILE',
      'login_refused_no_mobile',
    ],
  ])(
    '%s: refused with its code and event, nothing signed in',
    async (_name, fields, code, eventType) => {
      withAccount(fields);
      await expect(login({ portal, body, context })).rejects.toMatchObject({ code, status: 403 });
      expect(repository.recordAuthEvent).toHaveBeenCalledWith({
        eventType,
        userId: 41,
        schoolId: 7,
        ip: '203.0.113.9',
        userAgent: 'unit-test',
      });
      expect(repository.createSignIn).not.toHaveBeenCalled();
    },
  );

  test('NOT_STAFF names the school short name', async () => {
    withAccount({ roles: ['student'] });
    await expect(login({ portal, body, context })).rejects.toMatchObject({
      message: 'This portal is for school staff. Please use the Alpha parent app.',
    });
  });

  test('a wrong password never reaches the refusals', async () => {
    found(account({ status: 'disabled' }));
    password.verifyPassword.mockResolvedValue(false);
    await expect(login({ portal, body, context })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(repository.recordAuthEvent).toHaveBeenCalledTimes(1);
    expect(repository.recordAuthEvent.mock.calls[0][0].eventType).toBe('login_failed');
  });

  test('an admin role with a mobile goes to the two-step branch: no session, no token', async () => {
    withAccount({ roles: ['principal', 'teacher'] });
    const twoStepResult = { body: { status: 'two_step_required' } };
    twoStep.startTwoStep.mockResolvedValueOnce(twoStepResult);
    const result = await login({ portal, body: { ...body, keepLoggedIn: true }, context });
    expect(result).toBe(twoStepResult);
    expect(twoStep.startTwoStep).toHaveBeenCalledWith({
      user: expect.objectContaining({ id: 41, roles: ['principal', 'teacher'] }),
      school,
      keepLoggedIn: true,
      context,
    });
    expect(repository.createSignIn).not.toHaveBeenCalled();
    expect(repository.recordAuthEvent).not.toHaveBeenCalled();
  });

  test('a non-admin staff account is signed in: session data to the repository, token with schoolId', async () => {
    withAccount({ roles: ['accountant', 'teacher'] });
    const result = await login({ portal, body: { ...body, keepLoggedIn: true }, context });

    expect(repository.createSignIn).toHaveBeenCalledTimes(1);
    const [args] = repository.createSignIn.mock.calls[0];
    expect(args).toMatchObject({
      schoolId: 7,
      keepLoggedIn: true,
      ip: '203.0.113.9',
      userAgent: 'unit-test',
    });
    expect(args.refresh.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(args.refresh.tokenHash).not.toBe(result.refreshCookie.token);
    expect(args.expiresAt).toEqual(result.refreshCookie.expiresAt);

    expect(result.body.status).toBe('signed_in');
    expect(result.body).not.toHaveProperty('refreshToken');
    expect(JSON.stringify(result.body)).not.toContain(result.refreshCookie.token);
    const payload = verifyAccessToken(result.body.accessToken);
    expect(payload).toMatchObject({
      sub: '41',
      schoolId: 7,
      roles: ['accountant', 'teacher'],
      sid: 1,
    });
    expect(result.body.user).toEqual({
      id: 41,
      fullName: 'Meera Nair',
      email: 'meera@example.test',
      staffId: 'GIS-STF-0042',
      mobileMasked: '+91 98450 ••••5',
      schoolId: 7,
      roles: ['accountant', 'teacher'],
      permissions: ['students.view'],
      school: {
        id: 7,
        slug: 'alpha',
        name: 'Alpha School',
        shortName: 'Alpha',
        timeZone: 'Asia/Kolkata',
      },
    });
    expect(result.refreshCookie.keepLoggedIn).toBe(true);
  });

  test('permissions are loaded before the sign-in is written (AUTH-TC-147)', async () => {
    withAccount({ roles: ['teacher'] });
    await login({ portal, body, context });
    const [permissionsOrder] = repository.findPermissionCodes.mock.invocationCallOrder;
    const [signInOrder] = repository.createSignIn.mock.invocationCallOrder;
    expect(permissionsOrder).toBeLessThan(signInOrder);
  });

  test('a failure while loading the permissions writes no session, token or event (AUTH-TC-147)', async () => {
    withAccount({ roles: ['teacher'] });
    repository.findPermissionCodes.mockRejectedValue(new Error('db down'));
    await expect(login({ portal, body, context })).rejects.toThrow('db down');
    expect(repository.createSignIn).not.toHaveBeenCalled();
    expect(repository.recordAuthEvent).not.toHaveBeenCalled();
  });

  test('a host that is neither a school nor the platform: SCHOOL_NOT_FOUND, no lookup', async () => {
    await expect(
      login({ portal: { kind: 'none', school: null }, body, context }),
    ).rejects.toMatchObject({
      code: 'SCHOOL_NOT_FOUND',
    });
    expect(repository.findAccountForLogin).not.toHaveBeenCalled();
  });
});

describe('login on the platform portal (AUTH-009, AUTH-TC-369)', () => {
  const platform = { kind: 'platform', school: null };
  const body = { identifier: 'root@example.test', password: 'pw1', keepLoggedIn: true };
  const superAdmin = (fields = {}) => {
    found(account({ schoolId: null, staffId: null, roles: ['super_admin'], ...fields }));
    password.verifyPassword.mockResolvedValue(true);
  };

  test('looks up school_key 0 and ALWAYS starts the two-step with school null', async () => {
    superAdmin();
    twoStep.startTwoStep.mockResolvedValue({ body: { status: 'two_step_required' } });
    await expect(login({ portal: platform, body, context })).resolves.toEqual({
      body: { status: 'two_step_required' },
    });
    expect(repository.findAccountForLogin).toHaveBeenCalledWith(0, { email: 'root@example.test' });
    expect(twoStep.startTwoStep).toHaveBeenCalledWith(
      expect.objectContaining({ school: null, keepLoggedIn: true, context }),
    );
    expect(repository.createSignIn).not.toHaveBeenCalled();
  });

  test('a super admin without a mobile: 403 NO_MOBILE, login_refused_no_mobile with school null', async () => {
    superAdmin({ mobile: null });
    await expect(login({ portal: platform, body, context })).rejects.toMatchObject({
      code: 'NO_MOBILE',
      status: 403,
      message: authMessages.errors.noMobile,
    });
    expect(repository.recordAuthEvent).toHaveBeenCalledWith({
      eventType: 'login_refused_no_mobile',
      userId: 41,
      schoolId: null,
      ip: context.ip,
      userAgent: context.userAgent,
    });
    expect(twoStep.startTwoStep).not.toHaveBeenCalled();
  });

  test('a disabled super admin: 403 ACCOUNT_DISABLED (before the mobile check)', async () => {
    superAdmin({ status: 'disabled', mobile: null });
    await expect(login({ portal: platform, body, context })).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
    });
    expect(repository.recordAuthEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'login_refused_disabled', schoolId: null }),
    );
  });

  test.each([
    ['active', 'active'],
    ['disabled', 'disabled'],
  ])(
    'a %s platform account without super_admin: counted as a wrong password, 401 (review fix 3)',
    async (_n, status) => {
      superAdmin({ roles: [], status });
      await expect(login({ portal: platform, body, context })).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
        status: 401,
      });
      // The wrong-password transaction, never the reset of a right password.
      expect(repository.updateLockState).toHaveBeenCalledTimes(1);
      expect(repository.updateLockState).toHaveBeenCalledWith(41, expect.any(Function));
      expect(repository.recordAuthEvent).toHaveBeenCalledTimes(1);
      expect(repository.recordAuthEvent).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'login_failed', userId: 41, schoolId: null }),
      );
      expect(twoStep.startTwoStep).not.toHaveBeenCalled();
    },
  );

  test('a platform account without super_admin and a count of 2: the wrong-password decision (count 3), no reset', async () => {
    superAdmin({ roles: [], failedLoginCount: 2 });
    let decision;
    repository.updateLockState.mockImplementation(async (userId, decide) => {
      decision = decide({ id: userId, failedLoginCount: 2, lockedUntil: null });
      return decision.outcome;
    });
    await expect(login({ portal: platform, body, context })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(decision.changes).toEqual({ failedLoginCount: 3, lockedUntil: null });
  });
});

describe('getMe on the platform portal (AUTH-009)', () => {
  test('a super admin: Me with school null', async () => {
    repository.findAccountById.mockResolvedValue({
      ...account({ schoolId: null, staffId: null }),
      passwordHash: undefined,
    });
    repository.findPermissionCodes.mockResolvedValue(['schools.manage', 'schools.view']);
    const me = await getMe({ user: { id: 41, roles: ['super_admin'] }, school: null });
    expect(me).toMatchObject({ schoolId: null, school: null, roles: ['super_admin'] });
  });

  test('a school account on the platform, or a super admin on a school: 401', async () => {
    repository.findAccountById.mockResolvedValue(account());
    await expect(
      getMe({ user: { id: 41, roles: ['teacher'] }, school: null }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    repository.findAccountById.mockResolvedValue(account({ schoolId: null }));
    await expect(getMe({ user: { id: 41, roles: ['super_admin'] }, school })).rejects.toMatchObject(
      {
        code: 'UNAUTHORIZED',
      },
    );
  });
});

describe('maskMobile (AUTH-TC-124)', () => {
  test.each([
    ['+919845012345', '+91 98450 ••••5'],
    ['+916000000001', '+91 60000 ••••1'],
    [null, null],
  ])('%s -> %s', (mobile, masked) => expect(maskMobile(mobile)).toBe(masked));
});

describe('getMe and the access token guard (AUTH-TC-327)', () => {
  test('an account deleted after authenticate passed -> 401 UNAUTHORIZED, no permission read', async () => {
    repository.findAccountById.mockResolvedValue(null);
    await expect(
      getMe({ user: { id: 41, schoolId: 7, roles: ['teacher'], sessionId: 900 }, school }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
    expect(repository.findPermissionCodes).not.toHaveBeenCalled();
  });

  test('an account now of another school -> 401', async () => {
    repository.findAccountById.mockResolvedValue({ ...account(), schoolId: 8 });
    await expect(
      getMe({ user: { id: 41, schoolId: 7, roles: ['teacher'], sessionId: 900 }, school }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  test('signIn refuses to answer without an access token (a repository that never signed it)', async () => {
    repository.createSignIn.mockResolvedValue({ signInSessionId: 1 }); // no onSessionCreated call
    await expect(
      signIn({ user: { ...account(), roles: ['teacher'] }, school, keepLoggedIn: false, context }),
    ).rejects.toThrow(/access token/);
  });
});
