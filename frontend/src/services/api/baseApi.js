import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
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

// One refresh in flight at a time, shared by every request that got a 401.
let refreshPromise = null;

const refreshOnce = (api, extraOptions) => {
  refreshPromise ??= Promise.resolve(
    rawBaseQuery({ url: REFRESH_PATH, method: 'POST' }, api, extraOptions),
  ).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
};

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

  const refresh = await refreshOnce(api, extraOptions);
  const accessToken = refresh.data?.data?.accessToken;
  if (!accessToken) {
    api.dispatch(loggedOut());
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
