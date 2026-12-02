import { ALL_ROLE_CODES, PERMISSION_CODES, STAFF_ROLE_CODES } from '@real-estate/shared';
import { findPermissionCodes, findSessionForAccess } from '../modules/auth/auth.repository.js';
import { resolvePortal as defaultResolvePortal } from '../modules/auth/portal.middleware.js';
import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/jwt.js';

// The authorization contract for every module (docs/modules/auth/README.md "Authorization contract
// for other modules", AUTH-006): authenticate, then authorize(...roles) and/or
// requirePermission(...permissions). The API is the real check; the frontend only hides pages.

// users.status of an account that may use the API (USER_STATUSES in shared).
const ACTIVE_STATUS = 'active';
// A real access token is a few hundred characters; anything much longer is refused unread.
const MAX_TOKEN_LENGTH = 4096;
const noop = () => {};

const unauthorized = () => new AppError('UNAUTHORIZED');
const isPositiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

// "Bearer <token>" -> the verified payload's { userId, schoolId, sessionId }, or null.
const readToken = (header) => {
  const parts = String(header ?? '').split(' ');
  // The scheme is case-insensitive (RFC 7235); a token without exp is refused by verifyAccessToken.
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) return null;
  if (parts[1].length > MAX_TOKEN_LENGTH) return null;
  let payload;
  try {
    payload = verifyAccessToken(parts[1]);
  } catch {
    return null; // malformed, wrong signature, expired, wrong algorithm
  }
  const userId = /^[1-9]\d*$/.test(String(payload.sub)) ? Number(payload.sub) : null;
  const schoolId = payload.schoolId ?? null;
  if (!isPositiveInteger(userId) || !isPositiveInteger(payload.sid)) return null;
  if (schoolId !== null && !isPositiveInteger(schoolId)) return null;
  return { userId, schoolId, sessionId: payload.sid };
};

/**
 * createAuthenticate(options) -> the authenticate middleware. Requires
 * "Authorization: Bearer <access token>" and sets
 *   req.user = { id, schoolId, roles, sessionId }
 * Every refusal is 401 UNAUTHORIZED (the frontend then tries one refresh):
 * - no, malformed, wrongly signed or expired token, or one without a session id (`sid`);
 * - the host is not a school portal, or the token's school is not the host's school (AUTH-BR-35;
 *   the platform portal, schoolId null, is added by AUTH-009);
 * - the sign-in session (one read by primary key, with the account and its roles) is unknown,
 *   of another account, revoked (logout, refresh token reuse, AUTH-BR-21/22) or past its end;
 * - the account is not of this school, is disabled (AUTH-BR-06/22), or holds no staff role any
 *   more (AUTH-BR-22/23).
 * `roles` are the account's roles as they are now, read in that same statement: they, not the
 * roles inside the token, are what authorize() and requirePermission() check, so a role given or
 * taken after the token was issued counts at once.
 * The portal comes from an earlier resolvePortal; if none ran, authenticate resolves it itself.
 * options (tests): findSession(sessionId), resolvePortal, clock.
 */
export const createAuthenticate = ({
  findSession = findSessionForAccess,
  resolvePortal = defaultResolvePortal,
  clock = () => new Date(),
} = {}) =>
  async function authenticate(req, res, next) {
    const claims = readToken(req.get('authorization'));
    if (!claims) throw unauthorized();

    if (req.portal === undefined) await resolvePortal(req, res, noop);
    const school = req.portal?.kind === 'school' ? req.portal.school : null;
    if (!school || claims.schoolId !== school.id) throw unauthorized();

    const session = await findSession(claims.sessionId);
    if (!session || session.userId !== claims.userId) throw unauthorized();
    if (session.revokedAt) throw unauthorized();
    if (clock().getTime() >= new Date(session.expiresAt).getTime()) throw unauthorized();
    if (session.schoolId !== school.id || session.status !== ACTIVE_STATUS) throw unauthorized();
    if (!session.roles.some((code) => STAFF_ROLE_CODES.includes(code))) throw unauthorized();

    req.user = {
      id: claims.userId,
      schoolId: school.id,
      roles: [...session.roles],
      sessionId: claims.sessionId,
    };
    next();
  };

export const authenticate = createAuthenticate();

const assertKnown = (codes, known, name) => {
  for (const code of codes) {
    if (!known.includes(code)) throw new TypeError(`${name}: unknown code "${code}"`);
  }
};

/**
 * authorize(...roleCodes): after authenticate. Passes when the account holds at least one of the
 * roles (ROLE_CODES.*); with no roles listed any signed-in account passes. Otherwise 403
 * FORBIDDEN; without req.user 401. An unknown role code throws when the route is built.
 */
export const authorize = (...roles) => {
  assertKnown(roles, ALL_ROLE_CODES, 'authorize');
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (roles.length && !req.user.roles.some((role) => roles.includes(role))) {
      return next(new AppError('FORBIDDEN'));
    }
    return next();
  };
};

/**
 * createRequirePermission({ loadPermissions }) -> requirePermission(...permissionCodes): after
 * authenticate. Reads the permissions of the account's roles from role_permissions (once per
 * request, kept in req.user.permissions) and passes only when the account holds EVERY listed
 * permission (PERMISSIONS.*). Otherwise 403 FORBIDDEN; without req.user 401. No code, or an
 * unknown one, throws when the route is built.
 */
export const createRequirePermission =
  ({ loadPermissions = findPermissionCodes } = {}) =>
  (...permissions) => {
    if (!permissions.length) throw new TypeError('requirePermission: list at least one permission');
    assertKnown(permissions, PERMISSION_CODES, 'requirePermission');
    return async function requirePermission(req, _res, next) {
      if (!req.user) throw unauthorized();
      if (!Array.isArray(req.user.permissions)) {
        req.user.permissions = await loadPermissions(req.user.roles);
      }
      if (!permissions.every((code) => req.user.permissions.includes(code))) {
        throw new AppError('FORBIDDEN');
      }
      next();
    };
  };

export const requirePermission = createRequirePermission();
