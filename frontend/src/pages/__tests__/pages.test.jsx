import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commonMessages } from '@real-estate/shared';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';

describe('app routes', () => {
  test('"/" renders the Home page', async () => {
    renderWithProviders(null, { route: '/' });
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
    renderWithProviders(null, { route: '/missing' });
    await userEvent.click(await screen.findByRole('link', { name: 'Go to the home page' }));
    expect(await screen.findByRole('heading', { name: 'Real Estate' })).toBeInTheDocument();
  });
});
