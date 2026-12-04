// AUTH-006: route protection in the browser (ProtectedRoute). Signed out, the protected Home opens
// /login (developer 2026-12-02); a kept session reloaded on Home waits for the startup restore and
// never passes /login. The "after logout, / opens /login" journey is in session.spec.js (Log out).
// Role and permission gating is covered by RTL only (ProtectedRoute.test.jsx): no product page is
// gated by role yet, and test-only routes are not added to the app.
// Data: the Greenfield sample school and E2E_STAFF_PROTECTED
// (e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs), reset by e2e/global-setup.js.
// AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
// page.evaluate callbacks run in the browser.
/* global window */
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { AppShellPage } from '../../pages/shell/AppShell.page.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_STAFF_PROTECTED: PROTECTED,
  E2E_STAFF_RESTORE_RETRY: RESTORE_RETRY,
  E2E_STAFF_RESTORE_GIVE_UP: RESTORE_GIVE_UP,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const REFRESH_PATH = '/api/auth/refresh';
const isPath = (pathname) => (r) => new URL(r.url()).pathname === pathname;
const homeHeading = (page) => page.getByRole('heading', { level: 1, name: 'Real Estate' });
// Log out is an item of the user menu (STU-001). The user menu button is the proof of being signed in.
const userMenuButton = (page) => new AppShellPage(page).userMenuButton;

// Every path the document showed, and how it got there ('load', 'pushState', 'replaceState'),
// read in the browser. The router may replace the same path more than once (its own bookkeeping).
const recordPaths = (page) =>
  page.addInitScript(() => {
    const seen = [{ how: 'load', path: window.location.pathname }];
    window.__seenPaths = seen;
    for (const name of ['pushState', 'replaceState']) {
      const original = window.history[name].bind(window.history);
      window.history[name] = (...args) => {
        const result = original(...args);
        seen.push({ how: name, path: window.location.pathname });
        return result;
      };
    }
  });
const seenPaths = (page) => page.evaluate(() => window.__seenPaths);
const distinctPaths = (seen) => [...new Set(seen.map((s) => s.path))];

test.describe('Route protection (AUTH-006)', () => {
  test('signed out: opening "/" shows /login, never Home', async ({ page }) => {
    await recordPaths(page);
    const restore = page.waitForResponse(isPath(REFRESH_PATH));
    await page.goto('/');
    // No refresh cookie: the startup refresh is refused, then the protected Home redirects.
    expect((await restore).status()).toBe(401);

    const login = new LoginPage(page);
    await expect(login.heading).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/login');
    await expect(homeHeading(page)).toHaveCount(0);
    await expect(userMenuButton(page)).toHaveCount(0);
    // The redirect replaces "/" (no Home entry to go back to): no pushState, only "/" then /login.
    const seen = await seenPaths(page);
    expect(distinctPaths(seen)).toEqual(['/', '/login']);
    expect(seen.filter((s) => s.how === 'pushState')).toEqual([]);
  });

  test('a kept session reloaded on "/" stays on Home and never passes /login', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForBranding(GREENFIELD.name);
    // A cold API answered the first sign-ins in 5-15 s (session.spec.js); bounded on its own.
    const answered = page.waitForResponse(isPath('/api/auth/login'), { timeout: 30_000 });
    await login.logIn({
      identifier: PROTECTED.email,
      password: PROTECTED.password,
      keepLoggedIn: true,
    });
    expect((await answered).status()).toBe(200);
    await expect(homeHeading(page)).toBeVisible();

    await recordPaths(page);
    const restore = page.waitForResponse(isPath(REFRESH_PATH));
    await page.reload();
    expect((await restore).status()).toBe(200);

    await expect(homeHeading(page)).toBeVisible();
    await expect(userMenuButton(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/');
    expect(distinctPaths(await seenPaths(page))).toEqual(['/']);
  });

  // AUTH-006 review: only 401 SESSION_EXPIRED signs out; other startup refresh failures are retried
  // (1 s, 2 s, 4 s, 8 s) and the page stays empty meanwhile (no designed copy for it).
  const logInKept = async (page, account) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForBranding(GREENFIELD.name);
    const answered = page.waitForResponse(isPath('/api/auth/login'), { timeout: 30_000 });
    await login.logIn({
      identifier: account.email,
      password: account.password,
      keepLoggedIn: true,
    });
    expect((await answered).status()).toBe(200);
    await expect(homeHeading(page)).toBeVisible();
  };

  test('a startup refresh answering 503 is retried: Home, /login never opened', async ({
    page,
  }) => {
    await logInKept(page, RESTORE_RETRY);
    // The first refresh after the reload gets 503 from the "proxy" (never reaches the API, so the
    // cookie is not used up); the retry goes through.
    let failed = 0;
    await page.route(`**${REFRESH_PATH}`, async (route) => {
      if (failed === 0) {
        failed += 1;
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.continue();
    });
    await recordPaths(page);
    const retried = page.waitForResponse((r) => isPath(REFRESH_PATH)(r) && r.status() === 200, {
      timeout: 15_000,
    });
    await page.reload();
    await retried;

    await expect(homeHeading(page)).toBeVisible();
    await expect(userMenuButton(page)).toBeVisible();
    expect(failed).toBe(1);
    expect(distinctPaths(await seenPaths(page))).toEqual(['/']);
  });

  test('every startup refresh fails (network): /login after the retries; a reload of /login recovers', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await logInKept(page, RESTORE_GIVE_UP);
    let aborted = 0;
    await page.route(`**${REFRESH_PATH}`, async (route) => {
      aborted += 1;
      await route.abort('internetdisconnected');
    });
    await recordPaths(page);
    await page.reload();

    // 1 + 4 tries over about 15 s, then /login (the Log in page, no Home).
    const login = new LoginPage(page);
    await expect(login.heading).toBeVisible({ timeout: 40_000 });
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/login');
    // /login tried once more (also failed): 6 in all.
    await expect.poll(() => aborted).toBe(6);
    const seen = await seenPaths(page);
    expect(distinctPaths(seen)).toEqual(['/', '/login']);
    await expect(homeHeading(page)).toHaveCount(0);

    // The network is back; a reload of /login restores the kept session and opens Home.
    await page.unroute(`**${REFRESH_PATH}`);
    const restore = page.waitForResponse(isPath(REFRESH_PATH));
    await page.reload();
    expect((await restore).status()).toBe(200);
    await expect(homeHeading(page)).toBeVisible();
    await expect(userMenuButton(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/');
  });
});
