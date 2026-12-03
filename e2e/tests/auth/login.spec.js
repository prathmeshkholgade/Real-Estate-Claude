// AUTH-002: sign in a staff member with email or staff ID (/login, Figma AD-LOG-01 Default,
// Field error, Error, Loading). Data: the Greenfield sample school and the e2e staff accounts
// (e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs), reset by e2e/global-setup.js.
// AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
// page.evaluate callbacks run in the browser.
/* global window */
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, ERROR_CODES, formatMessage } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { resetLockState } from '../../fixtures/accountLock.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
// Each success journey signs in with its own account, and the failure / Loading tests use a third
// one (FAILURES), so no two journeys share an account (the tests run in parallel; AUTH-003's
// lockout counts the failed attempts per account).
const {
  E2E_STAFF: STAFF,
  E2E_STAFF_BY_ID: STAFF_BY_ID,
  E2E_STAFF_FAILURES: FAILURES,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const LOGIN_PATH = '/api/auth/login';
// The Figma sample values (no such account exists): used for the visual states.
const FIGMA_IDENTIFIER = 'meera.nair@greenfield.edu.in';
const FIGMA_PASSWORD = 'Sample1234';

const openLogin = async (page) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  return login;
};

/** Counts the browser's calls to an API path during a test. */
const countRequests = (page, pathname) => {
  const counter = { count: 0 };
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === pathname) counter.count += 1;
  });
  return counter;
};

const expectHome = async (page) => {
  await expect(page).toHaveURL((url) => url.pathname === '/');
  await expect(page.getByRole('heading', { level: 1, name: 'Real Estate' })).toBeVisible();
};

