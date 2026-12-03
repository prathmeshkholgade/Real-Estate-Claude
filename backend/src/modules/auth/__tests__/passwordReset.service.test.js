// Unit tests of forgot/reset password and the reusable password-setting step (AUTH-007,
// AUTH-BR-24..28) with the repositories mocked, an injected clock, a fast fake hash/isCurrent and a
// fake email sender: no database. The fake repository keeps the link rows and one account in memory
// and applies the service's decision like the real transaction: all or nothing. AUTH-TC-336..
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { PASSWORD_RESET_REQUEST_REASONS, authMessages } from '@real-estate/shared';

const authRepository = { findAccountForLogin: jest.fn(), recordAuthEvent: jest.fn() };
const linkRepository = {
  requestResetLink: jest.fn(),
  withdrawResetLink: jest.fn(),
  findLinkByTokenHash: jest.fn(),
  consumeLink: jest.fn(),
};
jest.unstable_mockModule('../auth.repository.js', () => authRepository);
jest.unstable_mockModule('../passwordLink.repository.js', () => linkRepository);

const { forgotPassword, resetPassword } = await import('../passwordReset.service.js');
const { buildSchoolLink, setPasswordFromLink } = await import('../passwordLink.service.js');
const { hashToken } = await import('../../../utils/jwt.js');

const school = { id: 7, slug: 'alpha', shortName: 'Alpha', timeZone: 'UTC' };
const portal = { kind: 'school', school };
const context = { ip: '203.0.113.9', userAgent: 'unit-test' };
const T0 = new Date('2026-12-02T10:00:00.000Z');
const at = (minutes) => new Date(T0.getTime() + minutes * 60_000);
const rules = { linkTtlMinutes: 30, requestsPerHour: 3 };

// Fake bcrypt: "hash:<plain>".
const hash = async (plain) => `hash:${plain}`;
const isCurrent = jest.fn(async (plain, stored) => stored === `hash:${plain}`);

let user; // the users row
let roles;
let links; // password_reset_tokens rows
let events; // auth_events, recorded after the commit
let sessions; // the account's active sign-in sessions (ids)
let sessionsRevoked;
const email = { send: jest.fn() };
const logger = { error: jest.fn(), info: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  user = {
    id: 41,
    schoolId: 7,
    email: 'meera@example.test',
    status: 'active',
    passwordHash: 'hash:Old-pass-1',
    failedLoginCount: 4,
    lockedUntil: at(5),
  };
  roles = ['teacher'];
  links = [];
  events = [];
  sessions = [101, 102];
  sessionsRevoked = [];
  email.send.mockResolvedValue(undefined);
  authRepository.recordAuthEvent.mockImplementation(async (event) => events.push(event));
  authRepository.findAccountForLogin.mockImplementation(async (schoolKey, lookup) =>
    schoolKey === user.schoolId && (lookup.email === user.email || lookup.staffId === 'GIS-1')
      ? { ...user }
      : null,
  );
  // The first transaction: no events, no email inside it (review D2).
  linkRepository.requestResetLink.mockImplementation(async ({ userId, clock, decide }) => {
    const now = clock();
    const recentResetCount = links.filter(
      (l) => l.userId === userId && l.purpose === 'reset' && l.createdAt > now - 3_600_000,
    ).length;
    const decision = decide({
      user: userId === user.id ? { ...user } : null,
      roles: userId === user.id ? roles : [],
      recentResetCount,
      at: now,
    });
    if (!decision.link) return { at: now, outcome: decision.outcome, linkId: null };
    const pending = links.find((l) => l.userId === userId && l.status === 'pending');
    if (pending) Object.assign(pending, { status: 'superseded', endedAt: now });
    const linkId = links.length + 1;
    links.push({
      id: linkId,
      userId,
      purpose: 'reset',
      status: 'pending',
      createdAt: now,
      ...decision.link,
    });
    return { at: now, outcome: decision.outcome, linkId, supersededId: pending?.id ?? null };
  });
  linkRepository.withdrawResetLink.mockImplementation(async ({ linkId, restoreId }) => {
    const link = links.find((l) => l.id === linkId);
    const wasPending = link.status === 'pending';
    links = links.filter((l) => l.id !== linkId);
    const earlier = links.find((l) => l.id === restoreId);
    if (wasPending && earlier?.status === 'superseded') {
      Object.assign(earlier, { status: 'pending', endedAt: null });
    }
    return { withdrawn: true };
  });
  linkRepository.findLinkByTokenHash.mockImplementation(async (tokenHash) => {
    const link = links.find((l) => l.tokenHash === tokenHash);
    return link ? { link: { ...link }, user: { ...user }, roles } : null;
  });
  linkRepository.consumeLink.mockImplementation(async ({ linkId, clock, decide }) => {
    const now = clock();
    const link = links.find((l) => l.id === linkId);
    const decision = await decide({ user: { ...user }, link: { ...link }, roles, at: now });
    if (decision.refused) return { refused: decision.refused };
    Object.assign(user, decision.userChanges);
    Object.assign(link, { status: 'used', endedAt: now });
    let revokedSessions = 0;
    if (decision.revokeReason) {
      sessionsRevoked.push(decision.revokeReason);
      revokedSessions = sessions.length;
      sessions = [];
    }
    events.push(...decision.events);
    return { at: now, revokedSessions };
  });
});

