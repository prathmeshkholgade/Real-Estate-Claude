import { createSlice } from '@reduxjs/toolkit';

// Access token and user live in memory only. Never in localStorage or sessionStorage.
// The refresh token is an httpOnly cookie the browser sends to /api/auth.
//
// twoStep (AUTH-004): the pending two-step attempt of an admin login, memory only like the token
// (a reload loses it and the person logs in again). Shape:
//   { challengeToken, fullName, mobileMasked, codeExpiresAt, resendAvailableAt, triesLeft,
//     resendReadyAt }
// The first six come from the API unchanged; resendReadyAt is when Resend code may be pressed, on
// THIS browser's clock (computed from server time in authApi, resendReadyAtOf).
// loginNotice: a message for the Login page's alert after an attempt ended (the API's
// error.message), shown once and cleared.
const initialState = { accessToken: null, user: null, twoStep: null, loginNotice: null };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    credentialsSet: (state, { payload }) => {
      state.accessToken = payload.accessToken;
      if (payload.user !== undefined) state.user = payload.user;
    },
    loggedOut: () => initialState,
    // Login answered two_step_required: a new attempt replaces any older one.
    twoStepStarted: (state, { payload }) => {
      state.twoStep = payload;
      state.loginNotice = null;
    },
    // Resend code (new times, mobile) or a refused resend (new resendReadyAt).
    twoStepUpdated: (state, { payload }) => {
      if (state.twoStep) Object.assign(state.twoStep, payload);
    },
    // The attempt is over: signed in (no notice) or ended by the API (notice for /login).
    twoStepEnded: (state, { payload }) => {
      state.twoStep = null;
      state.loginNotice = payload?.notice ?? null;
    },
    loginNoticeCleared: (state) => {
      state.loginNotice = null;
    },
  },
});

export const {
  credentialsSet,
  loggedOut,
  twoStepStarted,
  twoStepUpdated,
  twoStepEnded,
  loginNoticeCleared,
} = authSlice.actions;
export const authReducer = authSlice.reducer;

export const selectAccessToken = (state) => state.auth.accessToken;
export const selectCurrentUser = (state) => state.auth.user;
export const selectIsAuthenticated = (state) => Boolean(state.auth.accessToken);
export const selectTwoStep = (state) => state.auth.twoStep;
export const selectLoginNotice = (state) => state.auth.loginNotice;
