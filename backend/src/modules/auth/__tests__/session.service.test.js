// Unit tests of the refresh and logout service (AUTH-005, AUTH-BR-19..23, 36) with both
// repositories mocked and a controlled clock: no database. The fake updateSignInSession keeps one
// account row, one sign-in session and its refresh tokens in memory and applies the service's
// decision to them like the real repository's locked transaction (rotate: new token row, old one
// used and replaced, session last used; revoke: session revoked with its reason; events).
// AUTH-TC-241..
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const authRepository = { findAccountById: jest.fn() };
const sessionRepository = { findRefreshTokenOwner: jest.fn(), updateSignInSession: jest.fn() };
jest.unstable_mockModule('../auth.repository.js', () => authRepository);
jest.unstable_mockModule('../session.repository.js', () => sessionRepository);

const { refreshSession, logout } = await import('../session.service.js');
const { hashToken, verifyAccessToken, signRefreshToken } = await import('../../../utils/jwt.js');

const school = { id: 7, slug: 'alpha', name: 'Alpha School', shortName: 'Alpha', timeZone: 'UTC' };
const portal = { kind: 'school', school };
const context = { ip: '203.0.113.9', userAgent: 'unit-test' };
const account = {
  id: 41,
  schoolId: 7,
  fullName: 'Ravi Kumar',
  email: 'ravi@example.test',
  staffId: 'GIS-STF-0041',
  mobile: '+919845012345',
  status: 'active',
};
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
// Whole second now: DATETIME columns hold whole seconds, and the tokens must lie in the future.
const T0 = new Date(Math.floor(Date.now() / SECOND) * SECOND);
const at = (ms) => new Date(T0.getTime() + ms);

let userRow;
let roles;
let session;
let tokens; // refresh_tokens rows of the session, by id
let events;
let current; // the token string of the session's newest token
let nextId;

const issue = () => {
  const signed = signRefreshToken({ userId: account.id, expiresAt: session.expiresAt });
  nextId += 1;
  tokens.set(nextId, {
    id: nextId,
    signInSessionId: session.id,
    tokenHash: hashToken(signed.token),
    jti: signed.jti,
    expiresAt: signed.expiresAt,
    usedAt: null,
    replacedById: null,
  });
  return signed.token;
};

beforeEach(() => {
  for (const fn of [...Object.values(authRepository), ...Object.values(sessionRepository)]) {
    fn.mockReset();
  }
  userRow = { id: 41, schoolId: 7, status: 'active' };
  roles = ['teacher'];
  events = [];
  tokens = new Map();
  nextId = 0;
  session = {
    id: 900,
    userId: 41,
    keepLoggedIn: false,
    expiresAt: at(12 * HOUR),
    lastUsedAt: T0,
    revokedAt: null,
    revokeReason: null,
  };
  current = issue();

  authRepository.findAccountById.mockImplementation(async (id) =>
    id === account.id ? { ...account } : null,
  );
  sessionRepository.findRefreshTokenOwner.mockImplementation(async (tokenHash) => {
    const row = [...tokens.values()].find((t) => t.tokenHash === tokenHash);
    return row ? { tokenId: row.id, signInSessionId: row.signInSessionId, userId: 41 } : null;
  });
  sessionRepository.updateSignInSession.mockImplementation(async (userId, tokenId, decide) => {
    const token = tokens.get(tokenId) ?? null;
    const decision = await decide({
      user: userId === userRow.id ? { ...userRow } : null,
      token: token ? { ...token } : null,
      session: token ? { ...session } : null,
      roles: [...roles],
      loadPermissions: async (codes) => (codes.includes('teacher') ? ['students.view'] : []),
    });
    const { rotate, revoke, events: evs = [], outcome } = decision;
    if (rotate) {
      nextId += 1;
      tokens.set(nextId, {
        id: nextId,
        signInSessionId: session.id,
        tokenHash: rotate.tokenHash,
        jti: rotate.jti,
        expiresAt: rotate.expiresAt,
        usedAt: null,
        replacedById: null,
      });
      Object.assign(token, { usedAt: rotate.at, replacedById: nextId });
      session.lastUsedAt = rotate.at;
    }
    if (revoke && !session.revokedAt) {
      session.revokedAt = revoke.at;
      session.revokeReason = revoke.reason;
    }
    events.push(...evs);
    return outcome;
  });
});

const refresh = (token = current, now = at(15 * 60 * SECOND)) =>
  refreshSession({ portal, refreshToken: token, context, now });
const expectExpired = (promise) =>
  expect(promise).rejects.toMatchObject({ code: 'SESSION_EXPIRED', status: 401 });

