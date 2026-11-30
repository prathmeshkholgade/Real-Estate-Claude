import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';

export const API = 'http://localhost/api';

// Default handlers. Tests override per case with server.use(...).
export const handlers = [
  http.get(`${API}/health`, () =>
    HttpResponse.json({ success: true, data: { status: 'ok', database: 'up' } }),
  ),
];

export const server = setupServer(...handlers);
