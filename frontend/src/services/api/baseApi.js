import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { ERROR_CODES } from '@real-estate/shared';
import { env } from '../../config/env.js';
import { credentialsSet, loggedOut } from '../../modules/auth/store/authSlice.js';

// Refresh contract (implemented by the auth module):
// POST /api/auth/refresh (refresh cookie) -> 200 { success, data: { accessToken, user } }
export const REFRESH_PATH = '/auth/refresh';

// Routes whose 401 is an answer to the person (wrong password, wrong code, ended link...), not an
// expired access token: a 401 from them is returned as it is, never followed by a refresh.
// The public auth routes of docs/modules/auth/README.md "Endpoints", plus refresh itself. This is
// the second guard; the first is that only requests sent with an access token are refreshed.
export const NO_REFRESH_PATHS = Object.freeze([
  REFRESH_PATH,
  '/auth/login',
  '/auth/logout',
  '/auth/two-step/verify',
  '/auth/two-step/resend',
  '/auth/password/forgot',
  '/auth/password/reset',
  '/auth/invitation/accept',
]);

const rawBaseQuery = fetchBaseQuery({
  baseUrl: env.apiBaseUrl,
  credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const token = getState().auth?.accessToken;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

// Every request that sends the refresh cookie (refresh, logout) runs under this Web Lock, so two
// tabs of one browser never send the same cookie at once: the backend rotates the cookie on every
// refresh and treats a second use of a replaced token as theft (it ends the sign-in session).
// The lock is held until the answer (and its new Set-Cookie) has arrived, so the next tab in line
// sends the rotated cookie. A tab that waited for another tab's refresh still refreshes itself:
// its access token is not the other tab's, and its cookie is now the rotated one.
// Without the Web Locks API the task runs directly and only the per-tab shared refresh below
// holds: older browsers, jsdom, and any page not served over HTTPS (the API exists only in secure
// contexts; http://localhost counts as secure). Production must be served over HTTPS.
export const REFRESH_LOCK_NAME = 'auth-refresh';

// Bounds, so a hung request or a lock held by a stuck tab never blocks this tab for good: waiting
// for the lock gives up after LOCK_WAIT_MS (the request is then not sent at all), and a request sent
// under the lock is aborted after REQUEST_MS (fetchBaseQuery's TIMEOUT_ERROR).
export const REFRESH_LOCK_TIMEOUTS = Object.freeze({ lockWaitMs: 10_000, requestMs: 10_000 });

// The result a task gets when the lock was not granted in time (RTK Query error shape).
export const LOCK_TIMEOUT_ERROR = Object.freeze({
  status: 'TIMEOUT_ERROR',
  error: 'auth-refresh lock not granted in time',
});

/**
 * Runs task() while holding the cross-tab lock and returns its result. When the lock is not granted
 * within lockWaitMs the task never runs and { error: LOCK_TIMEOUT_ERROR } is returned.
 */
export const withRefreshLock = (task, { lockWaitMs = REFRESH_LOCK_TIMEOUTS.lockWaitMs } = {}) => {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request !== 'function') return Promise.resolve().then(task);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), lockWaitMs);
  return locks
    .request(REFRESH_LOCK_NAME, { signal: controller.signal }, () => {
      clearTimeout(timer);
      return task();
    })
    .catch((error) => {
      clearTimeout(timer);
      if (error?.name === 'AbortError') return { error: LOCK_TIMEOUT_ERROR };
      throw error;
    });
};

/** Sends a request that carries the refresh cookie (logout) under the lock, with the timeouts. */
export const sendWithRefreshLock = (args, api, extraOptions) =>
  withRefreshLock(() =>
    rawBaseQuery({ timeout: REFRESH_LOCK_TIMEOUTS.requestMs, ...args }, api, extraOptions),
  );

// One refresh in flight per tab, shared by every request that got a 401 (and the startup restore).
// The promise is stored synchronously, so callers in the same tick share it.
let refreshPromise = null;

/**
 * POST /api/auth/refresh once per tab at a time, under the cross-tab lock and the timeouts. Never
 * retried: the caller gets the raw RTK Query result ({ data } or { error }). Always settles.
 */
export const refreshSession = (api, extraOptions) => {
  refreshPromise ??= sendWithRefreshLock(
    { url: REFRESH_PATH, method: 'POST' },
    api,
    extraOptions,
  ).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
};

/**
 * True only for the refresh answer that means the sign-in session is over: 401 SESSION_EXPIRED
 * (developer, 2026-12-02). Any other failure (429, 5xx, 404, network, timeout) keeps the state.
 */
export const isSessionExpired = (result) =>
  result?.error?.status === 401 &&
  result.error.data?.error?.code === ERROR_CODES.SESSION_EXPIRED.code;

const urlOf = (args) => (typeof args === 'string' ? args : args.url);
const pathOf = (args) => urlOf(args).split('?')[0];

// Refresh-on-401 rule (docs/modules/auth/README.md, after "Error codes"): only a request that was
// SENT WITH an access token is refreshed and retried. The token is read from the state at send
// time (as prepareHeaders does), so a token stored while the request runs does not count. A
// tokenless request's 401 is an answer, not an expired token. NO_REFRESH_PATHS is a second guard:
// the public auth routes (and refresh itself) are never refreshed, even when a token was sent.
export const baseQueryWithReauth = async (args, api, extraOptions) => {
  const sentWithToken = Boolean(api.getState().auth?.accessToken);
  let result = await rawBaseQuery(args, api, extraOptions);
  if (result.error?.status !== 401 || !sentWithToken || NO_REFRESH_PATHS.includes(pathOf(args))) {
    return result;
  }

  // The refresh is never tried again for this request. Only 401 SESSION_EXPIRED signs the tab out
  // (the auth state is cleared and the app opens /login, watchSessionEnd); any other failure keeps
  // the state and returns the request's own 401.
  const refresh = await refreshSession(api, extraOptions);
  const accessToken = refresh.data?.data?.accessToken;
  if (!accessToken) {
    if (isSessionExpired(refresh)) api.dispatch(loggedOut());
    return result;
  }
  api.dispatch(credentialsSet({ accessToken, user: refresh.data.data.user }));
  result = await rawBaseQuery(args, api, extraOptions);
  return result;
};

// Modules add endpoints with baseApi.injectEndpoints({ endpoints: (build) => ({ ... }) }).
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [],
  endpoints: () => ({}),
});