describe('refreshSession: rotation (AUTH-TC-241)', () => {
  test('a current token gives a new access token, Me and a new refresh token with the same session end', async () => {
    const now = at(15 * 60 * SECOND);
    const result = await refresh(current, now);

    expect(Object.keys(result.body).sort()).toEqual(['accessToken', 'user']);
    const payload = verifyAccessToken(result.body.accessToken);
    expect(payload.sub).toBe('41');
    expect(payload.schoolId).toBe(7);
    expect(payload.roles).toEqual(['teacher']);
    expect(payload.sid).toBe(900); // the same sign-in session (AUTH-006)
    expect(result.body.user).toMatchObject({
      id: 41,
      fullName: 'Ravi Kumar',
      mobileMasked: '+91 98450 ••••5',
      roles: ['teacher'],
      permissions: ['students.view'],
      school: { id: 7, slug: 'alpha' },
    });

    const { token, keepLoggedIn, expiresAt } = result.refreshCookie;
    expect(token).not.toBe(current);
    expect(keepLoggedIn).toBe(false);
    expect(expiresAt.getTime()).toBe(session.expiresAt.getTime());
    expect(JSON.stringify(result.body)).not.toContain(token);

    const [old, next] = [...tokens.values()];
    expect(old.usedAt).toEqual(now);
    expect(old.replacedById).toBe(next.id);
    expect(next.tokenHash).toBe(hashToken(token));
    expect(next.expiresAt.getTime()).toBe(session.expiresAt.getTime());
    expect(session.lastUsedAt).toEqual(now);
    expect(session.revokedAt).toBeNull();
    expect(events).toEqual([]);
  });

  test('the rotated token works for the next refresh, and the cookie stays persistent with keepLoggedIn', async () => {
    session.keepLoggedIn = true;
    session.expiresAt = at(30 * 24 * HOUR);
    current = issue();
    const first = await refresh(current);
    const second = await refresh(first.refreshCookie.token, at(30 * 60 * SECOND));
    expect(second.refreshCookie.keepLoggedIn).toBe(true);
    expect(second.refreshCookie.expiresAt.getTime()).toBe(at(30 * 24 * HOUR).getTime());
  });
});

describe('refreshSession: reuse of a replaced token (AUTH-TC-242)', () => {
  test('revokes the whole session with refresh_token_reused, records the event, and SESSION_EXPIRED', async () => {
    const first = await refresh(current);
    const reuseAt = at(20 * 60 * SECOND);
    await expectExpired(refresh(current, reuseAt));

    expect(session.revokedAt).toEqual(reuseAt);
    expect(session.revokeReason).toBe('refresh_token_reused');
    expect(events).toEqual([
      {
        eventType: 'refresh_token_reused',
        userId: 41,
        schoolId: 7,
        ip: '203.0.113.9',
        userAgent: 'unit-test',
      },
    ]);
    // The newest token of the chain dies with its session.
    await expectExpired(refresh(first.refreshCookie.token, at(21 * 60 * SECOND)));
    expect(events).toHaveLength(1);
  });
});

describe('refreshSession: refusals (AUTH-TC-243)', () => {
  test.each([
    ['no cookie', undefined],
    ['empty cookie', ''],
    ['unknown token', 'not-a-token'],
    ['an over-long value', 'x'.repeat(5000)],
  ])('%s: SESSION_EXPIRED, nothing written', async (_name, token) => {
    await expectExpired(refreshSession({ portal, refreshToken: token, context, now: at(60_000) }));
    expect(sessionRepository.updateSignInSession).not.toHaveBeenCalled();
  });

  test('the session end has come (injected clock): SESSION_EXPIRED, no revoke, no event', async () => {
    await expectExpired(refresh(current, at(12 * HOUR)));
    expect(session.revokedAt).toBeNull();
    expect(tokens.size).toBe(1);
    expect(events).toEqual([]);
  });

  test('one second before the end still rotates, and the end does not move', async () => {
    const result = await refresh(current, at(12 * HOUR - SECOND));
    expect(result.refreshCookie.expiresAt.getTime()).toBe(at(12 * HOUR).getTime());
  });

  test('a revoked session: SESSION_EXPIRED, nothing written', async () => {
    session.revokedAt = T0;
    session.revokeReason = 'logout';
    await expectExpired(refresh());
    expect(tokens.size).toBe(1);
    expect(events).toEqual([]);
  });

  test('a disabled account: SESSION_EXPIRED, token not rotated', async () => {
    userRow.status = 'disabled';
    await expectExpired(refresh());
    expect([...tokens.values()][0].usedAt).toBeNull();
    expect(session.revokedAt).toBeNull();
  });

  test('no staff role any more: SESSION_EXPIRED, token not rotated', async () => {
    roles = [];
    await expectExpired(refresh());
    expect([...tokens.values()][0].usedAt).toBeNull();
  });

  test("another school's token: SESSION_EXPIRED, no transaction", async () => {
    authRepository.findAccountById.mockResolvedValue({ ...account, schoolId: 8 });
    await expectExpired(refresh());
    expect(sessionRepository.updateSignInSession).not.toHaveBeenCalled();
  });

  test('a host that is neither a school nor the platform: SCHOOL_NOT_FOUND', async () => {
    await expect(
      refreshSession({ portal: { kind: 'none', school: null }, refreshToken: current, context }),
    ).rejects.toMatchObject({ code: 'SCHOOL_NOT_FOUND' });
  });
});

