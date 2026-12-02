import { retry } from '@reduxjs/toolkit/query/react';
import {
  AUTH_RULES,
  authMessages,
  commonMessages,
  ERROR_CODES,
  formatMessage,
} from '@real-estate/shared';
import {
  baseApi,
  isSessionExpired,
  refreshSession,
  sendWithRefreshLock,
} from '../../../services/api/baseApi.js';
import { clearPendingLogout, markPendingLogout } from '../store/pendingLogout.js';
import { credentialsSet, loggedOut, twoStepStarted } from '../store/authSlice.js';

// POST /api/auth/login answers (data.status).
export const LOGIN_STATUS = Object.freeze({
  SIGNED_IN: 'signed_in',
  TWO_STEP_REQUIRED: 'two_step_required',
});

// Branding retries: a server error (5xx) or a network failure is tried again up to twice, after
// 0.5 s and 1 s. A 4xx (404 SCHOOL_NOT_FOUND, 429) is final.
export const BRANDING_MAX_RETRIES = 2;
const BRANDING_RETRY_DELAY_MS = 500;
const isRetryable = (error) =>
  typeof error?.status !== 'number' || (error.status >= 500 && error.status <= 599);
const brandingBaseQuery = (baseQuery) =>
  retry(baseQuery, {
    retryCondition: (error, _args, { attempt }) =>
      attempt <= BRANDING_MAX_RETRIES && isRetryable(error),
    backoff: (attempt) =>
      new Promise((resolve) => {
        setTimeout(resolve, BRANDING_RETRY_DELAY_MS * attempt);
      }),
  });

