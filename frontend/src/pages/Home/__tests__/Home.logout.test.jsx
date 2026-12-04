// AUTH-005, STU-001: Log out in the user menu of the app shell (it was a button on the Home
// placeholder, AUTH-Q-003) and the logged-out notice on /login. RTL + MSW, with the real app routes; texts are the shared constants, never retyped.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { authMessages, formatMessage, layoutMessages } from '@real-estate/shared';
import { renderWithProviders } from '../../../test/renderWithProviders.jsx';
import { API, server } from '../../../test/server.js';

const branding = {
  slug: 'greenfield',
  name: 'Greenfield International School',
  shortName: 'Greenfield',
  logoUrl: null,
  primaryColor: '#1F6FEB',
  portalDescription: 'School administration portal.',
  accessNote: null,
  currentSession: null,
};
const SIGNED_IN = {
  auth: {
    accessToken: 'token',
    user: { id: 1, fullName: 'Meera Nair', roles: ['teacher'] },
    twoStep: null,
  },
};

const useApi = ({ logout = () => new HttpResponse(null, { status: 204 }) } = {}) => {
  const calls = { logout: 0, login: 0 };
  server.use(
    http.get(`${API}/schools/current/branding`, () =>
      HttpResponse.json({ success: true, data: branding }),
    ),
    http.post(`${API}/auth/logout`, () => {
      calls.logout += 1;
      return logout();
    }),
    http.post(`${API}/auth/login`, () => {
      calls.login += 1;
      return HttpResponse.json(
        { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'refused' } },
        { status: 401 },
      );
    }),
  );
  return calls;
};

const userMenuButton = () =>
  screen.findByRole('button', {
    name: formatMessage(layoutMessages.userMenu, { name: 'Meera Nair' }),
  });
// Log out is an item of the user menu: open the menu first, then press the item.
const logOut = async () => {
  await userEvent.click(await userMenuButton());
  await userEvent.click(await screen.findByRole('menuitem', { name: authMessages.labels.logOut }));
};

describe('Home: Log out (AUTH-005)', () => {
  // Signed out, Home is not shown at all (AUTH-006: /login, ProtectedRoute.test.jsx).
  test('signed in: the user menu button is shown and its menu has the shared Log out label', async () => {
    renderWithProviders(null, { route: '/', preloadedState: SIGNED_IN });
    expect(await screen.findByRole('heading', { name: 'Real Estate' })).toBeInTheDocument();
    expect(await userMenuButton()).toBeEnabled();
    // No Log out button on the page itself any more.
    expect(
      screen.queryByRole('button', { name: authMessages.labels.logOut }),
    ).not.toBeInTheDocument();
    await userEvent.click(await userMenuButton());
    expect(screen.getByRole('menuitem', { name: authMessages.labels.logOut })).toBeEnabled();
  });

  test('Log out: POST /logout, /login opens with the logged-out notice (info tone) once', async () => {
    const calls = useApi();
    const { store, router } = renderWithProviders(null, {
      route: '/',
      preloadedState: SIGNED_IN,
    });

    await logOut();

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    const notice = await screen.findByRole('status');
    expect(within(notice).getByText(authMessages.success.loggedOut)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(calls.logout).toBe(1);
    // Shown once: the slice no longer holds it.
    expect(store.getState().auth).toMatchObject({
      accessToken: null,
      user: null,
      loginNotice: null,
      loginNoticeTone: null,
    });
  });

  test('the notice is cleared by the next submit', async () => {
    useApi();
    renderWithProviders(null, { route: '/', preloadedState: SIGNED_IN });
    await logOut();
    expect(await screen.findByText(authMessages.success.loggedOut)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() =>
      expect(screen.queryByText(authMessages.success.loggedOut)).not.toBeInTheDocument(),
    );
  });

  test('the notice is gone after leaving /login and coming back', async () => {
    useApi();
    const { router } = renderWithProviders(null, { route: '/', preloadedState: SIGNED_IN });
    await logOut();
    expect(await screen.findByText(authMessages.success.loggedOut)).toBeInTheDocument();

    await act(() => router.navigate('/elsewhere'));
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    await act(() => router.navigate('/login'));

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByText(authMessages.success.loggedOut)).not.toBeInTheDocument();
  });

  test('a failed logout (500) still signs out and shows the notice', async () => {
    const calls = useApi({ logout: () => HttpResponse.json({ success: false }, { status: 500 }) });
    const { store, router } = renderWithProviders(null, {
      route: '/',
      preloadedState: SIGNED_IN,
    });

    await logOut();

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(await screen.findByText(authMessages.success.loggedOut)).toBeInTheDocument();
    expect(store.getState().auth.accessToken).toBeNull();
    expect(calls.logout).toBe(1);
  });
});
