// The RTK Query cache (one person's server data) is dropped whenever the session ends, however it
// ends (makeStore). AUTH-TC-404.
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { authMessages } from '@real-estate/shared';
import { server, API } from '../../test/server.js';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import ProtectedRoute from '../../components/routing/ProtectedRoute.jsx';
import Login from '../../modules/auth/pages/Login/Login.jsx';
import { authApi } from '../../modules/auth/api/authApi.js';
import { credentialsSet, loggedOut } from '../../modules/auth/store/authSlice.js';
import { useLogout } from '../../modules/auth/hooks/useLogout.js';
import { refreshOnce } from '../../modules/auth/store/session.js';
import { baseApi } from '../../services/api/baseApi.js';
import { makeStore } from '../store.js';

const testApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getPrivateList: build.query({ query: () => '/private-list' }),
    getExpiring: build.query({ query: () => '/expiring' }),
  }),
});

function PrivatePage() {
  const { data } = testApi.useGetPrivateListQuery();
  return <p>{data ? data.data.name : 'empty'}</p>;
}
const routes = [
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <PrivatePage />
      </ProtectedRoute>
    ),
  },
  { path: '/login', element: <Login /> },
];
const USER = { id: 1, roles: ['teacher'] };
const expired = (code) =>
  HttpResponse.json({ success: false, error: { code, message: 'x' } }, { status: 401 });

const serve = () => {
  const calls = { list: 0, refresh: 0, branding: 0 };
  server.use(
    http.get(`${API}/private-list`, () => {
      calls.list += 1;
      return HttpResponse.json({ success: true, data: { name: 'First person list' } });
    }),
    http.get(`${API}/expiring`, () => expired('UNAUTHORIZED')),
    http.post(`${API}/auth/refresh`, () => {
      calls.refresh += 1;
      return expired('SESSION_EXPIRED');
    }),
    http.get(`${API}/schools/current/branding`, () => {
      calls.branding += 1;
      return HttpResponse.json({
        success: true,
        data: {
          slug: 'greenfield',
          name: 'Greenfield International School',
          shortName: 'Greenfield',
          logoUrl: null,
          primaryColor: null,
          portalDescription: null,
          accessNote: null,
          currentSession: null,
        },
      });
    }),
  );
  return calls;
};
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));
const cached = (store) => testApi.endpoints.getPrivateList.select()(store.getState()).data;

describe('the server data cache ends with the session (AUTH-TC-404)', () => {
  test.each([
    [
      'a request whose refresh answers 401 SESSION_EXPIRED',
      (store) => store.dispatch(testApi.endpoints.getExpiring.initiate()),
    ],
    ['a refresh that answers 401 SESSION_EXPIRED', (store) => refreshOnce(store)],
  ])('%s: cache empty, /login with its branding, no refetch loop', async (_name, end) => {
    const calls = serve();
    const { store, router } = renderWithProviders(null, {
      routes,
      preloadedState: { auth: { accessToken: 'token', user: USER, twoStep: null } },
    });
    expect(await screen.findByText('First person list')).toBeInTheDocument();

    await act(async () => {
      await end(store);
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect((await screen.findAllByText(/Greenfield/)).length).toBeGreaterThan(0);
    await settle();
    expect(cached(store)).toBeUndefined();
    expect(store.getState().auth.accessToken).toBeNull();
    expect(calls.refresh).toBe(1);
    expect(calls.list).toBe(1); // never asked again without a token
    expect(calls.branding).toBeLessThanOrEqual(2);

    // The next person on this tab never sees the first one's data.
    store.dispatch(credentialsSet({ accessToken: 'second', user: { id: 2, roles: ['teacher'] } }));
    expect(cached(store)).toBeUndefined();
  });

  test('Log out (useLogout) empties the cache too', async () => {
    serve();
    server.use(http.post(`${API}/auth/logout`, () => new HttpResponse(null, { status: 204 })));
    function LogOutProbe() {
      const [logOut] = useLogout();
      return (
        <button type="button" onClick={logOut}>
          test-logout
        </button>
      );
    }
    const { store, router } = renderWithProviders(null, {
      routes: [{ path: '/', element: <LogOutProbe /> }, routes[1]],
      preloadedState: { auth: { accessToken: 'token', user: USER, twoStep: null } },
    });
    await act(() => store.dispatch(testApi.endpoints.getPrivateList.initiate()));
    expect(cached(store).data.name).toBe('First person list');
    await userEvent.click(screen.getByRole('button', { name: 'test-logout' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    await waitFor(() => expect(cached(store)).toBeUndefined());
    expect(await screen.findByText(authMessages.success.loggedOut)).toBeInTheDocument();
  });

  test('a loggedOut while nobody is signed in keeps the cache (the /login branding)', async () => {
    const calls = serve();
    const store = makeStore();
    await store.dispatch(authApi.endpoints.getBranding.initiate());
    store.dispatch(loggedOut());
    await settle();
    expect(authApi.endpoints.getBranding.select()(store.getState()).data.slug).toBe('greenfield');
    expect(calls.branding).toBe(1);
  });

  test('a new token of the same session keeps the cache', async () => {
    serve();
    const store = makeStore({ auth: { accessToken: 'token', user: USER } });
    await store.dispatch(testApi.endpoints.getPrivateList.initiate());
    store.dispatch(credentialsSet({ accessToken: 'rotated', user: USER }));
    await settle();
    expect(cached(store).data.name).toBe('First person list');
  });
});
