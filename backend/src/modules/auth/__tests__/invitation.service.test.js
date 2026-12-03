// Unit tests of the invitation (AUTH-008, AUTH-BR-07, 38): createInvitation (the counterpart a later
// staff-management module calls; no public route) and acceptInvitation (through the reusable
// setPasswordFromLink), with the repositories mocked, an injected clock, a fast fake hash and a fake
// email sender: no database. The fake repository keeps the link rows and one account in memory and
// applies the service's decision like the real transaction: all or nothing. AUTH-TC-352..
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { AUTH_RULES, authMessages, formatMessage } from '@real-estate/shared';

const authRepository = { recordAuthEvent: jest.fn() };
const linkRepository = {
  createInvitationLink: jest.fn(),
  withdrawResetLink: jest.fn(),
  findLinkByTokenHash: jest.fn(),
  consumeLink: jest.fn(),
};
jest.unstable_mockModule('../auth.repository.js', () => authRepository);
jest.unstable_mockModule('../passwordLink.repository.js', () => linkRepository);

const { acceptInvitation, createInvitation, INVITATION_LINK_PATH } =
  await import('../invitation.service.js');
const { hashToken } = await import('../../../utils/jwt.js');

const school = { id: 7, slug: 'alpha', shortName: 'Alpha', status: 'active' };
const portal = { kind: 'school', school };
const context = { ip: '203.0.113.9', userAgent: 'unit-test' };
const T0 = new Date('2026-12-02T10:00:00.000Z');
const at = (minutes) => new Date(T0.getTime() + minutes * 60_000);
const HOUR = 60;

const hash = async (plain) => `hash:${plain}`;
const isCurrent = jest.fn(async (plain, stored) => stored === `hash:${plain}`);

let user;
let roles;
let links;
let events;
const email = { send: jest.fn() };
const logger = { error: jest.fn(), info: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  user = {
    id: 41,
    schoolId: 7,
    email: 'new.teacher@example.test',
    status: 'active',
    passwordHash: null,
    failedLoginCount: 2,
    lockedUntil: null,
  };
  roles = ['teacher'];
  links = [];
  events = [];
  email.send.mockResolvedValue(undefined);
  authRepository.recordAuthEvent.mockImplementation(async (event) => events.push(event));
  linkRepository.createInvitationLink.mockImplementation(async ({ userId, clock, decide }) => {
    const known = userId === user.id;
    const now = clock();
    const decision = decide({
      user: known ? { ...user } : null,
      school: known ? { ...school } : null,
      roles: known ? roles : [],
      at: now,
    });
    if (decision.refused) return { refused: decision.refused };
    const pending = links.find((l) => l.userId === userId && l.status === 'pending');
    if (pending) Object.assign(pending, { status: 'superseded', endedAt: now });
    const linkId = links.length + 1;
    links.push({
      id: linkId,
      userId,
      purpose: 'invitation',
      status: 'pending',
      createdAt: now,
      ...decision.row,
    });
    return {
      at: now,
      linkId,
      supersededId: pending?.id ?? null,
      user: { id: user.id, email: user.email, schoolId: user.schoolId },
      school,
      url: decision.url,
    };
  });
  linkRepository.withdrawResetLink.mockImplementation(async ({ linkId, restoreId }) => {
    links = links.filter((l) => l.id !== linkId);
    const earlier = links.find((l) => l.id === restoreId);
    if (earlier) Object.assign(earlier, { status: 'pending', endedAt: null });
    return { withdrawn: true, restored: Boolean(earlier) };
  });
  linkRepository.findLinkByTokenHash.mockImplementation(async (tokenHash) => {
    const link = links.find((l) => l.tokenHash === tokenHash);
    return link ? { link: { ...link }, user: { ...user }, roles } : null;
  });
  linkRepository.consumeLink.mockImplementation(async ({ linkId, clock, decide }) => {
    const link = links.find((l) => l.id === linkId);
    const decision = await decide({ user: { ...user }, link: { ...link }, roles, at: clock() });
    if (decision.refused) return { refused: decision.refused };
    Object.assign(user, decision.userChanges);
    Object.assign(link, { status: 'used' });
    events.push(...decision.events);
    return { at: clock(), revokedSessions: 0 };
  });
});

const invite = (overrides = {}) =>
  createInvitation({
    userId: 41,
    requestedByUserId: 5,
    context,
    now: T0,
    email,
    logger,
    ...overrides,
  });
const tokenOf = (url) => new URL(url).searchParams.get('token');
const accept = (token, password = 'First-pass-1', now = at(1)) =>
  acceptInvitation({
    portal,
    body: { token, password, confirmPassword: password },
    context,
    now,
    hash,
    isCurrent,
  });