test.describe('AUTH-002 sign in on /login', () => {
  test('a staff member logs in with email and lands on Home (token in memory only)', async ({
    page,
    context,
  }) => {
    const login = await openLogin(page);
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === LOGIN_PATH);
    await login.logIn({ identifier: STAFF.email, password: STAFF.password });

    const res = await response;
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('signed_in');
    expect(body.data.user.email).toBe(STAFF.email);
    expect(body.data.user.roles).toEqual([STAFF.roleCode]);
    await expectHome(page);

    // The access token is not in web storage; the refresh token is the httpOnly cookie only.
    expect(
      await page.evaluate(() => window.localStorage.length + window.sessionStorage.length),
    ).toBe(0);
    const cookie = (await context.cookies()).find((c) => c.name === 'refresh_token');
    expect(cookie).toBeDefined();
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.path).toBe('/api/auth');
    // Without "Keep me logged in" the cookie ends with the browser session.
    expect(cookie.expires).toBe(-1);
  });

  test('a staff member logs in with the staff ID (any case) and keep me logged in', async ({
    page,
    context,
  }) => {
    const login = await openLogin(page);
    const request = page.waitForRequest((r) => new URL(r.url()).pathname === LOGIN_PATH);
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === LOGIN_PATH);
    await login.logIn({
      identifier: STAFF_BY_ID.staffId.toLowerCase(),
      password: STAFF_BY_ID.password,
      keepLoggedIn: true,
    });

    // The form sends the shared schema's normalized value (upper-cased staff ID).
    expect((await request).postDataJSON()).toEqual({
      identifier: STAFF_BY_ID.staffId,
      password: STAFF_BY_ID.password,
      keepLoggedIn: true,
    });
    const res = await response;
    expect(res.status(), JSON.stringify(await res.json())).toBe(200);
    expect((await res.json()).data.user.staffId).toBe(STAFF_BY_ID.staffId);
    await expectHome(page);
    const cookie = (await context.cookies()).find((c) => c.name === 'refresh_token');
    expect(cookie.expires).toBeGreaterThan(Date.now() / 1000);
  });

  test('a wrong password shows the shared INVALID_CREDENTIALS alert, with no refresh call', async ({
    page,
  }) => {
    // FAILURES collects wrong passwords: every attempt (a CI retry too) starts below the lock.
    resetLockState(FAILURES);
    const refresh = countRequests(page, '/api/auth/refresh');
    const login = await openLogin(page);
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === LOGIN_PATH);
    await login.logIn({ identifier: FAILURES.email, password: `${FAILURES.password}x` });

    const res = await response;
    expect(res.status()).toBe(401);
    const { error } = await res.json();
    expect(error.code).toBe(ERROR_CODES.INVALID_CREDENTIALS.code);
    expect(error.message).toBe(authMessages.errors.invalidCredentials);

    await expect(login.alert).toBeVisible();
    await expect(
      login.alert.getByText(authMessages.errors.invalidCredentials, { exact: true }),
    ).toBeVisible();
    await expect(
      login.alert.getByText(
        formatMessage(authMessages.alerts.invalidCredentials, {
          count: error.details.threshold,
          minutes: error.details.lockMinutes,
        }),
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === '/login');
    await expect(login.submit).toBeEnabled();
    expect(refresh.count).toBe(0);
  });

  test('client validation parity: empty fields show the shared messages, no request', async ({
    page,
  }) => {
    const loginCalls = countRequests(page, LOGIN_PATH);
    const login = await openLogin(page);
    await login.submit.click();

    await expect(login.identifier).toHaveAttribute('aria-invalid', 'true');
    await expect(login.password).toHaveAttribute('aria-invalid', 'true');
    expect(await login.fieldError(login.identifier)).toBe(authMessages.identifier.required);
    expect(await login.fieldError(login.password)).toBe(authMessages.loginPassword.required);
    await expect(page.getByText(authMessages.identifier.required, { exact: true })).toBeVisible();
    await expect(
      page.getByText(authMessages.loginPassword.required, { exact: true }),
    ).toBeVisible();
    expect(loginCalls.count).toBe(0);
  });

  test('server validation parity: the API 422 fields are shown with the same shared text', async ({
    page,
  }) => {
    resetLockState(FAILURES);
    const login = await openLogin(page);
    // Bypass the client check: valid input in the form, an invalid body to the real API.
    await page.route(`**${LOGIN_PATH}`, (route) =>
      route.continue({
        postData: JSON.stringify({ identifier: 'teacher@', password: '', keepLoggedIn: 'maybe' }),
      }),
    );
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === LOGIN_PATH);
    await login.logIn({ identifier: FAILURES.email, password: FAILURES.password });

    const res = await response;
    expect(res.status()).toBe(422);
    const { error } = await res.json();
    expect(error.fields).toEqual({
      identifier: [authMessages.identifier.emailInvalid],
      password: [authMessages.loginPassword.required],
      keepLoggedIn: [authMessages.keepLoggedIn.invalid],
    });

    await expect(login.identifier).toHaveAttribute('aria-invalid', 'true');
    expect(await login.fieldError(login.identifier)).toBe(authMessages.identifier.emailInvalid);
    expect(await login.fieldError(login.password)).toBe(authMessages.loginPassword.required);
    expect(await login.fieldError(login.keepLoggedIn)).toBe(authMessages.keepLoggedIn.invalid);
    await expect(login.alert).toHaveCount(0);
  });

  test('Loading: fields, checkbox and Forgot password are disabled while signing in', async ({
    page,
  }) => {
    resetLockState(FAILURES);
    const login = await openLogin(page);
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(`**${LOGIN_PATH}`, async (route) => {
      await held;
      await route.continue();
    });
    await login.logIn({ identifier: FAILURES.email, password: `${FAILURES.password}x` });

    await expect(login.submit).toHaveAttribute('aria-busy', 'true');
    await expect(login.submit).toBeDisabled();
    await expect(login.identifier).toBeDisabled();
    await expect(login.password).toBeDisabled();
    await expect(login.showPassword).toBeDisabled();
    await expect(login.keepLoggedIn).toBeDisabled();
    await expect(login.forgotPassword).toBeDisabled();
    release();
    await expect(login.alert).toBeVisible();
    await expect(login.submit).toBeEnabled();
  });

  // Visual baselines (full page) and no horizontal scroll for the Error and Field error states, at
  // the Figma frame size and the responsive sizes. The 1440 x 1000 states were checked against
  // Figma 263:56 and 289:15225 in the frontend stage (docs/execution/auth/screenshots/AUTH-002/).
  for (const { width, height } of [
    { width: 1440, height: 1000 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 375, height: 812 },
  ]) {
    test(`Error state: visual and no horizontal scroll at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const login = await openLogin(page);
      await login.logIn({
        identifier: FIGMA_IDENTIFIER,
        password: FIGMA_PASSWORD,
        keepLoggedIn: true,
      });
      await expect(login.alert).toContainText(authMessages.errors.invalidCredentials);
      await expect(login.submit).toBeEnabled();
      await login.submit.blur();

      expect(await login.hasNoHorizontalScroll()).toBe(true);
      await expect(page).toHaveScreenshot(`login-error-${width}x${height}.png`, {
        fullPage: true,
      });
    });

    test(`Field error state: visual and no horizontal scroll at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const login = await openLogin(page);
      await login.logIn({ identifier: FIGMA_IDENTIFIER, keepLoggedIn: true });
      await expect(
        page.getByText(authMessages.loginPassword.required, { exact: true }),
      ).toBeVisible();
      await login.password.blur();

      expect(await login.hasNoHorizontalScroll()).toBe(true);
      await expect(page).toHaveScreenshot(`login-field-error-${width}x${height}.png`, {
        fullPage: true,
      });
    });

    // AUTH-010: the Loading state (Figma 263:114, compared at 1440 x 1000 in AUTH-002,
    // docs/execution/auth/screenshots/AUTH-002/login-loading-*.png); the login answer is held so
    // the state stays on screen. Animations are stopped by toHaveScreenshot.
    test(`Loading state: visual and no horizontal scroll at ${width}x${height}`, async ({
      page,
    }) => {
      let release;
      const held = new Promise((resolve) => {
        release = resolve;
      });
      await page.route(`**${LOGIN_PATH}`, async (route) => {
        await held;
        await route.abort();
      });
      await page.setViewportSize({ width, height });
      const login = await openLogin(page);
      await login.logIn({
        identifier: FIGMA_IDENTIFIER,
        password: FIGMA_PASSWORD,
        keepLoggedIn: true,
      });
      await expect(login.submit).toHaveAttribute('aria-busy', 'true');
      await expect(login.identifier).toBeDisabled();
      await page.mouse.move(0, 0);

      expect(await login.hasNoHorizontalScroll()).toBe(true);
      await expect(page).toHaveScreenshot(`login-loading-${width}x${height}.png`, {
        fullPage: true,
      });
      release();
    });
  }
});
