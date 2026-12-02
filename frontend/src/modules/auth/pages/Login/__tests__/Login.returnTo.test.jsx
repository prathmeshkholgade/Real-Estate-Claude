// AUTH-006 review: after sign-in the page asked for opens (location.state.from, carried through
// /login/verify), safe same-app paths only; and /login retries the restore once when a startup
// restore gave up (location.state.restoreFailed). RTL + MSW with the real app routes.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '../../../../../test/renderWithProviders.jsx';
import { API, server } from '../../../../../test/server.js';

const BRANDING_URL = `${API}/schools/current/branding`;
const LOGIN_URL = `${API}/auth/login`;
const REFRESH_URL = `${API}/auth/refresh`;
const VERIFY_URL = `${API}/auth/two-step/verify`;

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
const me = {
  id: 7,
  fullName: 'Sample Teacher',
  email: 'teacher@greenfield.example',
  staffId: 'GIS-STF-0006',
  mobileMasked: null,
  schoolId: 1,
  roles: ['teacher'],
  permissions: [],
  school: { id: 1, slug: 'greenfield', name: branding.name, shortName: 'Greenfield' },
};
const signedIn = () =>
  HttpResponse.json({ success: true, data: { status: 'signed_in', accessToken: 't', user: me } });
const twoStepRequired = () =>
  HttpResponse.json({
    success: true,
    data: {
      status: 'two_step_required',
      challengeToken: 'c'.repeat(64),
      fullName: 'Sample Principal',
      mobileMasked: '+91 90000 ••••1',
      codeExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      resendAvailableAt: new Date(Date.now() + 30_000).toISOString(),
      triesLeft: 3,
    },
  });
const expired = () =>
  HttpResponse.json(
    { success: false, error: { code: 'SESSION_EXPIRED', message: 'x' } },
    { status: 401 },
  );
const restored = () =>
  HttpResponse.json({ success: true, data: { accessToken: 'restored', user: me } });

const useApi = ({ login = signedIn, refresh = expired } = {}) => {
  const calls = { login: 0, refresh: 0 };
  server.use(
    http.get(BRANDING_URL, () => HttpResponse.json({ success: true, data: branding })),
    http.post(LOGIN_URL, () => {
      calls.login += 1;
      return login();
    }),
    http.post(REFRESH_URL, () => {
      calls.refresh += 1;
      return refresh(calls.refresh);
    }),
    http.post(VERIFY_URL, signedIn),
  );
  return calls;
};

const openLogin = async (state) => {
  const view = renderWithProviders(null, { route: { pathname: '/login', state } });
  await screen.findByText(branding.name);
  return view;
};
const logIn = async () => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email or staff ID'), 'teacher@greenfield.example');
  await user.type(screen.getByLabelText('Password'), 'Secret123');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  return user;
};
const pathOf = (router) => `${router.state.location.pathname}${router.state.location.search}`;