const forgot = (identifier = user.email, now = T0) =>
  forgotPassword({ portal, body: { identifier }, context, now, rules, email, logger });
const sentToken = () => /token=([0-9a-f]{64})/.exec(email.send.mock.calls.at(-1)[0].text)[1];
const reset = (token, password = 'New-pass-2', now = at(1)) =>
  resetPassword({
    portal,
    body: { token, password, confirmPassword: password },
    context,
    now,
    hash,
    isCurrent,
  });
const GENERIC = { body: { message: authMessages.success.forgotPassword } };

describe('forgotPassword (AUTH-TC-336)', () => {
  test('an active staff account: one pending link, 30 minutes, hash only, emailed from the slug', async () => {
    await expect(forgot()).resolves.toEqual(GENERIC);
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link).toMatchObject({ status: 'pending', expiresAt: at(30), requestedIp: context.ip });
    expect(email.send).toHaveBeenCalledTimes(1);
    const sent = email.send.mock.calls[0][0];
    expect(sent.to).toBe(user.email);
    expect(sent.subject).toBe('Reset your Alpha password');
    expect(sent.text).toContain('http://alpha.localhost/reset-password?token=');
    const token = sentToken();
    expect(link.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(link)).not.toContain(token);
    expect(events).toEqual([
      expect.objectContaining({ eventType: 'password_reset_requested', userId: 41, reason: null }),
    ]);
  });

  test.each([
    ['unknown identifier', () => 'nobody@example.test', null, null],
    [
      'disabled account',
      () => ((user.status = 'disabled'), user.email),
      41,
      PASSWORD_RESET_REQUEST_REASONS.ACCOUNT_DISABLED,
    ],
    [
      'no staff role',
      () => ((roles = ['parent']), user.email),
      41,
      PASSWORD_RESET_REQUEST_REASONS.NOT_STAFF,
    ],
    [
      'no password yet',
      () => ((user.passwordHash = null), user.email),
      41,
      PASSWORD_RESET_REQUEST_REASONS.NO_PASSWORD,
    ],
    [
      'no email (found by staff ID, AUTH-TC-401)',
      () => ((user.email = null), 'GIS-1'),
      41,
      'no_email',
    ],
  ])('%s: the same answer, no link, no email', async (_name, arrange, userId, reason) => {
    await expect(forgot(arrange())).resolves.toEqual(GENERIC);
    expect(links).toHaveLength(0);
    expect(email.send).not.toHaveBeenCalled();
    expect(events).toEqual([
      expect.objectContaining({ eventType: 'password_reset_requested', userId, reason }),
    ]);
    // The same transaction runs in every case (timing, AUTH-BR-24).
    expect(linkRepository.requestResetLink).toHaveBeenCalledTimes(1);
  });

  test('a new request supersedes the earlier link; only the newest works', async () => {
    await forgot(user.email, T0);
    const first = sentToken();
    await forgot(user.email, at(1));
    const second = sentToken();
    expect(links.map((l) => l.status)).toEqual(['superseded', 'pending']);
    await expect(reset(first, 'New-pass-2', at(2))).rejects.toMatchObject({ code: 'LINK_INVALID' });
    await expect(reset(second, 'New-pass-2', at(2))).resolves.toBeDefined();
  });

  test('at most 3 per hour (AUTH-BR-26): the 4th is silent, an hour later it works again', async () => {
    for (const minute of [0, 10, 20]) await forgot(user.email, at(minute));
    await expect(forgot(user.email, at(30))).resolves.toEqual(GENERIC);
    expect(links).toHaveLength(3);
    expect(email.send).toHaveBeenCalledTimes(3);
    expect(events.at(-1)).toMatchObject({ eventType: 'password_reset_limited', userId: 41 });
    // 60 minutes and 1 second after the first: only 2 in the last hour.
    await forgot(user.email, new Date(at(60).getTime() + 1000));
    expect(links).toHaveLength(4);
  });

  test('a failing email (review D2): the generic answer, nothing kept, earlier link live again, logged', async () => {
    await forgot(user.email, T0);
    const earlierToken = sentToken();
    email.send.mockRejectedValueOnce(new Error('smtp down for meera@example.test'));
    await expect(forgot(user.email, at(1))).resolves.toEqual(GENERIC);
    expect(links.map((l) => l.status)).toEqual(['pending']);
    expect(linkRepository.withdrawResetLink).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 41, linkId: 2, restoreId: 1 }),
    );
    expect(events.map((e) => [e.eventType, e.reason])).toEqual([
      ['password_reset_requested', null],
      ['password_reset_requested', PASSWORD_RESET_REQUEST_REASONS.EMAIL_FAILED],
    ]);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logger.error.mock.calls)).not.toMatch(/meera|token=|[0-9a-f]{64}/);
    await expect(reset(earlierToken, 'New-pass-2', at(2))).resolves.toBeDefined();
  });

  test('the email is sent after the commit: the transaction holds no deliver step', async () => {
    let committed = false;
    linkRepository.requestResetLink.mockImplementationOnce(async ({ clock, decide }) => {
      const now = clock();
      const decision = decide({ user: { ...user }, roles, recentResetCount: 0, at: now });
      expect(decision.deliver).toBeUndefined();
      committed = true;
      links.push({ id: 1, userId: 41, purpose: 'reset', status: 'pending', ...decision.link });
      return { at: now, outcome: decision.outcome, linkId: 1, supersededId: null };
    });
    email.send.mockImplementationOnce(async () => expect(committed).toBe(true));
    await forgot();
    expect(email.send).toHaveBeenCalledTimes(1);
  });

  test('not a school portal: SCHOOL_NOT_FOUND', async () => {
    await expect(
      forgotPassword({ portal: { kind: 'platform', school: null }, body: { identifier: 'a@b.c' } }),
    ).rejects.toMatchObject({ code: 'SCHOOL_NOT_FOUND' });
  });
});

