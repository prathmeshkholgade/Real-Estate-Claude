import { AUTH_EVENTS, REVOKE_REASONS } from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import { hashToken, signAccessToken, signRefreshToken } from '../../utils/jwt.js';
import * as authRepository from './auth.repository.js';
import { belongsToPortal, mayUsePortal, signInScopeOf } from './portal.scope.js';
import * as repository from './session.repository.js';
import { buildMe } from './signIn.service.js';

// Keeping a sign-in session alive and ending it (AUTH-005, AUTH-BR-19..23, 36):
// refreshSession (POST /api/auth/refresh) and logout (POST /api/auth/logout).
//
// The refresh token arrives only as the httpOnly cookie and is looked up by its SHA-256 hash
// (the token itself is never stored, answered in a body or logged). The lookup is global, so the
// token's account must belong to the portal (db.md "Rules for services"): the school's on a school
// portal, a super admin (school_id NULL) on the platform portal (AUTH-009). A token of another
// school, or of the other kind of portal, is refused without writing anything.
//
// Every write runs in ONE repository transaction that locks the account's users row first (LOCK
// ORDER, session.repository.js). The decision is taken on the locked rows (account, token, session,
// roles as they are now), so two refreshes with the same token run one after the other: the first
// rotates it, the second finds it already replaced and that is reuse (db.md "Refresh rotation":
// the conditional UPDATE changed no row -> reuse, AUTH-BR-21), which ends the whole session.
//
// Time: `clock` (a function) or `now` for tests, cut to a whole second (DATETIME columns).

// users.status of an account that may sign in (USER_STATUSES in shared: 'active', 'disabled').
const ACTIVE_STATUS = 'active';
const SECOND = 1000;
// A real refresh token is a short JWT; anything much longer is refused before hashing.
const MAX_TOKEN_LENGTH = 2048;

const wholeSecond = (date) => new Date(Math.floor(date.getTime() / SECOND) * SECOND);
const ms = (date) => new Date(date).getTime();
const clockOf = ({ now, clock }) => clock ?? (now ? () => now : () => new Date());

const OUTCOME = Object.freeze({
  ROTATED: 'rotated',
  ENDED: 'ended',
  REUSED: 'reused',
  LOGGED_OUT: 'logged_out',
});
const ended = Object.freeze({ outcome: OUTCOME.ENDED });

/**
 * The cookie's token row and its account, as seen from this portal, before any write.
 * scope = signInScopeOf(portal): a school, or the platform (school null).
 * -> { tokenId, account, scope } | null (no or unknown cookie, account not of this portal).
 */
const findSessionOwner = async ({ portal, refreshToken }) => {
  const scope = signInScopeOf(portal);
  if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > MAX_TOKEN_LENGTH) {
    return null;
  }
  const owner = await repository.findRefreshTokenOwner(hashToken(refreshToken));
  if (!owner) return null;
  const account = await authRepository.findAccountById(owner.userId);
  if (!account || !belongsToPortal(scope, account)) return null;
  return { tokenId: owner.tokenId, account, scope };
};

const eventFor =
  ({ account, scope, context }) =>
  (eventType) => ({
    eventType,
    userId: account.id,
    schoolId: scope.schoolId,
    ip: context.ip,
    userAgent: context.userAgent,
  });

// The session of this token is over: revoked, or its 12 h / 30 day end has come (expiry is read
// from expires_at, never written as a revocation, db.md).
const sessionOver = ({ token, session }, at) =>
  Boolean(session.revokedAt) || ms(at) >= ms(session.expiresAt) || ms(at) >= ms(token.expiresAt);

const rowsMissing = ({ user, token, session }, scope) =>
  !user || !token || !session || !belongsToPortal(scope, user);

// A replaced token used again (AUTH-BR-21/36, review C1): `refresh_token_reused` is ALWAYS
// recorded, also when its session is already over. The session is revoked only while it is still
// active; a session that was revoked (logout, an earlier reuse) keeps its first reason, and one past
// its end is not revoked (expiry is not a revocation).
const reuse = (event, at, { active }) => ({
  ...(active ? { revoke: { reason: REVOKE_REASONS.REFRESH_TOKEN_REUSED, at } } : {}),
  events: [event(AUTH_EVENTS.REFRESH_TOKEN_REUSED)],
  outcome: OUTCOME.REUSED,
});

