import { configureStore } from '@reduxjs/toolkit';
import { baseApi } from '../services/api/baseApi.js';
import { authReducer, selectAccessToken } from '../modules/auth/store/authSlice.js';

// The cached server data belongs to the signed-in person, so it is dropped whenever the session
// ends (the access token goes from set to empty): Log out and every 401 SESSION_EXPIRED alike. The
// reset waits for the next task, so the request whose 401 ended the session still gives its caller
// that 401 (a query reads its result from the cache), and the protected pages are closed by then
// (ProtectedRoute) instead of asking again without a token. A sign-out while nobody is signed in
// resets nothing: /login keeps its branding.
const resetCacheOnSessionEnd = (store) => (next) => (action) => {
  const before = selectAccessToken(store.getState());
  const result = next(action);
  if (before && !selectAccessToken(store.getState())) {
    setTimeout(() => store.dispatch(baseApi.util.resetApiState()), 0);
  }
  return result;
};

// Shared file: modules add their client-state reducers here, one line each.
export const makeStore = (preloadedState) =>
  configureStore({
    reducer: {
      auth: authReducer,
      [baseApi.reducerPath]: baseApi.reducer,
    },
    middleware: (getDefault) => getDefault().concat(baseApi.middleware, resetCacheOnSessionEnd),
    preloadedState,
  });
