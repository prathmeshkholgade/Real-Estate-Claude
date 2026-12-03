import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ALL_ROLE_CODES, PERMISSION_CODES } from '@real-estate/shared';
import {
  RESTORE_STATUS,
  selectAccessToken,
  selectCurrentUser,
  selectRestoreStatus,
} from '../../modules/auth/store/authSlice.js';
import { returnFromOf } from '../../modules/auth/store/returnPath.js';

export const LOGIN_PATH = '/login';
export const HOME_PATH = '/';

const checkCodes = (codes, known, kind) => {
  for (const code of codes ?? []) {
    if (!known.includes(code)) throw new TypeError(`ProtectedRoute: unknown ${kind} "${code}"`);
  }
};

/**
 * Route protection (AUTH-006). UX only: the API is the real check (authenticate, authorize,
 * requirePermission). Use as a layout route (<Outlet />) or wrapping children:
 *   <ProtectedRoute />                                       any signed-in person
 *   <ProtectedRoute roles={[ROLE_CODES.PRINCIPAL, ...]} />   needs ANY of these roles
 *   <ProtectedRoute permissions={[PERMISSIONS.USERS_VIEW]} /> needs EVERY one of these permissions
 * Codes come from @real-estate/shared ROLE_CODES / PERMISSIONS; an unknown code throws.
 * The roles and permissions are the Me of the auth slice (login, two-step verify, refresh).
 * - While the startup restore is still trying (auth.restoreStatus 'pending': its retries after a
 *   429 / 5xx / network failure run after main.jsx has rendered) nothing is shown, so a kept
 *   session is never sent to /login by a passing failure (only 401 SESSION_EXPIRED signs out).
 *   No "retrying" text is shown: there is no designed copy for it.
 * - Signed out: /login (developer 2026-12-02), with the page asked for in location state
 *   (`from`: { pathname, search } only, returnFromOf). After a restore that gave up
 *   ('failed') also `restoreFailed: true`, so /login tries the restore once more (and again on a
 *   reload of /login).
 * - Signed in without the role or a permission: Home, no message (developer 2026-12-02).
 * Never put roles or permissions on the Home route itself (it would redirect to itself).
 */
export default function ProtectedRoute({ roles, permissions, children }) {
  checkCodes(roles, ALL_ROLE_CODES, 'role');
  checkCodes(permissions, PERMISSION_CODES, 'permission');
  const restoreStatus = useSelector(selectRestoreStatus);
  const token = useSelector(selectAccessToken);
  const user = useSelector(selectCurrentUser);
  const location = useLocation();

  if (!token) {
    if (restoreStatus === RESTORE_STATUS.PENDING) return null;
    const state = { from: returnFromOf(location) };
    if (restoreStatus === RESTORE_STATUS.FAILED) state.restoreFailed = true;
    return <Navigate to={LOGIN_PATH} replace state={state} />;
  }
  const heldRoles = user?.roles ?? [];
  const heldPermissions = user?.permissions ?? [];
  if (roles?.length && !roles.some((role) => heldRoles.includes(role))) {
    return <Navigate to={HOME_PATH} replace />;
  }
  if (permissions?.length && !permissions.every((code) => heldPermissions.includes(code))) {
    return <Navigate to={HOME_PATH} replace />;
  }
  return children ?? <Outlet />;
}
