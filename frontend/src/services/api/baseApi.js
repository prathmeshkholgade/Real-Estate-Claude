import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { env } from '../../config/env.js';
import { credentialsSet, loggedOut } from '../../modules/auth/store/authSlice.js';

// Refresh contract (implemented by the auth module):
// POST /api/auth/refresh (refresh cookie) -> 200 { success, data: { accessToken, user } }
export const REFRESH_PATH = '/auth/refresh';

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

export const baseQueryWithReauth = async (args, api, extraOptions) => {
  let result = await rawBaseQuery(args, api, extraOptions);
  if (result.error?.status !== 401 || urlOf(args) === REFRESH_PATH) return result;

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
