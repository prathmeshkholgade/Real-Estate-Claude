// AUTH-005: keep staff signed in (session restore on reload, refresh cookie rotation, two tabs
// under the cross-tab refresh lock) and log out. Data: the Greenfield sample school and the e2e
// staff accounts (e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs), one account per
// journey (RELOAD, TWO_TABS, LOGOUT, LOGOUT_RETRY), reset by e2e/global-setup.js. AUTH-TC rows in
// docs/execution/auth/TEST-CASES.md.
// page.evaluate callbacks run in the browser.
/* global window */
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, ERROR_CODES } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { AppShellPage } from '../../pages/shell/AppShell.page.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_STAFF_RELOAD: RELOAD,
  E2E_STAFF_TWO_TABS: TWO_TABS,
  E2E_STAFF_LOGOUT: LOGOUT,
  E2E_STAFF_LOGOUT_RETRY: LOGOUT_RETRY,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const REFRESH_PATH = '/api/auth/refresh';
const LOGOUT_PATH = '/api/auth/logout';

const isPath = (pathname) => (r) => new URL(r.url()).pathname === pathname;
const refreshCookie = async (context) =>
  (await context.cookies()).find((c) => c.name === 'refresh_token');

// Log out is an item of the user menu (STU-001). The user menu button is the proof of being signed in.
const userMenuButton = (page) => new AppShellPage(page).userMenuButton;
const logOut = (page) => new AppShellPage(page).logOut();

