import {
  STAFF_ROLE_CODES,
  TWO_STEP_ROLE_CODES,
  USER_STATUSES,
  authMessages,
  formatMessage,
} from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import * as repository from './auth.repository.js';
import { verifyCredentials } from './credentials.service.js';
import { buildMe as buildMeOf, signIn } from './signIn.service.js';
import { startTwoStep } from './twoStep.service.js';

// maskMobile, buildMe and signIn live in signIn.service.js (shared with the two-step verification).
export { buildMe, maskMobile, signIn } from './signIn.service.js';

const [ACTIVE] = USER_STATUSES;

const hasAnyRole = (user, codes) => user.roles.some((code) => codes.includes(code));

/**
 * POST /api/auth/login on a school portal (AUTH-002). portal = req.portal (a school, checked by
 * requireSchoolPortal; AUTH-009 adds the platform portal), body = the loginSchema value.
 * -> { body, refreshCookie? }. Refusals come only after the right password (AUTH-BR-05/06/13),
 * in this order: disabled, no staff role, admin role without a mobile. Each records its event.
 */
export const login = async ({ portal, body, context = {}, previousRefreshToken }) => {
  if (portal?.kind !== 'school' || !portal.school) throw new AppError('SCHOOL_NOT_FOUND');
  const { school } = portal;
  const { identifier, password, keepLoggedIn = false } = body;

  const user = await verifyCredentials({ portal, identifier, password, context });

  const refuse = async (eventType, error) => {
    await repository.recordAuthEvent({
      eventType,
      userId: user.id,
      schoolId: school.id,
      ip: context.ip,
      userAgent: context.userAgent,
    });
    throw error;
  };

  if (user.status !== ACTIVE) {
    return refuse('login_refused_disabled', new AppError('ACCOUNT_DISABLED'));
  }
  if (!hasAnyRole(user, STAFF_ROLE_CODES)) {
    return refuse(
      'login_refused_not_staff',
      new AppError('NOT_STAFF', {
        message: formatMessage(authMessages.errors.notStaff, { schoolShortName: school.shortName }),
      }),
    );
  }
  const needsTwoStep = hasAnyRole(user, TWO_STEP_ROLE_CODES);
  if (needsTwoStep && !user.mobile) {
    return refuse('login_refused_no_mobile', new AppError('NO_MOBILE'));
  }
  // AUTH-004: the two-step attempt (login_challenges row, SMS code, challengeToken).
  if (needsTwoStep) return startTwoStep({ user, school, keepLoggedIn, context });

  return signIn({ user, school, keepLoggedIn, context, previousRefreshToken });
};

/**
 * GET /api/auth/me (AUTH-006). user = req.user from authenticate (roles as they are now), school =
 * the portal's school (authenticate checked it is the account's). -> Me (README "Me"): never a
 * password hash, token or the full mobile. An account deleted since authenticate -> 401.
 */
export const getMe = async ({ user, school }) => {
  const account = await repository.findAccountById(user.id);
  if (!account || account.schoolId !== school.id) throw new AppError('UNAUTHORIZED');
  const permissions = await repository.findPermissionCodes(user.roles);
  return buildMeOf({ ...account, roles: user.roles }, school, permissions);
};
