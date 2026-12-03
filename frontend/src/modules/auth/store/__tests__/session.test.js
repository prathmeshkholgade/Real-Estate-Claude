import { waitFor } from '@testing-library/react';
import { jest } from '@jest/globals';
import { http, HttpResponse } from 'msw';
import { server, API } from '../../../../test/server.js';
import { installFakeLocks } from '../../../../test/fakeLocks.js';
import { makeStore } from '../../../../app/store.js';
import { REFRESH_LOCK_NAME, REFRESH_LOCK_TIMEOUTS } from '../../../../services/api/baseApi.js';
import { hasPendingLogout, markPendingLogout, PENDING_LOGOUT_KEY } from '../pendingLogout.js';
import { authApi } from '../../api/authApi.js';
import { credentialsSet, loggedOut } from '../authSlice.js';
import {
  LOGIN_PAGE,
  PUBLIC_AUTH_PAGES,
  RESTORE_RETRY_DELAYS_MS,
  restoreSession,
  watchSessionEnd,
} from '../session.js';

const USER = { id: 7, email: 'e2e.teacher@greenfield.example', roles: ['teacher'] };

const refreshAnswer = (counter, response) =>
  http.post(`${API}/auth/refresh`, ({ request }) => {
    counter.count += 1;
    counter.authorization = request.headers.get('authorization');
    return response();
  });
const ok = () =>
  HttpResponse.json({ success: true, data: { accessToken: 'restored', user: USER } });
const expired = () =>
  HttpResponse.json(
    { success: false, error: { code: 'SESSION_EXPIRED', message: 'x' } },
    { status: 401 },
  );

describe('restoreSession: the startup refresh (AUTH-005)', () => {
  let locks;
  afterEach(() => locks?.uninstall());

  test('a valid refresh cookie restores the token and user, with one refresh', async () => {
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, ok));
    const store = makeStore();

    await restoreSession(store, { pathname: '/' });

    expect(refresh.count).toBe(1);
    expect(refresh.authorization).toBeNull();
    expect(store.getState().auth).toMatchObject({ accessToken: 'restored', user: USER });
  });

  test('a 401 leaves the app signed out and does not throw or retry', async () => {
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, expired));
    const store = makeStore();

    await expect(restoreSession(store, { pathname: '/' })).resolves.toBeUndefined();

    expect(refresh.count).toBe(1);
    expect(store.getState().auth).toMatchObject({ accessToken: null, user: null });
  });

  test('a network failure leaves the app signed out and does not throw', async () => {
    server.use(http.post(`${API}/auth/refresh`, () => HttpResponse.error()));
    const store = makeStore();

    await expect(
      restoreSession(store, { pathname: '/', retryDelaysMs: [] }),
    ).resolves.toBeUndefined();
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('it runs under the cross-tab refresh lock', async () => {
    locks = installFakeLocks();
    server.use(refreshAnswer({ count: 0 }, ok));
    const store = makeStore();

    await restoreSession(store, { pathname: '/' });

    expect(locks.requests).toEqual([REFRESH_LOCK_NAME]);
    expect(store.getState().auth.accessToken).toBe('restored');
  });

  test('two calls at once (a double start) share one refresh', async () => {
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, ok));
    const store = makeStore();

    await Promise.all([
      restoreSession(store, { pathname: '/' }),
      restoreSession(store, { pathname: '/' }),
    ]);

    expect(refresh.count).toBe(1);
  });

  test.each(PUBLIC_AUTH_PAGES)('is skipped on the public auth page %s', async (pathname) => {
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, ok));
    const store = makeStore();

    await restoreSession(store, { pathname });

    expect(refresh.count).toBe(0);
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('is skipped when the store already holds a token', async () => {
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, ok));
    const store = makeStore({ auth: { accessToken: 'kept', user: USER } });

    await restoreSession(store, { pathname: '/' });

    expect(refresh.count).toBe(0);
    expect(store.getState().auth.accessToken).toBe('kept');
  });
});