// Home is checked by its heading first, then by the document's own URL (window.location): in
// parallel runs Playwright's recorded page URL once stayed at /login after the client-side
// navigation while Home was already rendered (review fixes, 2026-12-02).
const expectHome = async (page, { signedIn }) => {
  await expect(page.getByRole('heading', { level: 1, name: 'Real Estate' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/');
  if (signedIn) await expect(userMenuButton(page)).toBeVisible();
  else await expect(userMenuButton(page)).toHaveCount(0);
};

// Signed out, the protected Home is never shown: the document ends on /login (AUTH-006).
const expectLoginAfterProtectedHome = async (page) => {
  await expect(new LoginPage(page).heading).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Real Estate' })).toHaveCount(0);
  await expect(userMenuButton(page)).toHaveCount(0);
};

/** Logs in on /login with "Keep me logged in" and waits for Home. */
const logIn = async (page, account) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  // The first sign-ins after the API starts took 5-15 s when this spec ran alone (measured
  // 2026-12-02, four at once on a cold server); the answer is awaited with its own bound so the
  // Home check below keeps the default timeout.
  const answered = page.waitForResponse(isPath('/api/auth/login'), { timeout: 30_000 });
  await login.logIn({ identifier: account.email, password: account.password, keepLoggedIn: true });
  expect((await answered).status()).toBe(200);
  await expectHome(page, { signedIn: true });
};

/** Reloads the page and returns the startup refresh's response (status and body). */
const reloadAndRefresh = async (page) => {
  const response = page.waitForResponse(isPath(REFRESH_PATH));
  await page.reload();
  const res = await response;
  return { status: res.status(), body: await res.json(), raw: await res.text() };
};

test.describe('AUTH-005 session restore, refresh and log out', () => {
  // Room for the slow first sign-ins on a cold API (see logIn).
  test.describe.configure({ timeout: 60_000 });

  test('reload keeps the person signed in and rotates the refresh cookie', async ({
    page,
    context,
  }) => {
    await logIn(page, RELOAD);
    const first = await refreshCookie(context);
    expect(first.expires).toBeGreaterThan(Date.now() / 1000);

    const restored = await reloadAndRefresh(page);
    expect(restored.status).toBe(200);
    expect(restored.body.data.user.email).toBe(RELOAD.email);
    expect(restored.body.data.accessToken).toEqual(expect.any(String));
    await expectHome(page, { signedIn: true });

    const second = await refreshCookie(context);
    expect(second.value).not.toBe(first.value);
    // The refresh token is only the httpOnly cookie, never in the body.
    expect(restored.raw).not.toContain(second.value);
    expect(second.httpOnly).toBe(true);
    expect(second.path).toBe('/api/auth');
    // "Keep me logged in": the rotated cookie is persistent too.
    expect(second.expires).toBeGreaterThan(Date.now() / 1000);

    // The chain goes on: the next reload uses the rotated cookie.
    const again = await reloadAndRefresh(page);
    expect(again.status).toBe(200);
    expect((await refreshCookie(context)).value).not.toBe(second.value);
    await expectHome(page, { signedIn: true });
  });

  test('two tabs reloaded at the same time both stay signed in (cross-tab lock)', async ({
    page,
    context,
  }) => {
    await logIn(page, TWO_TABS);
    const tab2 = await context.newPage();
    const opened = tab2.waitForResponse(isPath(REFRESH_PATH));
    await tab2.goto('/');
    expect((await opened).status()).toBe(200);
    await expectHome(tab2, { signedIn: true });

    // Without the lock both tabs would send the same cookie; the second use of a replaced token
    // ends the whole sign-in session (reuse detection), so one of them would get 401.
    const [one, two] = await Promise.all([reloadAndRefresh(page), reloadAndRefresh(tab2)]);
    expect([one.status, two.status]).toEqual([200, 200]);
    await expectHome(page, { signedIn: true });
    await expectHome(tab2, { signedIn: true });

    // The session was not ended: another reload still restores it.
    const after = await reloadAndRefresh(page);
    expect(after.status).toBe(200);
    expect(after.body.data.user.email).toBe(TWO_TABS.email);
  });

  test('Log out: /login shows the logged-out notice; refresh and reload no longer sign in', async ({
    page,
    context,
  }) => {
    await logIn(page, LOGOUT);
    const cookieBefore = await refreshCookie(context);

    const response = page.waitForResponse(isPath(LOGOUT_PATH));
    await logOut(page);
    const res = await response;
    expect(res.status()).toBe(204);

    await expect(page).toHaveURL((url) => url.pathname === '/login');
    const login = new LoginPage(page);
    const notice = login.card.getByRole('status');
    await expect(notice).toBeVisible();
    await expect(notice.getByText(authMessages.success.loggedOut, { exact: true })).toBeVisible();
    await expect(login.alert).toHaveCount(0);
    // The cookie is cleared.
    expect(await refreshCookie(context)).toBeUndefined();

    // The ended session's token no longer refreshes.
    const replay = await page.request.post(REFRESH_PATH, {
      headers: { cookie: `refresh_token=${cookieBefore.value}` },
    });
    expect(replay.status()).toBe(401);
    expect((await replay.json()).error.code).toBe(ERROR_CODES.SESSION_EXPIRED.code);

    // Opening Home again stays signed out: the startup refresh is refused and the protected Home
    // sends the person to /login (AUTH-006, developer 2026-12-02).
    const restore = page.waitForResponse(isPath(REFRESH_PATH));
    await page.goto('/');
    expect((await restore).status()).toBe(401);
    await expectLoginAfterProtectedHome(page);
  });

  test('a logout that fails on the network is retried on the next start, with no restore', async ({
    page,
    context,
  }) => {
    await logIn(page, LOGOUT_RETRY);
    const cookieBefore = await refreshCookie(context);
    const pendingFlag = () =>
      page.evaluate(() => window.localStorage.getItem('auth.pendingLogout'));

    // The logout request fails (network): this tab still signs out, the flag stays.
    await page.route(`**${LOGOUT_PATH}`, (route) => route.abort('internetdisconnected'));
    await logOut(page);
    await expect(page).toHaveURL((url) => url.pathname === '/login');
    await expect(
      new LoginPage(page).card.getByText(authMessages.success.loggedOut, { exact: true }),
    ).toBeVisible();
    expect(await pendingFlag()).toBe('1');
    await page.unroute(`**${LOGOUT_PATH}`);

    // The next start sends the logout (204) instead of a refresh; the flag is cleared.
    const refreshCalls = [];
    page.on('request', (r) => {
      if (isPath(REFRESH_PATH)(r)) refreshCalls.push(r.url());
    });
    const retried = page.waitForResponse(isPath(LOGOUT_PATH));
    await page.goto('/');
    expect((await retried).status()).toBe(204);
    await expectLoginAfterProtectedHome(page);
    expect(refreshCalls).toEqual([]);
    expect(await pendingFlag()).toBeNull();

    // The session really ended on the server.
    const replay = await page.request.post(REFRESH_PATH, {
      headers: { cookie: `refresh_token=${cookieBefore.value}` },
    });
    expect(replay.status()).toBe(401);
  });
});