describe('resetPassword / setPasswordFromLink (AUTH-TC-337)', () => {
  test('sets the password, unlocks, revokes every session, records the event, link used', async () => {
    await forgot();
    await expect(reset(sentToken())).resolves.toEqual({
      body: { message: authMessages.success.passwordReset },
    });
    expect(user).toMatchObject({
      passwordHash: 'hash:New-pass-2',
      passwordChangedAt: at(1),
      failedLoginCount: 0,
      lockedUntil: null,
    });
    expect(links[0]).toMatchObject({ status: 'used', endedAt: at(1) });
    expect(sessionsRevoked).toEqual(['password_reset']);
    expect(events.at(-1)).toMatchObject({
      eventType: 'password_reset_completed',
      userId: 41,
      schoolId: 7,
    });
  });

  test('the same password as the current one: 422 password.sameAsCurrent, nothing written', async () => {
    await forgot();
    await expect(reset(sentToken(), 'Old-pass-1')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
      fields: { password: [authMessages.password.sameAsCurrent] },
    });
    expect(links[0].status).toBe('pending');
    expect(linkRepository.consumeLink).not.toHaveBeenCalled();
  });

  test.each([
    ['unknown', () => 'f'.repeat(64)],
    [
      'expired (30 minutes after)',
      () => {
        return { token: sentToken(), now: at(30) };
      },
    ],
    [
      'used',
      async () => {
        const token = sentToken();
        await reset(token);
        return token;
      },
    ],
    [
      'invitation purpose',
      () => {
        links[0].purpose = 'invitation';
        return sentToken();
      },
    ],
    [
      'other school',
      () => {
        user.schoolId = 8;
        return sentToken();
      },
    ],
  ])('%s link: 400 LINK_INVALID', async (_name, arrange) => {
    await forgot();
    const arranged = await arrange();
    const { token, now } = typeof arranged === 'string' ? { token: arranged } : arranged;
    await expect(reset(token, 'Other-pass-3', now ?? at(1))).rejects.toMatchObject({
      code: 'LINK_INVALID',
      status: 400,
      message: authMessages.errors.linkInvalid,
    });
  });

  test('a link that ends between the first check and the lock: LINK_INVALID (re-checked)', async () => {
    await forgot();
    const token = sentToken();
    linkRepository.consumeLink.mockImplementationOnce(async ({ linkId, clock, decide }) => {
      const link = links.find((l) => l.id === linkId);
      return decide({ user, link: { ...link, status: 'used' }, roles, at: clock() });
    });
    await expect(reset(token)).rejects.toMatchObject({ code: 'LINK_INVALID' });
  });

  test('the reset step reports how many sessions it revoked', async () => {
    await forgot();
    const result = await setPasswordFromLink({
      portal,
      token: sentToken(),
      password: 'New-pass-2',
      purpose: 'reset',
      eventType: 'password_reset_completed',
      revokeReason: 'password_reset',
      now: at(1),
      hash,
      isCurrent,
    });
    expect(result.revokedSessions).toBe(2);
  });

  test('the password changed meanwhile to the new one: 422 sameAsCurrent from the under-lock re-check', async () => {
    await forgot();
    const token = sentToken();
    linkRepository.consumeLink.mockImplementationOnce(async ({ linkId, clock, decide }) => {
      const link = links.find((l) => l.id === linkId);
      // Between the first check and the lock, the password became the one being set now.
      return decide({
        user: { ...user, passwordHash: 'hash:New-pass-2' },
        link: { ...link },
        roles,
        at: clock(),
      });
    });
    await expect(reset(token)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { password: [authMessages.password.sameAsCurrent] },
    });
    expect(links[0].status).toBe('pending');
  });

  test('no current-password answer before the link and account are checked (review fix 2)', async () => {
    await forgot();
    const token = sentToken();
    user.status = 'disabled';
    await expect(reset(token, 'Old-pass-1')).rejects.toMatchObject({ code: 'LINK_INVALID' });
    user.status = 'active';
    roles = ['parent'];
    await expect(reset(token, 'Old-pass-1')).rejects.toMatchObject({ code: 'LINK_INVALID' });
    await expect(reset('e'.repeat(64), 'Old-pass-1')).rejects.toMatchObject({
      code: 'LINK_INVALID',
    });
    expect(isCurrent).not.toHaveBeenCalled();
    expect(linkRepository.consumeLink).not.toHaveBeenCalled();
  });

  test('account disabled or without staff role at the lock: LINK_INVALID', async () => {
    await forgot();
    const token = sentToken();
    // The first (lock-free) read still saw an active teacher; the locked read sees the change.
    const firstRead = { link: { ...links[0] }, user: { ...user }, roles: ['teacher'] };
    linkRepository.findLinkByTokenHash.mockResolvedValue(firstRead);
    user.status = 'disabled';
    await expect(reset(token)).rejects.toMatchObject({ code: 'LINK_INVALID' });
    user.status = 'active';
    roles = ['parent'];
    await expect(reset(token)).rejects.toMatchObject({ code: 'LINK_INVALID' });
    expect(linkRepository.consumeLink).toHaveBeenCalledTimes(2);
    expect(links[0].status).toBe('pending');
  });

  test('the reusable step works for another purpose without the reset endpoints (AUTH-008)', async () => {
    links.push({
      id: 9,
      userId: 41,
      purpose: 'invitation',
      status: 'pending',
      tokenHash: hashToken('a'.repeat(64)),
      expiresAt: at(60 * 72),
    });
    user.passwordHash = null;
    const result = await setPasswordFromLink({
      portal,
      token: 'a'.repeat(64),
      password: 'First-pass-1',
      purpose: 'invitation',
      eventType: 'invitation_accepted',
      now: at(1),
      hash,
      isCurrent,
    });
    expect(result).toEqual({ userId: 41, at: at(1), revokedSessions: 0 });
    expect(user.passwordHash).toBe('hash:First-pass-1');
    expect(sessionsRevoked).toEqual([]); // no revokeReason given
    expect(events.at(-1)).toMatchObject({ eventType: 'invitation_accepted' });
  });
});

