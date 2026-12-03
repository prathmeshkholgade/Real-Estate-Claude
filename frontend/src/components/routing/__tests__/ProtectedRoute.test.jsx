// AUTH-006: ProtectedRoute. Signed out -> /login; a role or permission missing -> Home (developer
// 2026-12-02); waits for the startup restore; refresh-on-401 keeps the page. RTL + MSW.
import { jest } from '@jest/globals';
import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useRouteError } from 'react-router';
import { PERMISSIONS, ROLE_CODES } from '@real-estate/shared';
import { renderWithProviders } from '../../../test/renderWithProviders.jsx';
import { API, server } from '../../../test/server.js';
import { makeStore } from '../../../app/store.js';
import { baseApi } from '../../../services/api/baseApi.js';
import { restoreSession } from '../../../modules/auth/store/session.js';
import ProtectedRoute from '../ProtectedRoute.jsx';

const page = (text) => <p>{text}</p>;
const routes = [
  { path: '/', element: <ProtectedRoute>{page('Home page')}</ProtectedRoute> },
  { path: '/login', element: page('Login page') },
  {
    path: '/principal',
    element: (
      <ProtectedRoute roles={[ROLE_CODES.PRINCIPAL, ROLE_CODES.SCHOOL_ADMIN]}>
        {page('Principal page')}
      </ProtectedRoute>
    ),
  },
  {
    path: '/students/edit',
    element: (
      <ProtectedRoute permissions={[PERMISSIONS.STUDENTS_VIEW, PERMISSIONS.STUDENTS_EDIT]}>
        {page('Edit students page')}
      </ProtectedRoute>
    ),
  },
  {
    path: '/both',
    element: (
      <ProtectedRoute roles={[ROLE_CODES.PRINCIPAL]} permissions={[PERMISSIONS.USERS_VIEW]}>
        {page('Both page')}
      </ProtectedRoute>
    ),
  },
  {
    path: '/layout',
    element: <ProtectedRoute roles={[ROLE_CODES.TEACHER]} />,
    children: [{ index: true, element: page('Layout child page') }],
  },
];

const signedIn = (user) => ({ auth: { accessToken: 't', user: { id: 1, ...user } } });
const TEACHER = { roles: [ROLE_CODES.TEACHER], permissions: [PERMISSIONS.STUDENTS_VIEW] };
const PRINCIPAL = {
  roles: [ROLE_CODES.PRINCIPAL],
  permissions: [PERMISSIONS.STUDENTS_VIEW, PERMISSIONS.STUDENTS_EDIT, PERMISSIONS.USERS_VIEW],
};

const refreshOk = (user) =>
  http.post(`${API}/auth/refresh`, () =>
    HttpResponse.json({ success: true, data: { accessToken: 'restored', user } }),
  );

