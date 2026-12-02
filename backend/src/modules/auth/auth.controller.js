import { REFRESH_COOKIE_NAME, refreshCookieOptions } from '../../utils/cookies.js';
import { sendSuccess } from '../../utils/response.js';
import * as authService from './auth.service.js';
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

const serviceArgs = (req) => ({
  portal: req.portal,
  body: req.validated.body,
  context: requestContext(req),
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
