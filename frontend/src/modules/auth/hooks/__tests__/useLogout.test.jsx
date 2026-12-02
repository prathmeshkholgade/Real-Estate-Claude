import { jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server, API } from '../../../../test/server.js';
import { installFakeLocks } from '../../../../test/fakeLocks.js';
import { renderWithProviders } from '../../../../test/renderWithProviders.jsx';
import { REFRESH_LOCK_NAME, REFRESH_LOCK_TIMEOUTS } from '../../../../services/api/baseApi.js';
import { makeStore } from '../../../../app/store.js';
import { PENDING_LOGOUT_KEY } from '../../store/pendingLogout.js';
import { restoreSession } from '../../store/session.js';
import { useLogout } from '../useLogout.js';

// A test-only trigger: the real logout control waits for its label (shared copy) and placement.
function LogoutProbe() {
  const [logOut, { isLoading }] = useLogout();
  return (
    <button type="button" onClick={logOut} aria-busy={isLoading}>
      test-logout
    </button>
  );
}

const SIGNED_IN = {
  auth: { accessToken: 'token', user: { id: 1, roles: ['teacher'] }, twoStep: null },
};
const routes = [
  { path: '/', element: <LogoutProbe /> },
  { path: '/login', element: <p>login page</p> },
];

const renderSignedIn = () =>
  renderWithProviders(null, { route: '/', routes, preloadedState: SIGNED_IN });

const logoutAnswer = (calls, response) =>
  http.post(`${API}/auth/logout`, async ({ request }) => {
    calls.push({ body: await request.text() });
    return response();
  });

describe('useLogout (AUTH-005)', () => {
  let locks;
  afterEach(() => locks?.uninstall());

  test('204: one POST /auth/logout with no body, state cleared, /login opened', async () => {
    const calls = [];
    server.use(logoutAnswer(calls, () => new HttpResponse(null, { status: 204 })));
    const { store, router } = renderSignedIn();

    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));

    expect(await screen.findByText('login page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe('');
    expect(store.getState().auth).toMatchObject({ accessToken: null, user: null });
  });

  test.each([
    ['a 500', () => HttpResponse.json({ success: false }, { status: 500 })],
    ['a 429', () => HttpResponse.json({ success: false }, { status: 429 })],
    ['a network failure', () => HttpResponse.error()],
  ])('%s still signs this tab out and opens /login', async (_name, response) => {
    const calls = [];
    server.use(logoutAnswer(calls, response));
    const { store, router } = renderSignedIn();

    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(store.getState().auth).toMatchObject({ accessToken: null, user: null });
    expect(calls).toHaveLength(1);
  });

  test('a 401 from logout is not followed by a refresh', async () => {
    let refreshCalls = 0;
    server.use(
      http.post(`${API}/auth/logout`, () =>
        HttpResponse.json({ success: false, error: { code: 'SESSION_EXPIRED' } }, { status: 401 }),
      ),
      http.post(`${API}/auth/refresh`, () => {
        refreshCalls += 1;
        return HttpResponse.json({ success: true, data: { accessToken: 'x', user: null } });
      }),
    );
    const { store, router } = renderSignedIn();

    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(refreshCalls).toBe(0);
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('logout is sent under the cross-tab refresh lock', async () => {
    locks = installFakeLocks();
    server.use(logoutAnswer([], () => new HttpResponse(null, { status: 204 })));
    const { router } = renderSignedIn();

    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(locks.requests).toEqual([REFRESH_LOCK_NAME]);
  });
});

describe('useLogout: review fixes (AUTH-005)', () => {
  let locks;
  afterEach(() => {
    locks?.uninstall();
    locks = null;
    jest.useRealTimers();
    window.localStorage.clear();
  });

  test('204 clears the pending-logout flag; /login is opened once', async () => {
    server.use(logoutAnswer([], () => new HttpResponse(null, { status: 204 })));
    const { router } = renderSignedIn();
    const toLogin = [];
    router.subscribe((state) => {
      if (state.location.pathname === '/login') toLogin.push(state.historyAction);
    });

    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));

    expect(await screen.findByText('login page')).toBeInTheDocument();
    expect(toLogin).toEqual(['REPLACE']);
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBeNull();
  });

  test.each([
    ['a 500', () => HttpResponse.json({ success: false }, { status: 500 })],
    ['a 429', () => HttpResponse.json({ success: false }, { status: 429 })],
    ['a network failure', () => HttpResponse.error()],
  ])('%s leaves the pending-logout flag (no token stored)', async (_name, response) => {
    server.use(logoutAnswer([], response));
    const { router } = renderSignedIn();

    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBe('1');
    expect(window.localStorage).toHaveLength(1);
  });

  test('a lock that is never granted: no request, still signed out locally after the wait', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    locks = installFakeLocks();
    locks.hold(REFRESH_LOCK_NAME); // a stuck tab
    const calls = [];
    server.use(logoutAnswer(calls, () => new HttpResponse(null, { status: 204 })));
    const { store, router } = renderSignedIn();

    fireEvent.click(screen.getByRole('button', { name: 'test-logout' }));
    await act(() => jest.advanceTimersByTimeAsync(REFRESH_LOCK_TIMEOUTS.lockWaitMs + 100));

    expect(router.state.location.pathname).toBe('/login');
    expect(store.getState().auth.accessToken).toBeNull();
    expect(calls).toHaveLength(0);
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBe('1');
  });

  test('a hung logout is aborted after the request timeout and signs out locally', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    server.use(http.post(`${API}/auth/logout`, () => new Promise(() => {})));
    const { store, router } = renderSignedIn();

    fireEvent.click(screen.getByRole('button', { name: 'test-logout' }));
    await act(() => jest.advanceTimersByTimeAsync(REFRESH_LOCK_TIMEOUTS.requestMs + 100));

    expect(router.state.location.pathname).toBe('/login');
    expect(store.getState().auth.accessToken).toBeNull();
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBe('1');
  });

  test('a failed logout, then a reload: no restore, the logout is retried and the flag cleared', async () => {
    server.use(logoutAnswer([], () => HttpResponse.error()));
    const { router, unmount } = renderSignedIn();
    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    unmount();
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBe('1');

    // The reload: a fresh store, the startup restore of main.jsx.
    const calls = { refresh: 0, logout: 0 };
    server.use(
      http.post(`${API}/auth/refresh`, () => {
        calls.refresh += 1;
        return HttpResponse.json({ success: true, data: { accessToken: 'x', user: null } });
      }),
      http.post(`${API}/auth/logout`, () => {
        calls.logout += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const store = makeStore();
    await restoreSession(store, { pathname: '/' });

    expect(calls).toEqual({ refresh: 0, logout: 1 });
    expect(store.getState().auth.accessToken).toBeNull();
    expect(window.localStorage.getItem(PENDING_LOGOUT_KEY)).toBeNull();
  });
});
