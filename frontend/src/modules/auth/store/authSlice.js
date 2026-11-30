import { createSlice } from '@reduxjs/toolkit';

// Access token and user live in memory only. Never in localStorage or sessionStorage.
// The refresh token is an httpOnly cookie the browser sends to /api/auth.
const initialState = { accessToken: null, user: null };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    credentialsSet: (state, { payload }) => {
      state.accessToken = payload.accessToken;
      if (payload.user !== undefined) state.user = payload.user;
    },
    loggedOut: () => initialState,
  },
});

export const { credentialsSet, loggedOut } = authSlice.actions;
export const authReducer = authSlice.reducer;

export const selectAccessToken = (state) => state.auth.accessToken;
export const selectCurrentUser = (state) => state.auth.user;
export const selectIsAuthenticated = (state) => Boolean(state.auth.accessToken);
