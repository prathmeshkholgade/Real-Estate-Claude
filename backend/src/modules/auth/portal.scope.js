import { ROLE_CODES, STAFF_ROLE_CODES, TWO_STEP_ROLE_CODES } from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';

// Who may sign in where (DEC-002, AUTH-BR-01/05, AUTH-009), shared by the sign-in services
// (login, two-step, refresh, logout, /me) and authenticate:
//   a school portal     -> accounts of that school (users.school_id = the school) holding a
//                          staff role;
//   the platform portal -> platform accounts (users.school_id NULL) holding super_admin.
// An account is only ever valid on its own portal: a school session never works on the platform
// host and a super admin session never on a school host.

// The two kinds of portal an account can sign in on (authenticate's `portals` option).
export const PORTAL_KINDS = Object.freeze(['school', 'platform']);

/**
 * portalScopeOf(portal) -> { kind: 'school', school, schoolId } | { kind: 'platform', school: null,
 * schoolId: null } | null (any other host: unknown, inactive, none). The ONE place that turns
 * req.portal into a sign-in scope: requireSignInPortal, the sign-in services and authenticate all
 * derive from it. `schoolId` is what users.school_id and auth_events.school_id must equal.
 */
export const portalScopeOf = (portal) => {
  if (portal?.kind === 'school' && portal.school) {
    return { kind: 'school', school: portal.school, schoolId: portal.school.id };
  }
  if (portal?.kind === 'platform') return { kind: 'platform', school: null, schoolId: null };
  return null;
};

// portalScopeOf, or 404 SCHOOL_NOT_FOUND for any other host (the sign-in routes and services).
export const signInScopeOf = (portal) => {
  const scope = portalScopeOf(portal);
  if (!scope) throw new AppError('SCHOOL_NOT_FOUND');
  return scope;
};

const hasAnyRole = (roles, codes) => roles.some((code) => codes.includes(code));

// Whether an account of this portal with these roles (as they are now) may hold a session here.
export const mayUsePortal = (scope, roles) =>
  scope.kind === 'platform'
    ? roles.includes(ROLE_CODES.SUPER_ADMIN)
    : hasAnyRole(roles, STAFF_ROLE_CODES);

// Whether an account of this portal with these roles may finish (or keep) a two-step attempt.
export const mayPassTwoStep = (scope, roles) =>
  mayUsePortal(scope, roles) && hasAnyRole(roles, TWO_STEP_ROLE_CODES);

// Whether an account row belongs to this portal (school_id NULL on the platform).
export const belongsToPortal = (scope, account) => (account?.schoolId ?? null) === scope.schoolId;
