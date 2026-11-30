import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { makeStore } from '../app/store.js';
import { routes as appRoutes } from '../app/routes.jsx';

/**
 * Renders with a fresh Redux store and an in-memory router.
 * renderWithProviders({ route: '/x', routes, preloadedState })
 * or renderWithProviders(<Component />) for a single element at "/".
 */
export function renderWithProviders(
  ui,
  { route = '/', routes, preloadedState, store = makeStore(preloadedState) } = {},
) {
  const routeList = routes ?? (ui ? [{ path: '*', element: ui }] : appRoutes);
  const router = createMemoryRouter(routeList, { initialEntries: [route] });
  const result = render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return { store, router, ...result };
}
