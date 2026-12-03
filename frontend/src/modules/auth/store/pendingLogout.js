// A logout that has not reached the server yet (AUTH-005 review, shared computers): a non-secret
// flag in localStorage, never a token. It is set before POST /api/auth/logout is sent and cleared
// only when the answer is 204, so a failed logout (network, 429, 5xx, timeout) or a tab closed
// mid-request is retried on the next start instead of restoring the session (restoreSession).
// A successful new login also clears it: the server ends the older session of the same account
// when a login arrives with its old cookie. Storage errors (private mode, blocked storage) are
// ignored: the flag is a best effort.
export const PENDING_LOGOUT_KEY = 'auth.pendingLogout';

const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const markPendingLogout = () => {
  try {
    storage()?.setItem(PENDING_LOGOUT_KEY, '1');
  } catch {
    // best effort
  }
};

export const clearPendingLogout = () => {
  try {
    storage()?.removeItem(PENDING_LOGOUT_KEY);
  } catch {
    // best effort
  }
};

export const hasPendingLogout = () => {
  try {
    return storage()?.getItem(PENDING_LOGOUT_KEY) === '1';
  } catch {
    return false;
  }
};
