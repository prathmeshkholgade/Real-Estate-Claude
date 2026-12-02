import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router/dom';
import { makeStore } from './app/store.js';
import { router } from './app/router.jsx';
import { restoreSession, watchSessionEnd } from './modules/auth/store/session.js';
// Inter, the font of the Figma text styles, self-hosted (no third-party font request): only the
// weights the tokens use (--font-weight-regular/medium/semibold/bold). docs/DEPENDENCIES.md.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './styles/tokens.css';
import './styles/global.css';

const store = makeStore();

// A signed-out tab (failed refresh, logout) opens /login.
watchSessionEnd(store, (to) => router.navigate(to, { replace: true }));

// Session restore (AUTH-005): the app renders only after the startup refresh has settled, so no
// page is shown signed out for a moment and no request runs before the token is known. While it
// runs the page stays empty (no loading UI is designed). It always settles: the lock wait and the
// request are bounded (baseApi REFRESH_LOCK_TIMEOUTS). A pending logout is retried instead.
restoreSession(store, { pathname: window.location.pathname }).finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <Provider store={store}>
        <RouterProvider router={router} />
      </Provider>
    </StrictMode>,
  );
});
