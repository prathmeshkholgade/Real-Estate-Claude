import { configureStore } from '@reduxjs/toolkit';
import { baseApi } from '../services/api/baseApi.js';
import { authReducer } from '../modules/auth/store/authSlice.js';

// Shared file: modules add their client-state reducers here, one line each.
export const makeStore = (preloadedState) =>
  configureStore({
    reducer: {
      auth: authReducer,
      [baseApi.reducerPath]: baseApi.reducer,
    },
    middleware: (getDefault) => getDefault().concat(baseApi.middleware),
    preloadedState,
  });
