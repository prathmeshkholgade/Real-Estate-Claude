import '@testing-library/jest-dom';
import { server } from './server.js';

// jsdom does not implement scrolling; the app shell's ScrollRestoration calls it on every page.
window.scrollTo = () => {};

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  // Tests never share browser storage (the pending-logout flag, AUTH-005).
  window.localStorage.clear();
});
afterAll(() => server.close());