describe('ProtectedRoute (AUTH-006)', () => {
  test('signed out: a protected page opens /login, with the page asked for in the state', async () => {
    const { router } = renderWithProviders(null, { routes, route: '/principal' });
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.state).toEqual({ from: { pathname: '/principal', search: '' } });
  });

  test('signed out: Home opens /login', async () => {
    renderWithProviders(null, { routes, route: '/' });
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(screen.queryByText('Home page')).not.toBeInTheDocument();
  });

  test('signed in: Home renders for any signed-in person', async () => {
    renderWithProviders(null, { routes, route: '/', preloadedState: signedIn(TEACHER) });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  test('roles: any one of the listed roles is enough; none of them -> Home', async () => {
    const { unmount } = renderWithProviders(null, {
      routes,
      route: '/principal',
      preloadedState: signedIn({ roles: [ROLE_CODES.SCHOOL_ADMIN] }),
    });
    expect(await screen.findByText('Principal page')).toBeInTheDocument();
    unmount();

    const { router } = renderWithProviders(null, {
      routes,
      route: '/principal',
      preloadedState: signedIn(TEACHER),
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByText('Principal page')).not.toBeInTheDocument();
  });

  test('permissions: every listed permission is needed; one missing -> Home', async () => {
    const { unmount } = renderWithProviders(null, {
      routes,
      route: '/students/edit',
      preloadedState: signedIn(PRINCIPAL),
    });
    expect(await screen.findByText('Edit students page')).toBeInTheDocument();
    unmount();

    // The teacher holds students.view but not students.edit.
    renderWithProviders(null, {
      routes,
      route: '/students/edit',
      preloadedState: signedIn(TEACHER),
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(screen.queryByText('Edit students page')).not.toBeInTheDocument();
  });

  test('a user without permissions (Me without the list) is refused a permission page', async () => {
    renderWithProviders(null, {
      routes,
      route: '/students/edit',
      preloadedState: signedIn({ roles: [ROLE_CODES.PRINCIPAL] }),
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  test('roles and permissions together: both must hold', async () => {
    const { unmount } = renderWithProviders(null, {
      routes,
      route: '/both',
      preloadedState: signedIn(PRINCIPAL),
    });
    expect(await screen.findByText('Both page')).toBeInTheDocument();
    unmount();

    // The role without the permission.
    renderWithProviders(null, {
      routes,
      route: '/both',
      preloadedState: signedIn({ roles: [ROLE_CODES.PRINCIPAL], permissions: [] }),
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  test('as a layout route it renders the child route (Outlet)', async () => {
    renderWithProviders(null, { routes, route: '/layout', preloadedState: signedIn(TEACHER) });
    expect(await screen.findByText('Layout child page')).toBeInTheDocument();
  });

  test('an unknown role or permission code throws (a typo never silently opens or hides a page)', async () => {
    const quiet = [
      jest.spyOn(console, 'error').mockImplementation(() => {}),
      jest.spyOn(console, 'warn').mockImplementation(() => {}),
    ];
    const ShowError = () => {
      const error = useRouteError();
      return <p>{`${error.name}: ${error.message}`}</p>;
    };
    try {
      for (const [props, message] of [
        [{ roles: ['admin'] }, 'TypeError: ProtectedRoute: unknown role "admin"'],
        [
          { permissions: ['students.delete'] },
          'TypeError: ProtectedRoute: unknown permission "students.delete"',
        ],
      ]) {
        const { unmount } = renderWithProviders(null, {
          routes: [
            {
              path: '/',
              element: <ProtectedRoute {...props}>{page('Opened page')}</ProtectedRoute>,
              errorElement: <ShowError />,
            },
          ],
          preloadedState: signedIn(PRINCIPAL),
        });
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(screen.queryByText('Opened page')).not.toBeInTheDocument();
        unmount();
      }
    } finally {
      quiet.forEach((spy) => spy.mockRestore());
    }
  });

  test('waits for the startup restore: a kept session is never sent to /login', async () => {
    let answer;
    server.use(
      http.post(
        `${API}/auth/refresh`,
        () =>
          new Promise((resolve) => {
            answer = () =>
              resolve(
                HttpResponse.json({
                  success: true,
                  data: { accessToken: 'restored', user: { id: 1, ...TEACHER } },
                }),
              );
          }),
      ),
    );
    const store = makeStore();
    const restored = restoreSession(store, { pathname: '/' });
    expect(store.getState().auth.restoreStatus).toBe('pending');

    const { router } = renderWithProviders(null, { routes, route: '/', store });
    // While the refresh runs: nothing shown, no redirect.
    await waitFor(() => expect(answer).toBeDefined());
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
    expect(screen.queryByText('Home page')).not.toBeInTheDocument();

    await act(async () => {
      answer();
      await restored;
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(store.getState().auth.restoreStatus).toBe('idle');
  });

  test('a restore that finds no session (401 SESSION_EXPIRED) then opens /login', async () => {
    server.use(
      http.post(`${API}/auth/refresh`, () =>
        HttpResponse.json(
          { success: false, error: { code: 'SESSION_EXPIRED', message: 'x' } },
          { status: 401 },
        ),
      ),
    );
    const store = makeStore();
    const restored = restoreSession(store, { pathname: '/' });
    renderWithProviders(null, { routes, route: '/', store });
    await act(async () => {
      await restored;
    });
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(store.getState().auth.restoreStatus).toBe('idle');
  });

  // Every path the router showed, to prove /login was never opened on the way.
  const recordPaths = (router) => {
    const seen = [router.state.location.pathname];
    router.subscribe((state) => seen.push(state.location.pathname));
    return seen;
  };
  const answersInTurn = (counter, answers) =>
    http.post(`${API}/auth/refresh`, () => {
      counter.count += 1;
      return answers[Math.min(counter.count, answers.length) - 1]();
    });
  const networkError = () => HttpResponse.error();
  const tooMany = () => HttpResponse.json({ success: false }, { status: 429 });
  const expiredAnswer = () =>
    HttpResponse.json(
      { success: false, error: { code: 'SESSION_EXPIRED', message: 'x' } },
      { status: 401 },
    );
  const okAnswer = () =>
    HttpResponse.json({
      success: true,
      data: { accessToken: 'restored', user: { id: 1, ...TEACHER } },
    });

  test('restore review: a network error, then success: Home, /login never opened', async () => {
    const refresh = { count: 0 };
    server.use(answersInTurn(refresh, [networkError, okAnswer]));
    const store = makeStore();
    // Like main.jsx: render once the first attempt has settled.
    await restoreSession(store, { pathname: '/', retryDelaysMs: [10, 10] });
    const { router } = renderWithProviders(null, { routes, route: '/', store });
    const seen = recordPaths(router);
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
    expect(screen.queryByText('Home page')).not.toBeInTheDocument();

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(refresh.count).toBe(2);
    expect(seen).not.toContain('/login');
    expect(router.state.location.pathname).toBe('/');
  });

  test('restore review: 429, then 401 SESSION_EXPIRED: ends on /login (no restoreFailed)', async () => {
    const refresh = { count: 0 };
    server.use(answersInTurn(refresh, [tooMany, expiredAnswer]));
    const store = makeStore();
    await restoreSession(store, { pathname: '/', retryDelaysMs: [10, 10] });
    const { router } = renderWithProviders(null, { routes, route: '/', store });
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(refresh.count).toBe(2);
    expect(router.state.location.state).toEqual({ from: { pathname: '/', search: '' } });
  });

  test('restore review: every try fails: /login with restoreFailed and the page asked for', async () => {
    const refresh = { count: 0 };
    server.use(answersInTurn(refresh, [tooMany]));
    const store = makeStore();
    await restoreSession(store, { pathname: '/principal', retryDelaysMs: [5] });
    const { router } = renderWithProviders(null, {
      routes,
      route: '/principal?tab=2#x',
      store,
    });

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(refresh.count).toBe(2);
    expect(router.state.location.state).toEqual({
      from: { pathname: '/principal', search: '?tab=2' },
      restoreFailed: true,
    });
  });

  test('a restored session keeps its roles: a role page opens after the restore', async () => {
    server.use(refreshOk({ id: 1, ...PRINCIPAL }));
    const store = makeStore();
    const restored = restoreSession(store, { pathname: '/principal' });
    renderWithProviders(null, { routes, route: '/principal', store });
    await act(async () => {
      await restored;
    });
    expect(await screen.findByText('Principal page')).toBeInTheDocument();
  });

  test('refresh-on-401 still works on a protected page: new token, the page stays', async () => {
    const meApi = baseApi.injectEndpoints({
      endpoints: (build) => ({ protectedProbe: build.query({ query: () => '/probe' }) }),
      overrideExisting: true,
    });
    let refreshes = 0;
    server.use(
      http.get(`${API}/probe`, ({ request }) =>
        request.headers.get('authorization') === 'Bearer restored'
          ? HttpResponse.json({ success: true, data: { ok: true } })
          : HttpResponse.json(
              { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } },
              { status: 401 },
            ),
      ),
      http.post(`${API}/auth/refresh`, () => {
        refreshes += 1;
        return HttpResponse.json({
          success: true,
          data: { accessToken: 'restored', user: { id: 1, ...PRINCIPAL } },
        });
      }),
    );
    const { store, router } = renderWithProviders(null, {
      routes,
      route: '/principal',
      preloadedState: { auth: { accessToken: 'stale', user: { id: 1, ...PRINCIPAL } } },
    });
    expect(await screen.findByText('Principal page')).toBeInTheDocument();

    let result;
    await act(async () => {
      result = await store.dispatch(meApi.endpoints.protectedProbe.initiate());
    });

    expect(result.data).toEqual({ success: true, data: { ok: true } });
    expect(refreshes).toBe(1);
    expect(store.getState().auth.accessToken).toBe('restored');
    expect(router.state.location.pathname).toBe('/principal');
    expect(screen.getByText('Principal page')).toBeInTheDocument();
  });

  test('a refresh-on-401 that ends the session (SESSION_EXPIRED) opens /login', async () => {
    const meApi = baseApi.injectEndpoints({
      endpoints: (build) => ({ protectedProbe2: build.query({ query: () => '/probe2' }) }),
      overrideExisting: true,
    });
    server.use(
      http.get(`${API}/probe2`, () =>
        HttpResponse.json(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } },
          { status: 401 },
        ),
      ),
      http.post(`${API}/auth/refresh`, () =>
        HttpResponse.json(
          { success: false, error: { code: 'SESSION_EXPIRED', message: 'x' } },
          { status: 401 },
        ),
      ),
    );
    const { store, router } = renderWithProviders(null, {
      routes,
      route: '/',
      preloadedState: signedIn(TEACHER),
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    await act(async () => {
      await store.dispatch(meApi.endpoints.protectedProbe2.initiate());
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.getByText('Login page')).toBeInTheDocument();
  });
});