/**
 * POST /api/auth/refresh. refreshToken = the `refresh_token` cookie value (or undefined).
 * -> { body: { accessToken, user: Me }, refreshCookie: { token, keepLoggedIn, expiresAt } }:
 *    a new refresh token in the same session, with the session's own end (never moved) and its
 *    keepLoggedIn (persistent cookie only then). The old token is marked used and replaced.
 * Every failure is 401 SESSION_EXPIRED (the controller clears the cookie): no or unknown cookie,
 * another school's token, session revoked or past its end, account disabled or without a staff
 * role (AUTH-BR-23; on the platform: without super_admin), and a replaced token, which records
 * `refresh_token_reused` and revokes the whole session with that reason if it is still active
 * (AUTH-BR-21, see `reuse`).
 */
export const refreshSession = async ({ portal, refreshToken, context = {}, now, clock }) => {
  const found = await findSessionOwner({ portal, refreshToken });
  if (!found) throw new AppError('SESSION_EXPIRED');
  const { tokenId, account, scope } = found;
  const event = eventFor({ account, scope, context });
  const tick = clockOf({ now, clock });
  let result;

  const outcome = await repository.updateSignInSession(
    account.id,
    tokenId,
    async ({ user, token, session, roles, loadPermissions }) => {
      const at = wholeSecond(tick());
      if (rowsMissing({ user, token, session }, scope)) return ended;
      const over = sessionOver({ token, session }, at);
      if (token.usedAt) return reuse(event, at, { active: !over });
      if (over) return ended;
      if (user.status !== ACTIVE_STATUS || !mayUsePortal(scope, roles)) return ended;

      // Everything that can fail before anything is written (permissions, tokens).
      const permissions = await loadPermissions(roles);
      const accessToken = signAccessToken({
        userId: account.id,
        schoolId: scope.schoolId,
        roles,
        sessionId: session.id,
      });
      const refresh = signRefreshToken({
        userId: account.id,
        expiresAt: new Date(session.expiresAt),
      });
      result = {
        body: { accessToken, user: buildMe({ ...account, roles }, scope.school, permissions) },
        refreshCookie: {
          token: refresh.token,
          keepLoggedIn: Boolean(session.keepLoggedIn),
          expiresAt: refresh.expiresAt,
        },
      };
      return {
        rotate: {
          tokenHash: hashToken(refresh.token),
          jti: refresh.jti,
          expiresAt: refresh.expiresAt,
          at,
        },
        outcome: OUTCOME.ROTATED,
      };
    },
  );

  if (outcome !== OUTCOME.ROTATED) throw new AppError('SESSION_EXPIRED');
  return result;
};

/**
 * POST /api/auth/logout. Revokes only the cookie's sign-in session (`logout`, AUTH-BR-22) and
 * records the `logout` event; the account's other sessions (devices) stay signed in. Idempotent:
 * no or unknown cookie, another school's token (or the other kind of portal's), or a session
 * already over -> nothing written.
 * A replaced token is a second use of it, so reuse (db.md, see `reuse`): `refresh_token_reused`
 * is recorded instead, and an active session is revoked with that reason. Resolves undefined (204).
 */
export const logout = async ({ portal, refreshToken, context = {}, now, clock }) => {
  const found = await findSessionOwner({ portal, refreshToken });
  if (!found) return;
  const { tokenId, account, scope } = found;
  const event = eventFor({ account, scope, context });
  const tick = clockOf({ now, clock });

  await repository.updateSignInSession(account.id, tokenId, async ({ user, token, session }) => {
    const at = wholeSecond(tick());
    if (rowsMissing({ user, token, session }, scope)) return ended;
    const over = sessionOver({ token, session }, at);
    if (token.usedAt) return reuse(event, at, { active: !over });
    if (over) return ended;
    return {
      revoke: { reason: REVOKE_REASONS.LOGOUT, at },
      events: [event(AUTH_EVENTS.LOGOUT)],
      outcome: OUTCOME.LOGGED_OUT,
    };
  });
};