// auth endpoints (contract: docs/modules/auth/README.md "Interfaces").
export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    // GET /api/schools/current/branding (public). The school comes from the request host.
    // 200 -> { slug, name, shortName, logoUrl, primaryColor, portalDescription, accessNote,
    //          currentSession: { name } | null }; 404 SCHOOL_NOT_FOUND.
    // Other failures are retried (brandingBaseQuery); the page asks again on every mount.
    getBranding: build.query({
      queryFn: async (_arg, api, extraOptions, baseQuery) => {
        const result = await brandingBaseQuery(baseQuery)(
          '/schools/current/branding',
          api,
          extraOptions,
        );
        return result.error ? { error: result.error } : { data: result.data.data };
      },
    }),
    // POST /api/auth/login (public, school from the host; the refresh cookie comes back with
    // credentials: 'include' from baseApi). Body { identifier, password, keepLoggedIn }.
    // 200 -> { status: 'signed_in', accessToken, user: Me }: the token and user go to the auth
    //        slice (memory only).
    // 200 -> { status: 'two_step_required', challengeToken, fullName, mobileMasked, codeExpiresAt,
    //          resendAvailableAt, triesLeft } (admin roles, AUTH-004): no token, no cookie; the
    //        challenge goes to the auth slice (memory only, twoStepStarted) with resendReadyAt
    //        measured in server time (resendReadyAtOf); the page opens /login/verify.
    // Errors: 422 (error.fields), 401 INVALID_CREDENTIALS, 423 ACCOUNT_LOCKED, 403,
    //         404 SCHOOL_NOT_FOUND, 429, 500.
    // A 401 here is never followed by a refresh (NO_REFRESH_PATHS in baseApi).
    login: build.mutation({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      transformResponse: (response, meta) => withServerClock(response.data, meta),
      // A failed login keeps the server's clock (the response's Date header) and the moment the
      // answer arrived (browser clock), so a lock's wait is measured in server time
      // (lockWaitMsOf), whatever the browser clock says.
      transformErrorResponse: (response, meta) => ({
        ...response,
        serverDate: meta?.response?.headers?.get('date') ?? null,
        receivedAt: Date.now(),
      }),
      async onQueryStarted(_body, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (data?.status === LOGIN_STATUS.SIGNED_IN && data.accessToken) {
            clearPendingLogout(); // the server ended the older session (old cookie on login)
            dispatch(credentialsSet({ accessToken: data.accessToken, user: data.user }));
          } else if (data?.status === LOGIN_STATUS.TWO_STEP_REQUIRED && data.challengeToken) {
            dispatch(twoStepStarted(twoStepChallengeOf(data)));
          }
        } catch {
          // The caller handles the error (form fields or the alert).
        }
      },
    }),
    // POST /api/auth/two-step/verify (public; AUTH-004). Body { challengeToken, code }.
    // 200 -> { status: 'signed_in', accessToken, user: Me } + refresh cookie: the token and user go
    //        to the auth slice (memory only), exactly like a staff login.
    // Errors: 401 TWO_STEP_CODE_WRONG (details.triesLeft), TWO_STEP_CODE_EXPIRED,
    //         TWO_STEP_ATTEMPTS_EXHAUSTED, TWO_STEP_CHALLENGE_ENDED; 422 (error.fields); 404; 429.
    // A 401 here is an answer, never followed by a refresh (NO_REFRESH_PATHS in baseApi).
    verifyTwoStep: build.mutation({
      query: (body) => ({ url: '/auth/two-step/verify', method: 'POST', body }),
      transformResponse: (response) => response.data,
      async onQueryStarted(_body, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (data?.status === LOGIN_STATUS.SIGNED_IN && data.accessToken) {
            clearPendingLogout(); // the server ended the older session (old cookie on login)
            dispatch(credentialsSet({ accessToken: data.accessToken, user: data.user }));
          }
        } catch {
          // The page handles the error.
        }
      },
    }),
    // POST /api/auth/two-step/resend (public; AUTH-004). Body { challengeToken }.
    // 200 -> { codeSentAt, codeExpiresAt, resendAvailableAt, resendsLeft, mobileMasked }, plus
    //        resendReadyAt (this browser's clock, resendReadyAtOf).
    // Errors: 429 TWO_STEP_RESEND_TOO_EARLY (details.retryAfterSeconds), 429 TWO_STEP_RESEND_LIMIT,
    //         401 TWO_STEP_CHALLENGE_ENDED, 422, 404, 429 TOO_MANY_REQUESTS.
    resendTwoStep: build.mutation({
      query: (body) => ({ url: '/auth/two-step/resend', method: 'POST', body }),
      transformResponse: (response, meta) => {
        const data = withServerClock(response.data, meta);
        return { ...stripClock(data), resendReadyAt: resendReadyAtOf(data) };
      },
      transformErrorResponse: (response) => ({ ...response, receivedAt: Date.now() }),
    }),
    // POST /api/auth/refresh (refresh cookie, no body; AUTH-005), used by the startup restore
    // (restoreSession). Shares the tab's one refresh, the cross-tab lock and its timeouts with
    // refresh-on-401 (refreshSession in baseApi); never retried.
    // 200 -> { accessToken, user: Me } + a rotated cookie: the token and user go to the auth slice.
    // 401 SESSION_EXPIRED: signed out (loggedOut). Any other failure (429, 5xx, network, timeout)
    // changes nothing: not restored this time, the next load tries again.
    refresh: build.mutation({
      queryFn: async (_arg, api, extraOptions) => {
        const result = await refreshSession(api, extraOptions);
        return result.error ? { error: result.error } : { data: result.data?.data ?? null };
      },
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (data?.accessToken) {
            dispatch(credentialsSet({ accessToken: data.accessToken, user: data.user }));
          }
        } catch (failure) {
          if (isSessionExpired(failure)) dispatch(loggedOut());
        }
      },
    }),
    // POST /api/auth/logout (refresh cookie, no body; AUTH-005) -> 204, cookie cleared; revokes
    // only this sign-in session. Idempotent (no or unknown cookie: 204). Sent under the cross-tab
    // refresh lock and its timeouts, so it never races another tab's refresh with the same cookie
    // and always settles. The pending-logout flag is set before it is sent and cleared only on 204
    // (store/pendingLogout.js). The local sign-out (useLogout) happens whatever the answer.
    logout: build.mutation({
      queryFn: async (_arg, api, extraOptions) => {
        markPendingLogout();
        const result = await sendWithRefreshLock(
          { url: '/auth/logout', method: 'POST' },
          api,
          extraOptions,
        );
        if (result.meta?.response?.status === 204) clearPendingLogout();
        return result.error ? { error: result.error } : { data: null };
      },
    }),
  }),
});

export const {
  useGetBrandingQuery,
  useLoginMutation,
  useVerifyTwoStepMutation,
  useResendTwoStepMutation,
  useRefreshMutation,
  useLogoutMutation,
} = authApi;

/** Adds the server's clock (the response's Date header) and when the answer arrived (browser). */
const withServerClock = (data, meta) =>
  data && typeof data === 'object'
    ? {
        ...data,
        serverDate: meta?.response?.headers?.get('date') ?? null,
        receivedAt: Date.now(),
      }
    : data;

const stripClock = ({ serverDate: _serverDate, receivedAt: _receivedAt, ...data }) => data;

/**
 * When Resend code may be pressed, on THIS browser's clock: the moment the answer arrived plus
 * resendAvailableAt minus the response's Date header (both server time, so a wrong browser clock
 * does not matter). Without a usable Date header or resendAvailableAt: the rule's wait
 * (AUTH_RULES.twoStepResendWaitSeconds) from the moment the answer arrived.
 */
