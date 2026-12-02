import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commonMessages } from '@real-estate/shared';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';

// Home is protected (AUTH-006): signed in for these checks; signed out it opens /login
// (components/routing/__tests__/ProtectedRoute.test.jsx).
const SIGNED_IN = { auth: { accessToken: 'token', user: { id: 1, roles: ['teacher'] } } };

describe('app routes', () => {
  test('"/" renders the Home page for a signed-in person', async () => {
    renderWithProviders(null, { route: '/', preloadedState: SIGNED_IN });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Real Estate' }),
    ).toBeInTheDocument();
  });

  test('an unknown path renders NotFound with the shared message', async () => {
    renderWithProviders(null, { route: '/no/such/page' });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText(commonMessages.routeNotFound)).toBeInTheDocument();
  });

  test('NotFound links back to Home', async () => {
    renderWithProviders(null, { route: '/missing', preloadedState: SIGNED_IN });
    await userEvent.click(await screen.findByRole('link', { name: 'Go to the home page' }));
    expect(await screen.findByRole('heading', { name: 'Real Estate' })).toBeInTheDocument();
  });
});