describe('buildSchoolLink (AUTH-TC-338)', () => {
  test('slug + APP_BASE_DOMAIN, https in production, token encoded as a query value', () => {
    expect(
      buildSchoolLink({
        school,
        path: '/reset-password',
        token: 'ab12',
        baseDomain: 'school.example',
        isProduction: true,
      }),
    ).toBe('https://alpha.school.example/reset-password?token=ab12');
    expect(
      buildSchoolLink({ school, path: '/reset-password', token: 'ab12', isProduction: false }),
    ).toBe('http://alpha.localhost/reset-password?token=ab12');
  });

  test('APP_PUBLIC_PORT is added when set (review D1), never in the host otherwise', () => {
    const args = { school, path: '/reset-password', token: 'ab12', baseDomain: 'localhost' };
    expect(buildSchoolLink({ ...args, isProduction: false, port: 5173 })).toBe(
      'http://alpha.localhost:5173/reset-password?token=ab12',
    );
    expect(
      buildSchoolLink({ ...args, baseDomain: 'school.example', isProduction: true, port: 8443 }),
    ).toBe('https://alpha.school.example:8443/reset-password?token=ab12');
    expect(buildSchoolLink({ ...args, isProduction: false, port: undefined })).toBe(
      'http://alpha.localhost/reset-password?token=ab12',
    );
  });
});
