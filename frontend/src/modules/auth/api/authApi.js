import { retry } from '@reduxjs/toolkit/query/react';
import { authMessages, commonMessages, ERROR_CODES, formatMessage } from '@real-estate/shared';
import { baseApi } from '../../../services/api/baseApi.js';
import { credentialsSet } from '../store/authSlice.js';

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
    // 200 -> { status: 'two_step_required', ... } (admin roles): nothing is stored; AUTH-004 adds
    //        the challenge and the /login/verify screen.
    // Errors: 422 (error.fields), 401 INVALID_CREDENTIALS, 403, 404 SCHOOL_NOT_FOUND, 429, 500.
    // A 401 here is never followed by a refresh (NO_REFRESH_PATHS in baseApi).
    login: build.mutation({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      transformResponse: (response) => response.data,
      async onQueryStarted(_body, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (data?.status === LOGIN_STATUS.SIGNED_IN && data.accessToken) {
            dispatch(credentialsSet({ accessToken: data.accessToken, user: data.user }));
          }
        } catch {
          // The caller handles the error (form fields or the alert).
        }
      },
    }),
  }),
});

export const { useGetBrandingQuery, useLoginMutation } = authApi;

/** True when the branding request failed because the portal's school does not exist or is inactive. */
export const isSchoolNotFound = (error) =>
  error?.data?.error?.code === ERROR_CODES.SCHOOL_NOT_FOUND.code;

/**
 * The Error alert of AD-LOG-01 for a failed login that is not a field error: the title is the
 * API's error.message unchanged (already filled by the server). INVALID_CREDENTIALS adds the
 * second line of the Figma alert, filled from error.details (threshold, lockMinutes).
 * Without an API error body (network failure, a proxy page) the shared generic message is used.
 */
export const loginAlertOf = (error) => {
  const apiError = error?.data?.error;
  if (!apiError?.message) {
    return {
      title:
        error?.status === 'FETCH_ERROR'
          ? commonMessages.networkError
          : commonMessages.internalError,
      text: null,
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
  return { title: apiError.message, text };
};
