import { AppError } from '../../utils/AppError.js';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookieOptions,
  refreshCookieOptions,
} from '../../utils/cookies.js';
import { sendSuccess } from '../../utils/response.js';
import * as authService from './auth.service.js';
import * as invitationService from './invitation.service.js';
import * as passwordResetService from './passwordReset.service.js';
import * as sessionService from './session.service.js';
import * as twoStepService from './twoStep.service.js';

// What the security log stores about the request (AUTH-BR-36): IP (req.ip follows TRUST_PROXY)
// and the browser's user agent.
const requestContext = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') ?? null });

const sendSignInResult = (res, { body, refreshCookie }) => {
  if (refreshCookie) {
    const { token, keepLoggedIn, expiresAt } = refreshCookie;
    res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions({ keepLoggedIn, expiresAt }));
  }
  sendSuccess(res, body);
};

// previousRefreshToken: the browser's current refresh cookie, if any. A new sign-in of the SAME
// account ends that older session of this browser (review C4, signIn.service.js prepareSignIn).
const serviceArgs = (req) => ({
  portal: req.portal,
  body: req.validated.body,
  context: requestContext(req),
  previousRefreshToken: req.cookies?.[REFRESH_COOKIE_NAME],
});

// POST /api/auth/login
export const login = async (req, res) => {
  sendSignInResult(res, await authService.login(serviceArgs(req)));
};

// POST /api/auth/two-step/verify (AUTH-004)
export const verifyTwoStep = async (req, res) => {
  sendSignInResult(res, await twoStepService.verifyTwoStep(serviceArgs(req)));
};

// POST /api/auth/two-step/resend (AUTH-004)
export const resendTwoStep = async (req, res) => {
  const { body } = await twoStepService.resendTwoStep(serviceArgs(req));
  sendSuccess(res, body);
};

// POST /api/auth/password/forgot (AUTH-007): always the same generic answer.
export const forgotPassword = async (req, res) => {
  const { body } = await passwordResetService.forgotPassword({
    portal: req.portal,
    body: req.validated.body,
    context: requestContext(req),
  });
  sendSuccess(res, body);
};

// POST /api/auth/password/reset (AUTH-007): no auto-login, no cookie.
export const resetPassword = async (req, res) => {
  const { body } = await passwordResetService.resetPassword({
    portal: req.portal,
    body: req.validated.body,
    context: requestContext(req),
  });
  sendSuccess(res, body);
};

// POST /api/auth/invitation/accept (AUTH-008): the first password; no auto-login, no cookie.
export const acceptInvitation = async (req, res) => {
  const { body } = await invitationService.acceptInvitation({
    portal: req.portal,
    body: req.validated.body,
    context: requestContext(req),
  });
  sendSuccess(res, body);
};

// The refresh token comes only from the httpOnly cookie (never the body) and is never logged:
// pino redacts the Cookie and Set-Cookie headers (utils/logger.js).
const refreshTokenOf = (req) => req.cookies?.[REFRESH_COOKIE_NAME];
const clearRefreshCookie = (res) =>
  res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());

// POST /api/auth/refresh (AUTH-005): { accessToken, user } + the rotated cookie. Every refusal is
// 401 SESSION_EXPIRED and clears the cookie; any other error (a 500) keeps it, so a retry can work.
export const refresh = async (req, res) => {
  let result;
  try {
    result = await sessionService.refreshSession({
      portal: req.portal,
      refreshToken: refreshTokenOf(req),
      context: requestContext(req),
    });
  } catch (err) {
    if (err instanceof AppError && err.code === 'SESSION_EXPIRED') clearRefreshCookie(res);
    throw err;
  }
  sendSignInResult(res, result);
};

// POST /api/auth/logout (AUTH-005): revokes this sign-in session only, clears the cookie, 204.
export const logout = async (req, res) => {
  await sessionService.logout({
    portal: req.portal,
    refreshToken: refreshTokenOf(req),
    context: requestContext(req),
  });
  clearRefreshCookie(res);
  res.status(204).end();
};

// GET /api/auth/me (AUTH-006): after authenticate (which resolved the portal and checked that the
// token's school is the host's).
export const me = async (req, res) => {
  sendSuccess(res, await authService.getMe({ user: req.user, school: req.portal.school }));
};
