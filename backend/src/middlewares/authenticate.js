import { ALL_ROLE_CODES, PERMISSION_CODES } from '@real-estate/shared';
import { findPermissionCodes, findSessionForAccess } from '../modules/auth/auth.repository.js';
import { resolvePortal as defaultResolvePortal } from '../modules/auth/portal.middleware.js';
import {
  PORTAL_KINDS,
  belongsToPortal,
  mayUsePortal,
  portalScopeOf,
} from '../modules/auth/portal.scope.js';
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
  // signAccessToken always writes schoolId (null for a super admin): a token without it is refused.
  if (!Object.hasOwn(payload, 'schoolId')) return null;
  const { schoolId } = payload;
  if (!isPositiveInteger(userId) || !isPositiveInteger(payload.sid)) return null;
  if (schoolId !== null && !isPositiveInteger(schoolId)) return null;
  return { userId, schoolId, sessionId: payload.sid };
};

/**
 * createAuthenticate(options) -> the authenticate middleware. Requires
 * "Authorization: Bearer <access token>" and sets
 *   req.user = { id, schoolId, roles, sessionId }
 * Every refusal is 401 UNAUTHORIZED (the frontend then tries one refresh):
 * - no, malformed, wrongly signed or expired token, or one without a session id (`sid`) or
 *   without the `schoolId` claim;
 * - the host's portal is not one of `portals`, or the token's school is not the host's
 *   (AUTH-BR-35): a school's token needs its own school's host, a super admin's token (schoolId
 *   null) needs the platform host, never the other way round;
 * - the sign-in session (one read by primary key, with the account and its roles) is unknown,
 *   of another account, revoked (logout, refresh token reuse, AUTH-BR-21/22) or past its end;
 * - the account is not of this portal, is disabled (AUTH-BR-06/22), or holds no role for this
 *   portal any more: a staff role on a school portal (AUTH-BR-22/23), super_admin on the platform.
 * `roles` are the account's roles as they are now, read in that same statement: they, not the
 * roles inside the token, are what authorize() and requirePermission() check, so a role given or
 * taken after the token was issued counts at once.
 * The portal comes from an earlier resolvePortal; if none ran, authenticate resolves it itself.
 * portals: the kinds of portal this route accepts. Default ['school'] (safe default, AUTH-009
 * review): a super admin token is refused on every route unless the route opts in with
 * authenticateAnyPortal (['school', 'platform']), as GET /api/auth/me does. A route that opts in
 * and serves school data adds requireSchoolUser.
 * options (tests): findSession(sessionId), resolvePortal, clock.
 */
export const createAuthenticate = ({
  portals = ['school'],
  findSession = findSessionForAccess,
  resolvePortal = defaultResolvePortal,
  clock = () => new Date(),
} = {}) => {
  const accepted = Array.isArray(portals) ? [...portals] : [];
  if (!accepted.length || accepted.some((kind) => !PORTAL_KINDS.includes(kind))) {
    throw new TypeError(`createAuthenticate: portals must be some of ${PORTAL_KINDS.join(', ')}`);
  }
  return async function authenticate(req, res, next) {
    const claims = readToken(req.get('authorization'));
    if (!claims) throw unauthorized();

    if (req.portal === undefined) await resolvePortal(req, res, noop);
    const scope = portalScopeOf(req.portal);
    if (!scope || !accepted.includes(scope.kind)) throw unauthorized();
    if (claims.schoolId !== scope.schoolId) throw unauthorized();

    const session = await findSession(claims.sessionId);
    if (!session || session.userId !== claims.userId) throw unauthorized();
    if (session.revokedAt) throw unauthorized();
    if (clock().getTime() >= new Date(session.expiresAt).getTime()) throw unauthorized();
    if (!belongsToPortal(scope, session) || session.status !== ACTIVE_STATUS) throw unauthorized();
    if (!mayUsePortal(scope, session.roles)) throw unauthorized();

    req.user = {
      id: claims.userId,
      schoolId: scope.schoolId,
      roles: [...session.roles],
      sessionId: claims.sessionId,
    };
    next();
  };
};

// School portals only (the default for every route of every module).
export const authenticate = createAuthenticate();

// School portals and the platform portal (opt-in per route; today only GET /api/auth/me).
export const authenticateAnyPortal = createAuthenticate({ portals: PORTAL_KINDS });

/**
 * requireSchoolUser: after authenticateAnyPortal, on a route that serves school data. Passes only
 * a school account (req.user.schoolId set); a super admin (schoolId null) gets 403 FORBIDDEN;
 * without req.user 401. Not needed after the plain (school-only) authenticate.
 */
export const requireSchoolUser = (req, _res, next) => {
  if (!req.user) throw unauthorized();
  if (req.user.schoolId == null) throw new AppError('FORBIDDEN');
  next();
};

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
