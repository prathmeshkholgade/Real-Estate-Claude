import { useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
import { selectAccessToken } from '../store/authSlice.js';
import { REFRESH_OUTCOME, refreshOnce } from '../store/session.js';
import { returnFromOf, returnPathOf } from '../store/returnPath.js';

/**
 * /login after a startup restore that gave up (AUTH-006 review): ProtectedRoute sent the person
 * here with location.state.restoreFailed (429, 5xx, 404, network or timeout on every try, never a
 * 401 SESSION_EXPIRED), so the kept session may still be valid. The page tries ONE refresh when it
 * opens (the startup restore skips /login), and again on every reload of /login, because the
 * history state survives a reload:
 * - restored: the page asked for opens (location.state.from, safe paths only; else Home);
 * - 401 SESSION_EXPIRED: signed out for real; the flag is dropped from the history state, so a
 *   reload does not ask again;
 * - another failure: the flag stays (a reload tries again). Nothing is shown about it (no copy).
 * Returns true while that refresh runs: Log in is disabled meanwhile, so a sign-in never races a
 * refresh whose 401 would sign the new session out again (the fields stay usable).
 */
export function useRestoreAfterFailedStart() {
  const store = useStore();
  const location = useLocation();
  const navigate = useNavigate();
  const started = useRef(false);
  const restoreFailed = location.state?.restoreFailed === true;
  const [running, setRunning] = useState(
    () => restoreFailed && !selectAccessToken(store.getState()),
  );
  const from = location.state?.from;

  useEffect(() => {
    if (!restoreFailed || started.current || selectAccessToken(store.getState())) return;
    started.current = true;
    refreshOnce(store).then((outcome) => {
      setRunning(false);
      if (outcome === REFRESH_OUTCOME.RESTORED) {
        navigate(returnPathOf(from), { replace: true });
      } else if (outcome === REFRESH_OUTCOME.SIGNED_OUT) {
        navigate(location.pathname, { replace: true, state: { from: returnFromOf(from) } });
      }
    });
  }, [restoreFailed, from, store, navigate, location.pathname]);

  return running;
}
