import {
  STAFF_ROLE_CODES,
  TWO_STEP_ROLE_CODES,
  USER_STATUSES,
  authMessages,
  formatMessage,
} from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import {
  hashToken,
  signAccessToken,
  signInSessionExpiresAt,
  signRefreshToken,
} from '../../utils/jwt.js';
import * as repository from './auth.repository.js';
import { verifyCredentials } from './credentials.service.js';

const [ACTIVE] = USER_STATUSES;

// "+919845012345" -> "+91 98450 ••••5" (AUTH-BR-18, Figma AD-LOG-02). Never the full number.
export const maskMobile = (mobile) => {
  if (!mobile) return null;
  const match = /^\+91(\d{10})$/.exec(mobile);
  if (!match) return `••••${String(mobile).slice(-1)}`;
  const digits = match[1];
  return `+91 ${digits.slice(0, 5)} ••••${digits.slice(-1)}`;
};

/**
 * The signed-in account as the API shows it (README "Me"): never a password hash, token or the
 * full mobile. `school` is the portal's school row (null for a super admin).
 */
export const buildMe = (user, school, permissions) => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email ?? null,
  staffId: user.staffId ?? null,
  mobileMasked: maskMobile(user.mobile),
  schoolId: user.schoolId ?? null,
  roles: user.roles,
  permissions,
  school: school
    ? {
        id: school.id,
        slug: school.slug,
        name: school.name,
        shortName: school.shortName,
        timeZone: school.timeZone,
      }
    : null,
});

/**
 * Creates the sign-in session and tokens (AUTH-BR-19, 20) for an account that passed every check.
 * Reused by AUTH-004 after the right code. -> { body, refreshCookie: { token, keepLoggedIn,
 * expiresAt } }; the refresh token goes only into the cookie, never into the body.
 */
export const signIn = async ({ user, school, keepLoggedIn, context = {}, now = new Date() }) => {
  // Everything that can fail runs BEFORE createSignIn commits, so a failure never leaves a session,
  // refresh token and login_succeeded event behind without an answer (AUTH-TC-147).
  const permissions = await repository.findPermissionCodes(user.roles);
  const me = buildMe(user, school, permissions);
  const accessToken = signAccessToken({
    userId: user.id,
    schoolId: user.schoolId ?? null,
    roles: user.roles,
  });
  const expiresAt = signInSessionExpiresAt({ keepLoggedIn, now });
  const refresh = signRefreshToken({ userId: user.id, expiresAt });
  await repository.createSignIn({
    user,
    schoolId: school?.id ?? null,
    keepLoggedIn,
    expiresAt: refresh.expiresAt,
    ip: context.ip,
    userAgent: context.userAgent,
    refresh: {
      tokenHash: hashToken(refresh.token),
      jti: refresh.jti,
      expiresAt: refresh.expiresAt,
    },
    now,
  });
  return {
    body: { status: 'signed_in', accessToken, user: me },
    refreshCookie: { token: refresh.token, keepLoggedIn, expiresAt: refresh.expiresAt },
  };
};

/**
 * The two-step decision point (AUTH-BR-12): an admin-role account is never signed in by its
 * password alone, so no sign-in session, token or cookie is created here.
 *
 * TEMPORARY until AUTH-004 (documented in the AUTH-002 ticket and STATUS.md): AUTH-004 replaces
 * this function's body with the real attempt (login_challenges row, SMS code, challengeToken,
 * codeExpiresAt, resendAvailableAt, triesLeft, the `two_step_code_sent` event). Until then it
 * answers only the parts of the contract's two_step_required body that need no attempt.
 */
export const startTwoStep = async ({ user }) => ({
  body: {
    status: 'two_step_required',
    fullName: user.fullName,
    mobileMasked: maskMobile(user.mobile),
  },
});

const hasAnyRole = (user, codes) => user.roles.some((code) => codes.includes(code));

/**
 * POST /api/auth/login on a school portal (AUTH-002). portal = req.portal (a school, checked by
 * requireSchoolPortal; AUTH-009 adds the platform portal), body = the loginSchema value.
 * -> { body, refreshCookie? }. Refusals come only after the right password (AUTH-BR-05/06/13),
 * in this order: disabled, no staff role, admin role without a mobile. Each records its event.
 */
export const login = async ({ portal, body, context = {} }) => {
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
  if (needsTwoStep) return startTwoStep({ user, school, keepLoggedIn, context });

  return signIn({ user, school, keepLoggedIn, context });
};