describe('Login: back to the page asked for (AUTH-006 review)', () => {
  test('signed_in: the page in location.state.from opens (pathname and search)', async () => {
    useApi();
    const { router } = await openLogin({ from: { pathname: '/students', search: '?page=2' } });
    await logIn();
    await waitFor(() => expect(pathOf(router)).toBe('/students?page=2'));
  });

  test('without from: Home', async () => {
    useApi();
    const { router } = await openLogin(undefined);
    await logIn();
    await waitFor(() => expect(pathOf(router)).toBe('/'));
    expect(await screen.findByRole('heading', { name: 'Real Estate' })).toBeInTheDocument();
  });

  test.each([
    ['//evil.example', { pathname: '//evil.example' }],
    ['/\\evil.example', { pathname: '/\\evil.example' }],
    ['https://evil.example', { pathname: 'https://evil.example' }],
    ['a string, not a location', '//evil.example'],
    ['/login (a loop)', { pathname: '/login' }],
  ])('a malicious or unusable from (%s): Home', async (_name, from) => {
    useApi();
    const { router } = await openLogin({ from });
    await logIn();
    await waitFor(() => expect(pathOf(router)).toBe('/'));
    expect(await screen.findByRole('heading', { name: 'Real Estate' })).toBeInTheDocument();
  });

  test('two_step_required: from is carried to /login/verify (safe part only); Verify opens it', async () => {
    useApi({ login: twoStepRequired });
    const { router } = await openLogin({
      from: { pathname: '/students', search: '?page=2', hash: '#x', extra: 1 },
    });
    const user = await logIn();
    await waitFor(() => expect(router.state.location.pathname).toBe('/login/verify'));
    expect(router.state.location.state).toEqual({
      from: { pathname: '/students', search: '?page=2' },
    });

    await user.type(await screen.findByLabelText('Verification code'), '482917');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(pathOf(router)).toBe('/students?page=2'), { timeout: 3000 });
  });

  test('two-step with a malicious from: Verify opens Home', async () => {
    useApi({ login: twoStepRequired });
    const { router } = await openLogin({ from: { pathname: '//evil.example' } });
    const user = await logIn();
    await waitFor(() => expect(router.state.location.pathname).toBe('/login/verify'));
    expect(router.state.location.state).toEqual({ from: null });
    await user.type(await screen.findByLabelText('Verification code'), '482917');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(pathOf(router)).toBe('/'), { timeout: 3000 });
  });

  test('/login/verify without an attempt goes back to /login keeping from', async () => {
    useApi();
    const { router } = renderWithProviders(null, {
      route: { pathname: '/login/verify', state: { from: { pathname: '/students' } } },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.state).toEqual({ from: { pathname: '/students', search: '' } });
  });
});

describe('Login after a startup restore that gave up (AUTH-006 review)', () => {
  test('without restoreFailed: /login sends no refresh', async () => {
    const calls = useApi({ refresh: restored });
    await openLogin({ from: { pathname: '/students' } });
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(calls.refresh).toBe(0);
  });

  test('restoreFailed: one refresh; 200 opens the page asked for; Log in disabled meanwhile', async () => {
    let answer;
    const calls = useApi({
      refresh: () =>
        new Promise((resolve) => {
          answer = () => resolve(restored());
        }),
    });
    const { router, store } = await openLogin({
      from: { pathname: '/students', search: '?page=2' },
      restoreFailed: true,
    });
    await waitFor(() => expect(answer).toBeDefined());
    expect(screen.getByRole('button', { name: 'Log in' })).toBeDisabled();

    answer();
    await waitFor(() => expect(pathOf(router)).toBe('/students?page=2'));
    expect(calls.refresh).toBe(1);
    expect(store.getState().auth.accessToken).toBe('restored');
  });

  test('restoreFailed and 401 SESSION_EXPIRED: stays on /login, the flag is dropped (a reload asks no more)', async () => {
    const calls = useApi({ refresh: expired });
    const { router, unmount } = await openLogin({
      from: { pathname: '/students' },
      restoreFailed: true,
    });
    await waitFor(() =>
      expect(router.state.location.state).toEqual({ from: { pathname: '/students', search: '' } }),
    );
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
    expect(calls.refresh).toBe(1);

    // A reload keeps the history state, now without the flag: no second refresh.
    const kept = router.state.location.state;
    unmount();
    await openLogin(kept);
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(calls.refresh).toBe(1);
  });

  test('restoreFailed and another failure (500): the flag stays; a reload of /login recovers', async () => {
    const calls = useApi({
      refresh: (n) =>
        n === 1 ? HttpResponse.json({ success: false }, { status: 500 }) : restored(),
    });
    const state = { from: { pathname: '/students' }, restoreFailed: true };
    const first = await openLogin(state);
    await waitFor(() => expect(calls.refresh).toBe(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled());
    expect(first.router.state.location.pathname).toBe('/login');
    expect(first.router.state.location.state).toEqual(state);
    expect(first.store.getState().auth.accessToken).toBeNull();

    // Reload: a new app (store) on /login with the same history state.
    first.unmount();
    const second = await openLogin(first.router.state.location.state);
    await waitFor(() => expect(second.router.state.location.pathname).toBe('/students'));
    expect(calls.refresh).toBe(2);
    expect(second.store.getState().auth.accessToken).toBe('restored');
  });
});
