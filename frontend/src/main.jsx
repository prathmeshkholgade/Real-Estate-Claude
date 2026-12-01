import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router/dom';
import { makeStore } from './app/store.js';
import { router } from './app/router.jsx';
// Inter, the font of the Figma text styles, self-hosted (no third-party font request): only the
// weights the tokens use (--font-weight-regular/medium/semibold/bold). docs/DEPENDENCIES.md.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './styles/tokens.css';
import './styles/global.css';

const store = makeStore();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>
  </StrictMode>,
);
