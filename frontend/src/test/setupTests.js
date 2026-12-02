import '@testing-library/jest-dom';
import { server } from './server.js';

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  // Tests never share browser storage (the pending-logout flag, AUTH-005).
  window.localStorage.clear();
});
afterAll(() => server.close());