describe('restoreSession: auth.restoreStatus and the bounded retries (AUTH-006 review)', () => {
  const failing = (status) => () =>
    status === 'network' ? HttpResponse.error() : HttpResponse.json({ success: false }, { status });
  const answersInTurn = (counter, answers) =>
    http.post(`${API}/auth/refresh`, () => {
      counter.count += 1;
      return answers[Math.min(counter.count, answers.length) - 1]();
    });
  const pause = (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });

  test('pending while the refresh runs; idle after 200 or 401 SESSION_EXPIRED', async () => {
    for (const answer of [ok, expired]) {
      let seen = null;
      server.use(
        http.post(`${API}/auth/refresh`, () => {
          seen = store.getState().auth.restoreStatus;
          return answer();
        }),
      );
      const store = makeStore();
      await restoreSession(store, { pathname: '/' });
      expect(seen).toBe('pending');
      expect(store.getState().auth.restoreStatus).toBe('idle');
    }
  });

  test('pending while a pending logout is retried, idle after it (never retried)', async () => {
    markPendingLogout();
    let seen = null;
    server.use(
      http.post(`${API}/auth/logout`, () => {
        seen = store.getState().auth.restoreStatus;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const store = makeStore();
    await restoreSession(store, { pathname: '/' });
    expect(seen).toBe('pending');
    expect(store.getState().auth.restoreStatus).toBe('idle');
  });

  test('never set when the restore is skipped (public page, token already held)', async () => {
    const store = makeStore();
    const seen = [];
    store.subscribe(() => seen.push(store.getState().auth.restoreStatus));
    await restoreSession(store, { pathname: '/login' });
    const signedIn = makeStore({ auth: { accessToken: 'kept', user: USER } });
    signedIn.subscribe(() => seen.push(signedIn.getState().auth.restoreStatus));
    await restoreSession(signedIn, { pathname: '/' });
    expect(seen).toEqual([]);
    expect(store.getState().auth.restoreStatus).toBe('idle');
  });

  test.each([[429], [500], [503], [404], ['network']])(
    'a failure (%s) stays pending and is retried; a later 200 restores the session',
    async (status) => {
      const refresh = { count: 0 };
      server.use(answersInTurn(refresh, [failing(status), failing(status), ok]));
      const store = makeStore();

      await restoreSession(store, { pathname: '/', retryDelaysMs: [5, 5, 5] });
      // main.jsx renders here: one attempt done, still pending, nothing cleared.
      expect(refresh.count).toBe(1);
      expect(store.getState().auth).toMatchObject({ accessToken: null, restoreStatus: 'pending' });

      await waitFor(() => expect(store.getState().auth.accessToken).toBe('restored'));
      expect(refresh.count).toBe(3);
      expect(store.getState().auth.restoreStatus).toBe('idle');
    },
  );

  test('429, then 401 SESSION_EXPIRED: signed out, idle, no more retries', async () => {
    const refresh = { count: 0 };
    server.use(answersInTurn(refresh, [failing(429), expired, ok]));
    const store = makeStore();

    await restoreSession(store, { pathname: '/', retryDelaysMs: [5, 5, 5] });
    await waitFor(() => expect(refresh.count).toBe(2));
    await waitFor(() => expect(store.getState().auth.restoreStatus).toBe('idle'));
    await pause(30);
    expect(refresh.count).toBe(2);
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('every retry failing: failed after 1 + retryDelaysMs.length attempts, then nothing more', async () => {
    const refresh = { count: 0 };
    server.use(answersInTurn(refresh, [failing(500)]));
    const store = makeStore();

    await restoreSession(store, { pathname: '/', retryDelaysMs: [5, 5] });
    await waitFor(() => expect(store.getState().auth.restoreStatus).toBe('failed'));
    await pause(30);
    expect(refresh.count).toBe(3);
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('the default waits are 1, 2, 4 and 8 s (fake timers)', async () => {
    expect(RESTORE_RETRY_DELAYS_MS).toEqual([1000, 2000, 4000, 8000]);
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    try {
      const refresh = { count: 0 };
      server.use(answersInTurn(refresh, [failing(503)]));
      const store = makeStore();
      await restoreSession(store, { pathname: '/' });
      expect(refresh.count).toBe(1);
      for (const [wait, count] of [
        [1000, 2],
        [2000, 3],
        [4000, 4],
        [8000, 5],
      ]) {
        await jest.advanceTimersByTimeAsync(wait - 1);
        expect(refresh.count).toBe(count - 1);
        await jest.advanceTimersByTimeAsync(1);
        await waitFor(() => expect(refresh.count).toBe(count));
      }
      await waitFor(() => expect(store.getState().auth.restoreStatus).toBe('failed'));
      await jest.advanceTimersByTimeAsync(60_000);
      expect(refresh.count).toBe(5);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a retry stops when a sign-in or a logout happened meanwhile', async () => {
    for (const meanwhile of [
      (store) => store.dispatch(credentialsSet({ accessToken: 'login', user: USER })),
      (store) => store.dispatch(loggedOut()),
    ]) {
      const refresh = { count: 0 };
      server.use(answersInTurn(refresh, [failing(500), ok]));
      const store = makeStore();
      await restoreSession(store, { pathname: '/', retryDelaysMs: [20] });
      meanwhile(store);
      await pause(50);
      expect(refresh.count).toBe(1);
      expect(store.getState().auth.restoreStatus).toBe('idle');
    }
  });
});

describe('watchSessionEnd', () => {
  test('calls back with /login when the token goes from set to empty, only then', () => {
    const store = makeStore();
    const ended = jest.fn();
    const stop = watchSessionEnd(store, ended);

    store.dispatch(loggedOut()); // nothing was signed in
    expect(ended).not.toHaveBeenCalled();
    store.dispatch(credentialsSet({ accessToken: 'a', user: USER }));
    store.dispatch(credentialsSet({ accessToken: 'b', user: USER })); // a refresh
    expect(ended).not.toHaveBeenCalled();
    store.dispatch(loggedOut());
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith(LOGIN_PAGE);

    stop();
    store.dispatch(credentialsSet({ accessToken: 'c', user: USER }));
    store.dispatch(loggedOut());
    expect(ended).toHaveBeenCalledTimes(1);
  });

  test('a failed refresh-on-401 ends the session: the callback opens /login', async () => {
    server.use(
      http.get(`${API}/schools/current/branding`, () =>
        HttpResponse.json({ success: false, error: { code: 'UNAUTHORIZED' } }, { status: 401 }),
      ),
      http.post(`${API}/auth/refresh`, expired),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: USER } });
    const ended = jest.fn();
    watchSessionEnd(store, ended);

    await store.dispatch(authApi.endpoints.getBranding.initiate());

    expect(store.getState().auth.accessToken).toBeNull();
    expect(ended).toHaveBeenCalledWith(LOGIN_PAGE);
  });
});

describe('restoreSession: review fixes (AUTH-005)', () => {
  let locks;
  afterEach(() => {
    locks?.uninstall();
    locks = null;
    jest.useRealTimers();
    window.localStorage.clear();
  });

  const NOTICE_STATE = {
    auth: {
      accessToken: null,
      user: null,
      twoStep: null,
      loginNotice: 'kept notice',
      loginNoticeTone: 'info',
      restoreStatus: 'idle',
    },
  };

  test.each([
    ['429', () => HttpResponse.json({ success: false }, { status: 429 })],
    ['500', () => HttpResponse.json({ success: false }, { status: 500 })],
    ['a network failure', () => HttpResponse.error()],
  ])('a refresh failing with %s: not restored, nothing cleared', async (_n, answer) => {
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, answer));
    const store = makeStore(NOTICE_STATE);
    const before = store.getState().auth;

    // No retries here (AUTH-006 review: the retries have their own tests).
    await expect(
      restoreSession(store, { pathname: '/', retryDelaysMs: [] }),
    ).resolves.toBeUndefined();

    expect(refresh.count).toBe(1);
    expect(store.getState().auth).toEqual({ ...before, restoreStatus: 'failed' });
  });

  test('a lock that is never granted: restore still settles, no refresh sent', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    locks = installFakeLocks();
    locks.hold(REFRESH_LOCK_NAME);
    const refresh = { count: 0 };
    server.use(refreshAnswer(refresh, ok));
    const store = makeStore();

    const restoring = restoreSession(store, { pathname: '/', retryDelaysMs: [] });
    await jest.advanceTimersByTimeAsync(REFRESH_LOCK_TIMEOUTS.lockWaitMs + 100);

    await expect(restoring).resolves.toBeUndefined();
    expect(refresh.count).toBe(0);
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('a hung refresh: restore settles after the request timeout', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    server.use(http.post(`${API}/auth/refresh`, () => new Promise(() => {})));
    const store = makeStore();

    const restoring = restoreSession(store, { pathname: '/', retryDelaysMs: [] });
    await jest.advanceTimersByTimeAsync(REFRESH_LOCK_TIMEOUTS.requestMs + 100);

    await expect(restoring).resolves.toBeUndefined();
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test.each(['/', '/login'])(
    'a pending logout on %s: logout is sent under the lock instead of a refresh; 204 clears the flag',
    async (pathname) => {
      locks = installFakeLocks();
      markPendingLogout();
      const calls = { refresh: 0, logout: 0 };
      server.use(
        http.post(`${API}/auth/refresh`, () => {
          calls.refresh += 1;
          return ok();
        }),
        http.post(`${API}/auth/logout`, () => {
          calls.logout += 1;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const store = makeStore();

      await restoreSession(store, { pathname });

      expect(calls).toEqual({ refresh: 0, logout: 1 });
      expect(locks.requests).toEqual([REFRESH_LOCK_NAME]);
      expect(hasPendingLogout()).toBe(false);
      expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBeNull();
      expect(store.getState().auth.accessToken).toBeNull();
    },
  );

  test('a pending logout that fails again keeps the flag and still does not restore', async () => {
    markPendingLogout();
    const calls = { refresh: 0, logout: 0 };
    server.use(
      http.post(`${API}/auth/refresh`, () => {
        calls.refresh += 1;
        return ok();
      }),
      http.post(`${API}/auth/logout`, () => {
        calls.logout += 1;
        return HttpResponse.json({ success: false }, { status: 500 });
      }),
    );
    const store = makeStore();

    await restoreSession(store, { pathname: '/' });

    expect(calls).toEqual({ refresh: 0, logout: 1 });
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBe('1');
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('a successful login clears a pending logout flag', async () => {
    markPendingLogout();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json({
          success: true,
          data: { status: 'signed_in', accessToken: 'new', user: USER },
        }),
      ),
    );
    const store = makeStore();

    await store.dispatch(
      authApi.endpoints.login.initiate({ identifier: 'a', password: 'b', keepLoggedIn: false }),
    );

    expect(hasPendingLogout()).toBe(false);
    expect(store.getState().auth.accessToken).toBe('new');
  });
});

describe('authSlice loggedOut keeps the logged-out notice (AUTH-005 review)', () => {
  test('without a payload an existing notice and tone are kept; with one they are replaced', () => {
    const store = makeStore({
      auth: {
        accessToken: 't',
        user: USER,
        twoStep: null,
        loginNotice: null,
        loginNoticeTone: null,
      },
    });

    store.dispatch(loggedOut({ notice: 'logged out', noticeTone: 'info' }));
    expect(store.getState().auth).toMatchObject({
      accessToken: null,
      loginNotice: 'logged out',
      loginNoticeTone: 'info',
    });

    // An in-flight request answers 401 SESSION_EXPIRED after the logout.
    store.dispatch(loggedOut());
    expect(store.getState().auth).toMatchObject({
      accessToken: null,
      user: null,
      loginNotice: 'logged out',
      loginNoticeTone: 'info',
    });
  });
});
