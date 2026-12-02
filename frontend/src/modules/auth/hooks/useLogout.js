import { useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { authMessages } from '@real-estate/shared';
import { baseApi } from '../../../services/api/baseApi.js';
import { useLogoutMutation } from '../api/authApi.js';
import { loggedOut } from '../store/authSlice.js';

/**
 * Log out (AUTH-005, AUTH-BR-22): POST /api/auth/logout (under the cross-tab lock, bounded by its
 * timeouts, so it always settles, also when the lock is never granted), then ALWAYS clear the
 * cached server data and the local auth state, whatever the answer. A failed logout is retried on
 * the next start (pendingLogout flag, set by the endpoint).
 * It does not navigate itself: clearing the token makes watchSessionEnd (main.jsx) open /login
 * once, where authMessages.success.loggedOut shows once (info Alert). The button is shown only
 * while signed in, so the token is always set when this runs.
 * Returns [logOut, { isLoading }].
 */
export function useLogout() {
  const [logout, { isLoading }] = useLogoutMutation();
  const dispatch = useDispatch();

  const logOut = useCallback(async () => {
    try {
      await logout().unwrap();
    } catch {
      // Signed out locally anyway.
    }
    dispatch(baseApi.util.resetApiState());
    dispatch(loggedOut({ notice: authMessages.success.loggedOut, noticeTone: 'info' }));
  }, [dispatch, logout]);

  return [logOut, { isLoading }];
}
