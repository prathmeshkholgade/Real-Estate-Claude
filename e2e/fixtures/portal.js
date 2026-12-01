import http from 'node:http';
import { E2E_API_URL, E2E_WEB_URL } from '../env.js';

// The e2e API server runs with APP_BASE_DOMAIN=localhost (playwright.config.js), so
// "<slug>.localhost" is that school's portal host.
export const BASE_DOMAIN = 'localhost';
export const portalHost = (slug) => `${slug}.${BASE_DOMAIN}`;

// The web app opened on a school's own portal host, for example
// http://e2e-no-session.localhost:5274/login. Chromium resolves *.localhost to loopback, Vite
// accepts *.localhost by default, and its /api proxy keeps the Host (changeOrigin: false), so the
// page's branding request reaches the API as that school's portal.
export const portalUrl = (slug, pathname = '/') => {
  const url = new URL(pathname, E2E_WEB_URL);
  url.hostname = portalHost(slug);
  return url.toString();
};

// GET a path on the e2e API (not through the Vite proxy) with a chosen Host header, to check the
// API's own answer for a portal. Node's http is used because it sends the Host header as given.
export const apiGetWithHost = (pathname, host) =>
  new Promise((resolve, reject) => {
    const url = new URL(pathname, E2E_API_URL);
    const req = http.get(url, { headers: { Host: host, Accept: 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          contentType: res.headers['content-type'],
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    req.on('error', reject);
  });
