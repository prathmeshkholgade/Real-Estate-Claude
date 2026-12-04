import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { formatMessage, layoutMessages } from '@real-estate/shared';
import AppShell from './AppShell.jsx';
import ProtectedRoute from '../routing/ProtectedRoute.jsx';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import { API, server } from '../../test/server.js';

export const SCHOOL = {
  id: 1,
  slug: 'greenfield',
  name: 'Greenfield International School',
  shortName: 'Greenfield',
  timeZone: 'Asia/Kolkata',
};
export const USER = {
  id: 1,
  fullName: 'Meera Nair',
  roles: ['principal'],
  permissions: ['students.view'],
  school: SCHOOL,
};
export const BRANDING = {
  slug: 'greenfield',
  name: SCHOOL.name,
  // Differs from the short name in /me, so a test can tell which of the two is shown.
  shortName: 'Branded Greenfield',
  logoUrl: null,
  primaryColor: '#1F6FEB',
  portalDescription: null,
  accessNote: null,
  currentSession: null,
};
export const ITEMS = [
  { label: 'Students', icon: 'students.svg', path: '/students', permission: 'students.view' },
  { label: 'Fees', icon: 'fees.svg', path: '/fees', permission: 'fees.view' },
  { label: 'Without permission', icon: 'x.svg', path: '/none' },
];

// jsdom has no matchMedia: answer min-width / max-width queries for the current window width and
// tell every listener (the app's useMediaQuery) when setViewport changes it, like a real resize.
let viewportWidth = 1440;
const listeners = new Set();
const matches = (query) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  const max = /max-width:\s*(\d+)px/.exec(query);
  return (!min || viewportWidth >= Number(min[1])) && (!max || viewportWidth <= Number(max[1]));
};
export const setViewport = (width) => {
  viewportWidth = width;
  window.matchMedia = (query) => ({
    get matches() {
      return matches(query);
    },
    media: query,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  });
  act(() => listeners.forEach((listener) => listener()));
};
export const clearViewport = () => {
  delete window.matchMedia;
  listeners.clear();
};

/** Handlers for the branding request; returns the call counter. */
export const useBranding = (
  answer = () => HttpResponse.json({ success: true, data: BRANDING }),
) => {
  const calls = { branding: 0 };
  server.use(
    http.get(`${API}/schools/current/branding`, () => {
      calls.branding += 1;
      return answer();
    }),
  );
  return calls;
};

/** The shell with the given pages (path -> element) inside it, signed in as `user`. */
export const renderShell = ({
  user = USER,
  items = ITEMS,
  pages = { '/': <p>Page text</p> },
  // More routes inside the shell, for example a page guarded by a nested <ProtectedRoute />.
  extraChildren = [],
  route = '/',
} = {}) =>
  renderWithProviders(null, {
    route,
    preloadedState: { auth: { accessToken: 'token', user, twoStep: null } },
    routes: [
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <AppShell items={items} />,
            children: [
              ...Object.entries(pages).map(([path, element]) => ({ path, element })),
              ...extraChildren,
            ],
          },
        ],
      },
      { path: '/login', element: <p>Login page</p> },
    ],
  });

export const userMenuButton = (name = USER.fullName) =>
  screen.findByRole('button', { name: formatMessage(layoutMessages.userMenu, { name }) });
