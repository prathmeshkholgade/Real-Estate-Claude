import { env } from '../config/env.js';

export const REFRESH_COOKIE_NAME = 'refresh_token';

// res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions(expiresAt))
export const refreshCookieOptions = (expiresAt) => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api/auth',
  ...(expiresAt ? { expires: expiresAt } : {}),
});

// res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions()) (same path/sameSite/secure, no expiry)
export const clearRefreshCookieOptions = () => refreshCookieOptions();