describe('createInvitation (AUTH-TC-352, AUTH-BR-38)', () => {
  test('one pending 72-hour invitation link, hash only, with the inviter; emailed after the commit; invitation_sent', async () => {
    const result = await invite();
    expect(INVITATION_LINK_PATH).toBe('/accept-invitation');
    const token = tokenOf(result.link);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(result.link).toBe(`http://alpha.localhost/accept-invitation?token=${token}`);
    expect(result.expiresAt).toEqual(at(AUTH_RULES.invitationLinkTtlHours * HOUR));
    expect(links).toEqual([
      expect.objectContaining({
        purpose: 'invitation',
        status: 'pending',
        tokenHash: hashToken(token),
        requestedByUserId: 5,
        requestedIp: context.ip,
        expiresAt: at(72 * HOUR),
      }),
    ]);
    expect(JSON.stringify(links)).not.toContain(token);
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(email.send).toHaveBeenCalledWith({
      to: user.email,
      subject: formatMessage(authMessages.email.invitationSubject, { schoolShortName: 'Alpha' }),
      text: formatMessage(authMessages.email.invitationText, {
        schoolShortName: 'Alpha',
        hours: 72,
        link: result.link,
      }),
    });
    // The send comes after the transaction (createInvitationLink resolved first).
    expect(linkRepository.createInvitationLink.mock.invocationCallOrder[0]).toBeLessThan(
      email.send.mock.invocationCallOrder[0],
    );
    expect(events).toEqual([
      {
        eventType: 'invitation_sent',
        userId: 41,
        schoolId: 7,
        reason: null,
        ip: context.ip,
        userAgent: context.userAgent,
      },
    ]);
  });

  test('a new invitation supersedes the earlier live link; only the newest works', async () => {
    const first = await invite();
    const second = await invite({ now: at(5) });
    expect(links.map((l) => l.status)).toEqual(['superseded', 'pending']);
    await expect(accept(tokenOf(first.link), 'First-pass-1', at(6))).rejects.toMatchObject({
      code: 'LINK_INVALID',
    });
    await accept(tokenOf(second.link), 'First-pass-1', at(6));
    expect(user.passwordHash).toBe('hash:First-pass-1');
  });

  test('an unknown account: 404 NOT_FOUND, nothing written, nothing sent', async () => {
    await expect(invite({ userId: 999 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
    });
    expect(links).toEqual([]);
    expect(email.send).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  test('a platform account (no school): 404 NOT_FOUND, nothing written', async () => {
    user.schoolId = null;
    linkRepository.createInvitationLink.mockImplementationOnce(async ({ clock, decide }) =>
      decide({ user: { ...user }, school: null, roles, at: clock() }),
    );
    await expect(invite()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(email.send).not.toHaveBeenCalled();
  });

  test('ids must be positive integers (a programming error, not a request)', async () => {
    await expect(invite({ userId: '41' })).rejects.toThrow(TypeError);
    await expect(invite({ requestedByUserId: null })).rejects.toThrow(TypeError);
    expect(linkRepository.createInvitationLink).not.toHaveBeenCalled();
  });

  test('a failing email: the link is withdrawn (the earlier one pending again), logged without personal data, no event, INTERNAL_ERROR', async () => {
    await invite();
    email.send.mockRejectedValueOnce(new Error(`smtp refused ${user.email}`));
    await expect(invite({ now: at(5) })).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
    });
    expect(linkRepository.withdrawResetLink).toHaveBeenCalledWith({
      userId: 41,
      linkId: 2,
      restoreId: 1,
    });
    expect(links).toEqual([expect.objectContaining({ id: 1, status: 'pending', endedAt: null })]);
    expect(events.map((e) => e.eventType)).toEqual(['invitation_sent']); // only the first one
    expect(logger.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain(user.email);
    // The real token of the withdrawn link (its hash is the only thing that was stored).
    const sentText = email.send.mock.calls[1][0].text;
    const withdrawnToken = /token=([0-9a-f]{64})/.exec(sentText)[1];
    expect(logged).not.toContain(withdrawnToken);
    expect(logged).not.toContain('accept-invitation');
  });

  test('an account that already has a password: 409 CONFLICT, nothing written, nothing sent (review fix 1)', async () => {
    user.passwordHash = 'hash:Old-pass-1';
    links.push({ id: 1, userId: 41, purpose: 'reset', status: 'pending' });
    await expect(invite()).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    expect(links).toEqual([
      expect.objectContaining({ id: 1, purpose: 'reset', status: 'pending' }),
    ]);
    expect(email.send).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  test.each([
    ['a disabled account', () => (user.status = 'disabled')],
    ['a parent account', () => (roles = ['parent'])],
    ['a student account', () => (roles = ['student'])],
    ['an account without an email address', () => (user.email = null)],
    ['an inactive school', () => (school.status = 'inactive')],
  ])('%s: 404 NOT_FOUND before any write or send (review fix 1)', async (_name, arrange) => {
    const restore = { ...school };
    arrange();
    try {
      await expect(invite()).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    } finally {
      Object.assign(school, restore);
    }
    expect(links).toEqual([]);
    expect(email.send).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  test('the event fails after a delivered email: logged, the invitation still returned (review fix 3)', async () => {
    authRepository.recordAuthEvent.mockRejectedValueOnce(new Error('db down'));
    const result = await invite();
    expect(result.link).toMatch(/accept-invitation\?token=/);
    expect(links).toEqual([expect.objectContaining({ status: 'pending' })]);
    expect(linkRepository.withdrawResetLink).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain(user.email);
    expect(logged).not.toContain(tokenOf(result.link));
  });
});

describe('acceptInvitation (AUTH-TC-353, AUTH-BR-07/38)', () => {
  test('sets the first password, ends the link, unlocks the counters, invitation_accepted; no sign-in', async () => {
    const { link } = await invite();
    const result = await accept(tokenOf(link));
    expect(result).toEqual({ body: { message: authMessages.success.passwordSet } });
    expect(user).toMatchObject({
      passwordHash: 'hash:First-pass-1',
      passwordChangedAt: at(1),
      failedLoginCount: 0,
      lockedUntil: null,
    });
    expect(links[0].status).toBe('used');
    expect(events.map((e) => e.eventType)).toEqual(['invitation_sent', 'invitation_accepted']);
    expect(events[1]).toMatchObject({ userId: 41, schoolId: 7, ip: context.ip });
    expect(JSON.stringify(result)).not.toMatch(/token|session/i);
    // The current-password comparison is never needed for a first password.
    expect(isCurrent).not.toHaveBeenCalled();
  });

  test.each([
    ['an account that already has a password', () => (user.passwordHash = 'hash:Old-pass-1')],
    ['a disabled account', () => (user.status = 'disabled')],
    ['a parent account (developer decision 2026-12-02)', () => (roles = ['parent'])],
    ['a student account', () => (roles = ['student'])],
    ['an account of another school', () => (user.schoolId = 8)],
    ['a reset-purpose link', () => (links[0].purpose = 'reset')],
    ['a used link', () => (links[0].status = 'used')],
    ['a superseded link', () => (links[0].status = 'superseded')],
  ])('%s: 400 LINK_INVALID, nothing written', async (_name, arrange) => {
    const { link } = await invite();
    arrange();
    await expect(accept(tokenOf(link))).rejects.toMatchObject({
      code: 'LINK_INVALID',
      status: 400,
      message: authMessages.errors.linkInvalid,
    });
    expect(linkRepository.consumeLink).not.toHaveBeenCalled();
    expect(events.map((e) => e.eventType)).toEqual(['invitation_sent']);
  });

  test('expired: works at 72 h - 1 s, LINK_INVALID at 72 h', async () => {
    const { link } = await invite();
    await expect(accept(tokenOf(link), 'First-pass-1', at(72 * HOUR))).rejects.toMatchObject({
      code: 'LINK_INVALID',
    });
    await accept(tokenOf(link), 'First-pass-1', new Date(at(72 * HOUR).getTime() - 1000));
    expect(user.passwordHash).toBe('hash:First-pass-1');
  });

  test('an unknown token: LINK_INVALID', async () => {
    await expect(accept('f'.repeat(64))).rejects.toMatchObject({ code: 'LINK_INVALID' });
  });

  test('a password set between the first check and the lock: LINK_INVALID (re-checked under the lock)', async () => {
    const { link } = await invite();
    linkRepository.consumeLink.mockImplementationOnce(async ({ linkId, clock, decide }) => {
      const row = links.find((l) => l.id === linkId);
      return decide({
        user: { ...user, passwordHash: 'hash:Someone-else-1' },
        link: { ...row },
        roles,
        at: clock(),
      });
    });
    await expect(accept(tokenOf(link))).rejects.toMatchObject({ code: 'LINK_INVALID' });
    expect(user.passwordHash).toBeNull();
  });

  test('roles changed to parent-only between the first check and the lock: LINK_INVALID (review fix 6)', async () => {
    const { link } = await invite();
    linkRepository.consumeLink.mockImplementationOnce(async ({ linkId, clock, decide }) => {
      const row = links.find((l) => l.id === linkId);
      return decide({ user: { ...user }, link: { ...row }, roles: ['parent'], at: clock() });
    });
    await expect(accept(tokenOf(link))).rejects.toMatchObject({ code: 'LINK_INVALID' });
    expect(user.passwordHash).toBeNull();
    expect(links[0].status).toBe('pending');
  });

  test('the platform portal: 404 SCHOOL_NOT_FOUND', async () => {
    await expect(
      acceptInvitation({
        portal: { kind: 'platform' },
        body: { token: 'a'.repeat(64), password: 'First-pass-1', confirmPassword: 'First-pass-1' },
      }),
    ).rejects.toMatchObject({ code: 'SCHOOL_NOT_FOUND' });
  });
});
