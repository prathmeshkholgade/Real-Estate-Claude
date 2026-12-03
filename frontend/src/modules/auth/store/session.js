import { authApi } from '../api/authApi.js';
import { isSessionExpired } from '../../../services/api/baseApi.js';
import {
  RESTORE_STATUS,
  selectAccessToken,
  selectRestoreStatus,
  sessionRestoreFailed,
  sessionRestoreSettled,
  sessionRestoreStarted,
} from './authSlice.js';
import { hasPendingLogout } from './pendingLogout.js';

// The public auth pages: the startup restore is skipped there (a person opens them to sign in, and
// every refresh counts against the per-IP auth rate limit, AUTH-BR-37). The routes are in
// app/routes.jsx; later public pages (forgot / reset password, invitation) are added here.
export const PUBLIC_AUTH_PAGES = Object.freeze(['/login', '/login/verify']);

export const LOGIN_PAGE = '/login';

// Waits before each retry of a startup restore that failed without 401 SESSION_EXPIRED (429, 5xx,
// 404, network, timeout): 1 s, 2 s, 4 s, 8 s, then it gives up (restoreStatus 'failed').
export const RESTORE_RETRY_DELAYS_MS = Object.freeze([1000, 2000, 4000, 8000]);

/**
 * Runs when the app starts (AUTH-005, AUTH-006 review); main.jsx renders once the FIRST attempt
 * has settled, and every attempt settles (the lock wait and the request are bounded, baseApi
 * REFRESH_LOCK_TIMEOUTS). auth.restoreStatus tells ProtectedRoute what to do meanwhile.
 * - A logout that did not reach the server (pendingLogout flag): POST /api/auth/logout again
 *   under the lock INSTEAD of a refresh, on every page; the flag is cleared only on 204. The
 *   session is never restored then (no retry).
 * - Otherwise POST /api/auth/refresh (the tab's shared refresh, under the cross-tab lock):
 *   200 -> token and user in memory ('idle'); 401 SESSION_EXPIRED (also: no cookie) -> signed
 *   out ('idle', ProtectedRoute opens /login). Only that answer signs out (developer rule,
 *   2026-12-02): any other failure keeps 'pending' and is tried again after
 *   retryDelaysMs[n]; once they are used up, 'failed' (ProtectedRoute opens /login, which
 *   tries once more, useRestoreAfterFailedStart). A retry stops when a token arrived meanwhile
 *   or the status is no longer 'pending' (a logout, a sign-in).
 * Skipped on the public auth pages and when the store already holds a token.
 * Never throws.
 */
export const restoreSession = async (
  store,
  { pathname = '/', retryDelaysMs = RESTORE_RETRY_DELAYS_MS } = {},
) => {
  if (hasPendingLogout()) {
    store.dispatch(sessionRestoreStarted());
    try {
      await settle(store.dispatch(authApi.endpoints.logout.initiate()));
    } finally {
      store.dispatch(sessionRestoreSettled());
    }
    return;
  }
  if (PUBLIC_AUTH_PAGES.includes(pathname) || selectAccessToken(store.getState())) return;
  store.dispatch(sessionRestoreStarted());
  await attemptRestore(store, retryDelaysMs, 0);
};

const attemptRestore = async (store, retryDelaysMs, attempt) => {
  const outcome = await refreshOnce(store);
  if (outcome !== REFRESH_OUTCOME.FAILED || selectAccessToken(store.getState())) {
    store.dispatch(sessionRestoreSettled());
    return;
  }
  if (attempt >= retryDelaysMs.length) {
    store.dispatch(sessionRestoreFailed());
    return;
  }
  setTimeout(() => {
    const state = store.getState();
    if (selectRestoreStatus(state) !== RESTORE_STATUS.PENDING) return;
    if (selectAccessToken(state)) {
      store.dispatch(sessionRestoreSettled());
      return;
    }
    attemptRestore(store, retryDelaysMs, attempt + 1);
  }, retryDelaysMs[attempt]);
};

export const REFRESH_OUTCOME = Object.freeze({
  RESTORED: 'restored',
  SIGNED_OUT: 'signed_out',
  FAILED: 'failed',
});

/**
 * One POST /api/auth/refresh through the authApi endpoint (which stores the token, or signs out
 * on 401 SESSION_EXPIRED). -> REFRESH_OUTCOME. Never throws.
 */
export const refreshOnce = async (store) => {
  const request = store.dispatch(authApi.endpoints.refresh.initiate());
  try {
    const data = await request.unwrap();
    return data?.accessToken ? REFRESH_OUTCOME.RESTORED : REFRESH_OUTCOME.FAILED;
  } catch (failure) {
    return isSessionExpired({ error: failure })
      ? REFRESH_OUTCOME.SIGNED_OUT
      : REFRESH_OUTCOME.FAILED;
  } finally {
    request.reset();
  }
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
