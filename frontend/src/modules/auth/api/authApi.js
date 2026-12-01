import { retry } from '@reduxjs/toolkit/query/react';
import { ERROR_CODES } from '@real-estate/shared';
import { baseApi } from '../../../services/api/baseApi.js';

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
  }),
});

export const { useGetBrandingQuery } = authApi;

/** True when the branding request failed because the portal's school does not exist or is inactive. */
export const isSchoolNotFound = (error) =>
  error?.data?.error?.code === ERROR_CODES.SCHOOL_NOT_FOUND.code;
