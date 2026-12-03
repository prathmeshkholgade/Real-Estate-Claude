import {
  AUTH_EVENTS,
  TWO_STEP_ROLE_CODES,
  USER_STATUSES,
  authMessages,
  formatMessage,
} from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import * as repository from './auth.repository.js';
import { verifyCredentials } from './credentials.service.js';
import { mayUsePortal, signInScopeOf } from './portal.scope.js';
import { buildMe as buildMeOf, signIn } from './signIn.service.js';
import { startTwoStep } from './twoStep.service.js';

// maskMobile, buildMe and signIn live in signIn.service.js (shared with the two-step verification).
export { buildMe, maskMobile, signIn } from './signIn.service.js';

const [ACTIVE] = USER_STATUSES;

const hasAnyRole = (user, codes) => user.roles.some((code) => codes.includes(code));

/**
 * POST /api/auth/login (AUTH-002, AUTH-009). portal = req.portal (a school or the platform,
 * checked by requireSignInPortal), body = the loginSchema value. -> { body, refreshCookie? }.
 * Refusals come only after the right password (AUTH-BR-05/06/13), in this order: disabled, no
 * staff role (school portal), admin role without a mobile. Each records its event (school NULL on
 * the platform).
 * - School portal: no staff role -> 403 NOT_STAFF (names the school); admin roles get the
 *   two-step, other staff are signed in.
 * - Platform portal: only platform accounts are found (school_key 0), and verifyCredentials
 *   already answered a platform account without super_admin like a wrong password (counted,
 *   AUTH-009 review fix 3); the super admin ALWAYS gets the two-step (BR-LOG-03).
 */
export const login = async ({ portal, body, context = {}, previousRefreshToken }) => {
  const scope = signInScopeOf(portal);
  const { school } = scope;
  const { identifier, password, keepLoggedIn = false } = body;

  const user = await verifyCredentials({ portal, identifier, password, context });

  const refuse = async (eventType, error) => {
    await repository.recordAuthEvent({
      eventType,
      userId: user.id,
      schoolId: scope.schoolId,
      ip: context.ip,
      userAgent: context.userAgent,
    });
    throw error;
  };

  if (user.status !== ACTIVE) {
    return refuse(AUTH_EVENTS.LOGIN_REFUSED_DISABLED, new AppError('ACCOUNT_DISABLED'));
  }
  if (scope.kind === 'school' && !mayUsePortal(scope, user.roles)) {
    return refuse(
      AUTH_EVENTS.LOGIN_REFUSED_NOT_STAFF,
      new AppError('NOT_STAFF', {
        message: formatMessage(authMessages.errors.notStaff, { schoolShortName: school.shortName }),
      }),
    );
  }
  const needsTwoStep = scope.kind === 'platform' || hasAnyRole(user, TWO_STEP_ROLE_CODES);
  if (needsTwoStep && !user.mobile) {
    return refuse(AUTH_EVENTS.LOGIN_REFUSED_NO_MOBILE, new AppError('NO_MOBILE'));
  }
  // AUTH-004: the two-step attempt (login_challenges row, SMS code, challengeToken).
  if (needsTwoStep) return startTwoStep({ user, school, keepLoggedIn, context });

  return signIn({ user, school, keepLoggedIn, context, previousRefreshToken });
};

/**
 * GET /api/auth/me (AUTH-006). user = req.user from authenticate (roles as they are now), school =
 * the portal's school (authenticate checked it is the account's), null on the platform portal (a
 * super admin, AUTH-009). -> Me (README "Me"): never a password hash, token or the full mobile;
 * `school` null for the super admin. An account deleted since authenticate, or not of this
 * portal -> 401.
 */
export const getMe = async ({ user, school = null }) => {
  const account = await repository.findAccountById(user.id);
  if (!account || (account.schoolId ?? null) !== (school?.id ?? null)) {
    throw new AppError('UNAUTHORIZED');
  }
  const permissions = await repository.findPermissionCodes(user.roles);
  return buildMeOf({ ...account, roles: user.roles }, school, permissions);
};