export const resendReadyAtOf = ({ resendAvailableAt, serverDate, receivedAt } = {}) => {
  const arrived = Number.isFinite(receivedAt) ? receivedAt : Date.now();
  const target = Date.parse(resendAvailableAt);
  const serverNow = Date.parse(serverDate);
  const waitMs =
    !Number.isNaN(target) && !Number.isNaN(serverNow)
      ? target - serverNow
      : AUTH_RULES.twoStepResendWaitSeconds * 1000;
  return arrived + Math.max(0, waitMs);
};

/** The challenge kept in the auth slice: the API fields unchanged, plus resendReadyAt. */
export const twoStepChallengeOf = (data) => ({
  challengeToken: data.challengeToken,
  fullName: data.fullName,
  mobileMasked: data.mobileMasked,
  codeExpiresAt: data.codeExpiresAt,
  resendAvailableAt: data.resendAvailableAt,
  triesLeft: data.triesLeft,
  resendReadyAt: resendReadyAtOf(data),
});

/** The API error code of a failed request, or null. */
export const apiErrorCodeOf = (error) => error?.data?.error?.code ?? null;

/** True when the branding request failed because the portal's school does not exist or is inactive. */
export const isSchoolNotFound = (error) =>
  error?.data?.error?.code === ERROR_CODES.SCHOOL_NOT_FOUND.code;

/**
 * The Error alert of AD-LOG-01 for a failed login that is not a field error: the title is the
 * API's error.message unchanged (already filled by the server). INVALID_CREDENTIALS adds the
 * second line of the Figma alert, filled from error.details (threshold, lockMinutes).
 * ACCOUNT_LOCKED is the Locked alert (lockedAlertOf).
 * Without an API error body (network failure, a proxy page) the shared generic message is used.
 * Returns { title, text, locked }: locked is null except for ACCOUNT_LOCKED.
 */
export const loginAlertOf = (error) => {
  const apiError = error?.data?.error;
  if (apiError?.message && apiError.code === ERROR_CODES.ACCOUNT_LOCKED.code) {
    return lockedAlertOf(apiError, error);
  }
  return errorAlertOf(error);
};

const errorAlertOf = (error) => {
  const apiError = error?.data?.error;
  if (!apiError?.message) {
    return {
      title:
        error?.status === 'FETCH_ERROR'
          ? commonMessages.networkError
          : commonMessages.internalError,
      text: null,
      locked: null,
    };
  }
  const details = apiError.details ?? {};
  const text =
    apiError.code === ERROR_CODES.INVALID_CREDENTIALS.code &&
    details.threshold != null &&
    details.lockMinutes != null
      ? formatMessage(authMessages.alerts.invalidCredentials, {
          count: details.threshold,
          minutes: details.lockMinutes,
        })
      : null;
  return { title: apiError.message, text, locked: null };
};

/**
 * The Locked alert of AD-LOG-01 (Figma 289:15283) for a 423 ACCOUNT_LOCKED: the title is the
 * shared alerts.lockedTitle filled with details.lockMinutes, the body is the API's error.message
 * unchanged (already filled by the server with the threshold and the unlock time in the school's
 * time zone). Without lockMinutes the API message is the title alone (no invented text).
 * locked.until: when the lock ends, on THIS browser's clock (the moment the 423 arrived + the
 * wait in server time, lockWaitMsOf), or null when it cannot be known.
 */
const lockedAlertOf = (apiError, error) => {
  const details = apiError.details ?? {};
  const waitMs = lockWaitMsOf(details, error.serverDate);
  const receivedAt = Number.isFinite(error.receivedAt) ? error.receivedAt : Date.now();
  const locked = { until: waitMs == null ? null : receivedAt + waitMs };
  if (details.lockMinutes == null) {
    return { title: apiError.message, text: null, locked };
  }
  return {
    title: formatMessage(authMessages.alerts.lockedTitle, { minutes: details.lockMinutes }),
    text: apiError.message,
    locked,
  };
};

// A lock is never shown as over at once: at least this long, even if the answer looks expired.
export const MIN_LOCK_WAIT_MS = 1000;

/**
 * How long the lock still runs, in server time, from the moment the 423 was sent:
 * details.unlockAt minus the response's Date header (both from the server clock, so a fast or
 * slow browser clock does not matter). Without a usable Date header (for example a cross-origin
 * API that does not expose it) or unlockAt: details.lockMinutes (the longest a lock can still
 * run). Neither: null (only another identifier ends the lock). At least MIN_LOCK_WAIT_MS.
 */
export const lockWaitMsOf = (details, serverDate) => {
  const unlockAt = Date.parse(details?.unlockAt);
  const serverNow = Date.parse(serverDate);
  let waitMs = null;
  if (!Number.isNaN(unlockAt) && !Number.isNaN(serverNow)) waitMs = unlockAt - serverNow;
  else if (Number.isFinite(details?.lockMinutes)) waitMs = details.lockMinutes * 60_000;
  return waitMs == null ? null : Math.max(MIN_LOCK_WAIT_MS, waitMs);
};
