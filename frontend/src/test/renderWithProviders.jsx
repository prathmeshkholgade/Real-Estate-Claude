import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { makeStore } from '../app/store.js';
import { routes as appRoutes } from '../app/routes.jsx';
import { watchSessionEnd } from '../modules/auth/store/session.js';

/**
 * Renders with a fresh Redux store and an in-memory router.
 * renderWithProviders({ route: '/x', routes, preloadedState })
 * or renderWithProviders(<Component />) for a single element at "/".
 * Like main.jsx, a signed-out store (token set -> empty) opens /login (watchSessionEnd).
 */
export function renderWithProviders(
  ui,
  { route = '/', routes, preloadedState, store = makeStore(preloadedState) } = {},
) {
  const routeList = routes ?? (ui ? [{ path: '*', element: ui }] : appRoutes);
  const router = createMemoryRouter(routeList, { initialEntries: [route] });
  watchSessionEnd(store, (to) => router.navigate(to, { replace: true }));
  const result = render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return { store, router, ...result };
}
