import { env } from '../config/env.js';

export const REFRESH_COOKIE_NAME = 'refresh_token';

// res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions({ keepLoggedIn, expiresAt }))
// AUTH-BR-20: with "Keep me logged in" the cookie lasts until the sign-in session's expiresAt;
// without it the cookie has no Expires, so the browser drops it when it closes (the session itself
// still ends after 12 hours on the server). Host-only (no Domain attribute), so one school's cookie
// is never sent to another school's subdomain (db.md "Rules for services").
export const refreshCookieOptions = ({ keepLoggedIn = false, expiresAt } = {}) => {
  if (keepLoggedIn && !(expiresAt instanceof Date)) {
    throw new TypeError('refreshCookieOptions: keepLoggedIn needs expiresAt');
  }
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/api/auth',
    ...(keepLoggedIn ? { expires: expiresAt } : {}),
  };
};

// res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions()) (same path/sameSite/secure, no expiry)
export const clearRefreshCookieOptions = () => refreshCookieOptions();