describe('the platform portal (AUTH-009, AUTH-TC-370)', () => {
  const platform = { kind: 'platform', school: null };
  const asSuperAdmin = () => {
    userRow.schoolId = null;
    roles = ['super_admin'];
    authRepository.findAccountById.mockImplementation(async (id) =>
      id === account.id ? { ...account, schoolId: null, staffId: null } : null,
    );
  };

  test("a super admin's token: rotated, access token schoolId null, Me school null, no school on events", async () => {
    asSuperAdmin();
    const result = await refreshSession({
      portal: platform,
      refreshToken: current,
      context,
      now: T0,
    });
    expect(verifyAccessToken(result.body.accessToken)).toMatchObject({ schoolId: null, sid: 900 });
    expect(result.body.user).toMatchObject({
      schoolId: null,
      school: null,
      roles: ['super_admin'],
    });
  });

  test('a super admin without super_admin any more: SESSION_EXPIRED', async () => {
    asSuperAdmin();
    roles = [];
    await expect(
      refreshSession({ portal: platform, refreshToken: current, context, now: T0 }),
    ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  test("a school account's token on the platform: SESSION_EXPIRED, nothing written", async () => {
    await expect(
      refreshSession({ portal: platform, refreshToken: current, context, now: T0 }),
    ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(sessionRepository.updateSignInSession).not.toHaveBeenCalled();
  });

  test("a super admin's token on a school portal: SESSION_EXPIRED; logout there writes nothing", async () => {
    asSuperAdmin();
    await expect(
      refreshSession({ portal, refreshToken: current, context, now: T0 }),
    ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await logout({ portal, refreshToken: current, context, now: T0 });
    expect(sessionRepository.updateSignInSession).not.toHaveBeenCalled();
  });

  test('logout of a super admin on the platform: revoked, logout event with school null', async () => {
    asSuperAdmin();
    await logout({ portal: platform, refreshToken: current, context, now: T0 });
    expect(session.revokedAt).not.toBeNull();
    expect(events).toEqual([expect.objectContaining({ eventType: 'logout', schoolId: null })]);
  });
});

describe('refreshSession: a replaced token after the session is over (AUTH-TC-283, review C1)', () => {
  test('after logout: refresh_token_reused is still recorded, the logout revocation stays', async () => {
    const first = await refresh(current);
    await logout({
      portal,
      refreshToken: first.refreshCookie.token,
      context,
      now: at(30 * 60 * SECOND),
    });
    expect(session.revokeReason).toBe('logout');
    const revokedAt = session.revokedAt;
    await expectExpired(refresh(current, at(40 * 60 * SECOND)));
    expect(session.revokedAt).toEqual(revokedAt);
    expect(session.revokeReason).toBe('logout');
    expect(events.map((e) => e.eventType)).toEqual(['logout', 'refresh_token_reused']);
  });

  test('after the session end: refresh_token_reused is recorded, nothing revoked (expiry is no revocation)', async () => {
    await refresh(current);
    await expectExpired(refresh(current, at(12 * HOUR)));
    expect(session.revokedAt).toBeNull();
    expect(events.map((e) => e.eventType)).toEqual(['refresh_token_reused']);
  });

  test('an unused token after the session end records nothing', async () => {
    await expectExpired(refresh(current, at(12 * HOUR)));
    expect(events).toEqual([]);
  });
});

describe('logout (AUTH-TC-244)', () => {
  test('revokes the session with logout and records the logout event', async () => {
    const now = at(60_000);
    await logout({ portal, refreshToken: current, context, now });
    expect(session.revokedAt).toEqual(now);
    expect(session.revokeReason).toBe('logout');
    expect(events).toEqual([
      { eventType: 'logout', userId: 41, schoolId: 7, ip: '203.0.113.9', userAgent: 'unit-test' },
    ]);
    await expectExpired(refresh(current, at(120_000)));
  });

  test.each([
    ['no cookie', undefined],
    ['unknown token', 'not-a-token'],
  ])('%s: resolves, nothing written', async (_name, token) => {
    await expect(logout({ portal, refreshToken: token, context })).resolves.toBeUndefined();
    expect(sessionRepository.updateSignInSession).not.toHaveBeenCalled();
  });

  test('a second logout with the same cookie: nothing more written', async () => {
    await logout({ portal, refreshToken: current, context, now: at(60_000) });
    await logout({ portal, refreshToken: current, context, now: at(70_000) });
    expect(session.revokedAt).toEqual(at(60_000));
    expect(events).toHaveLength(1);
  });

  test('a replaced token on logout is reuse: revoked with refresh_token_reused', async () => {
    await refresh(current);
    await logout({ portal, refreshToken: current, context, now: at(30 * 60 * SECOND) });
    expect(session.revokeReason).toBe('refresh_token_reused');
    expect(events.map((e) => e.eventType)).toEqual(['refresh_token_reused']);
  });
});
