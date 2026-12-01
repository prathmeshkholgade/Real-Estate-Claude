import { REFRESH_COOKIE_NAME, refreshCookieOptions } from '../../utils/cookies.js';
import { sendSuccess } from '../../utils/response.js';
import * as authService from './auth.service.js';

// What the security log stores about the request (AUTH-BR-36): IP (req.ip follows TRUST_PROXY)
// and the browser's user agent.
const requestContext = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') ?? null });

// POST /api/auth/login
export const login = async (req, res) => {
  const { body, refreshCookie } = await authService.login({
    portal: req.portal,
    body: req.validated.body,
    context: requestContext(req),
  });
  if (refreshCookie) {
    const { token, keepLoggedIn, expiresAt } = refreshCookie;
    res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions({ keepLoggedIn, expiresAt }));
  }
  sendSuccess(res, body);
};
