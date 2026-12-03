import {
  hashToken,
  signAccessToken,
  signInSessionExpiresAt,
  signRefreshToken,
} from '../../utils/jwt.js';
import * as repository from './auth.repository.js';
import { invalidCredentialsError } from './credentials.service.js';

// The last step of every login: the password login of non-admin staff (auth.service.js login) and
// the two-step verification of admin roles (twoStep.service.js verifyTwoStep). Its own module so
// both services use it without importing each other.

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
 * Everything of a sign-in that can fail without writing anything (AUTH-TC-147): the permissions,
 * the refresh token and its session end (the access token is signed by record.onSessionCreated,
 * called by writeSignIn with the new session id). -> { record, result }:
 * record = the rows to write (repository.createSignIn / writeSignIn; the refresh token only as its
 * hash), result = { body, refreshCookie: { token, keepLoggedIn, expiresAt } } to answer once the
 * rows are committed. A caller inside an open transaction MUST pass loadPermissions and
 * findPreviousSession that read on that transaction (two-step verify); the defaults take their own
 * connection. loadPermissions is also replaceable for tests.
 */
// A real refresh token is a short JWT; a longer cookie value is ignored without hashing it.
const MAX_REFRESH_TOKEN_LENGTH = 2048;

// The sign-in session of the browser's current refresh cookie, if it belongs to this same account
// (review C4): that older session is ended by the new sign-in (writeSignIn `endSessionId`). A
// cookie of another account, or an unknown one, is left alone. -> session id | null
const previousSessionOf = async (previousRefreshToken, userId, findPreviousSession) => {
  if (
    typeof previousRefreshToken !== 'string' ||
    !previousRefreshToken ||
    previousRefreshToken.length > MAX_REFRESH_TOKEN_LENGTH
  ) {
    return null;
  }
  const owner = await findPreviousSession(hashToken(previousRefreshToken));
  return owner && owner.userId === userId ? owner.signInSessionId : null;
};

export const prepareSignIn = async ({
  user,
  school,
  keepLoggedIn,
  context = {},
  now = new Date(),
  loadPermissions = repository.findPermissionCodes,
  findPreviousSession = repository.findSessionOfRefreshToken,
  previousRefreshToken,
}) => {
  const permissions = await loadPermissions(user.roles);
  const endSessionId = await previousSessionOf(previousRefreshToken, user.id, findPreviousSession);
  const me = buildMe(user, school, permissions);
  const expiresAt = signInSessionExpiresAt({ keepLoggedIn, now });
  const refresh = signRefreshToken({ userId: user.id, expiresAt });
  // The access token names its sign-in session (sid, AUTH-006), whose id exists only once
  // writeSignIn has inserted it: writeSignIn calls onSessionCreated(id) inside its transaction, so
  // a failure there rolls the sign-in back (signing is synchronous, HS256).
  const body = { status: 'signed_in', accessToken: null, user: me };
  const onSessionCreated = (signInSessionId) => {
    body.accessToken = signAccessToken({
      userId: user.id,
      schoolId: user.schoolId ?? null,
      roles: user.roles,
      sessionId: signInSessionId,
    });
  };
  return {
    record: {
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
      endSessionId,
      now,
      onSessionCreated,
    },
    result: {
      body,
      refreshCookie: { token: refresh.token, keepLoggedIn, expiresAt: refresh.expiresAt },
    },
  };
};

/**
 * Creates the sign-in session and tokens (AUTH-BR-19, 20) for an account that passed every check
 * (the password login of non-admin staff). The two-step verification writes the same rows inside
 * its own locked transaction (twoStep.service.js). -> { body, refreshCookie }; the refresh token
 * goes only into the cookie, never into the body.
 */
// A programming-error guard (writeSignIn always calls onSessionCreated or throws): never answer a
// sign-in without its access token.
export const assertAccessToken = (result) => {
  if (typeof result?.body?.accessToken !== 'string' || !result.body.accessToken) {
    throw new Error('sign-in finished without an access token');
  }
  return result;
};

export const signIn = async (args) => {
  // Everything that can fail runs BEFORE createSignIn commits, so a failure never leaves a session,
  // refresh token and login_succeeded event behind without an answer (AUTH-TC-147).
  const { record, result } = await prepareSignIn(args);
  try {
    await repository.createSignIn(record);
  } catch (err) {
    // A reset committed between the password check and this sign-in (AUTH-007 review fix 1).
    if (err?.name === 'PasswordChangedError') throw invalidCredentialsError();
    throw err;
  }
  return assertAccessToken(result);
};
