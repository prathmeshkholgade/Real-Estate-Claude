import { authApi } from '../api/authApi.js';
import { selectAccessToken } from './authSlice.js';
import { hasPendingLogout } from './pendingLogout.js';

// The public auth pages: the startup restore is skipped there (a person opens them to sign in, and
// every refresh counts against the per-IP auth rate limit, AUTH-BR-37). The routes are in
// app/routes.jsx; later public pages (forgot / reset password, invitation) are added here.
export const PUBLIC_AUTH_PAGES = Object.freeze(['/login', '/login/verify']);

export const LOGIN_PAGE = '/login';

/**
 * Runs when the app starts (AUTH-005); the app renders nothing until it settles (main.jsx), and it
 * always settles (the lock wait and the request are bounded, baseApi REFRESH_LOCK_TIMEOUTS).
 * - A logout that did not reach the server (pendingLogout flag): POST /api/auth/logout again
 *   under the lock INSTEAD of a refresh, on every page; the flag is cleared only on 204. The
 *   session is never restored then.
 * - Otherwise one POST /api/auth/refresh (the tab's shared refresh, under the cross-tab lock):
 *   200 -> token and user in memory; 401 SESSION_EXPIRED -> signed out; any other failure ->
 *   not restored (nothing changed; the next load tries again). Nothing was signed in yet, so the
 *   page itself decides what to show (route protection is AUTH-006). Skipped on the public auth
 *   pages and when the store already holds a token.
 * Never throws.
 */
export const restoreSession = async (store, { pathname = '/' } = {}) => {
  if (hasPendingLogout()) {
    await settle(store.dispatch(authApi.endpoints.logout.initiate()));
    return;
  }
  if (PUBLIC_AUTH_PAGES.includes(pathname) || selectAccessToken(store.getState())) return;
  await settle(store.dispatch(authApi.endpoints.refresh.initiate()));
};

const settle = async (request) => {
  try {
    await request.unwrap();
  } catch {
    // The endpoint already applied the outcome (see above).
  } finally {
    request.reset();
  }
};

/**
 * Calls onEnded(LOGIN_PAGE) whenever the access token goes from set to empty: a failed
 * refresh-on-401 (baseApi) or a logout. Returns the unsubscribe function.
 */
export const watchSessionEnd = (store, onEnded) => {
  let previous = selectAccessToken(store.getState());
  return store.subscribe(() => {
    const current = selectAccessToken(store.getState());
    if (previous && !current) onEnded(LOGIN_PAGE);
    previous = current;
  });
};
