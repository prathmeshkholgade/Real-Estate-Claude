import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/renderWithProviders.jsx';
import ProtectedRoute from '../ProtectedRoute.jsx';

const routes = [
  { path: '/', element: <p>Home page</p> },
  { path: '/login', element: <p>Login page</p> },
  {
    path: '/admin',
    element: (
      <ProtectedRoute roles={['admin']}>
        <p>Admin page</p>
      </ProtectedRoute>
    ),
  },
];

describe('ProtectedRoute', () => {
  test('redirects to login when there is no access token', async () => {
    renderWithProviders(null, { routes, route: '/admin' });
    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });

  test('redirects home when the user lacks the role', async () => {
    renderWithProviders(null, {
      routes,
      route: '/admin',
      preloadedState: { auth: { accessToken: 't', user: { id: 1, roles: ['buyer'] } } },
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  test('renders the page for a user with the role', async () => {
    renderWithProviders(null, {
      routes,
      route: '/admin',
      preloadedState: { auth: { accessToken: 't', user: { id: 1, roles: ['admin'] } } },
    });
    expect(await screen.findByText('Admin page')).toBeInTheDocument();
  });
});
