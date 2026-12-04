// AUTH-010: cross-ticket journeys in the browser, against the real API and the seeded *_test
// database. Each journey has its own fixture account (AUTH-010 block of
// e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs) and resets that account's state
// at the start of every attempt (CI retries). The per-ticket specs (login, lockout, twoStep,
// session, protectedRoute) keep their own detailed checks; these journeys prove the tickets work
// together. AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
//
// Role gating ("a page needing a role the person lacks is not reachable"): no product page is gated
// by role yet (the only protected page is Home, open to every staff role), and test-only routes
// are not added to the app, so role and permission gating is covered by RTL
// (ProtectedRoute.test.jsx, AUTH-TC-312..319) and the API's authorize / requirePermission by Jest.
// In the browser, signed-out people never reach "/" (protectedRoute.spec.js, and the end of the
// first journey below).
// page.evaluate callbacks run in the browser.
/* global window */
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, ERROR_CODES, formatMessage } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { AppShellPage } from '../../pages/shell/AppShell.page.js';
import { latestCode, TwoStepPage } from '../../pages/auth/TwoStepPage.page.js';
import { resetLockState, restoreAccount } from '../../fixtures/accountLock.js';
import { latestResetLink } from '../../fixtures/testHooks.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_STAFF_JOURNEY: STAFF,
  E2E_ADMIN_JOURNEY: ADMIN,
  E2E_STAFF_LOCK_RESET: LOCK_RESET,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const LOGIN_PATH = '/api/auth/login';
const VERIFY_PATH = '/api/auth/two-step/verify';
const REFRESH_PATH = '/api/auth/refresh';
const LOGOUT_PATH = '/api/auth/logout';
const isPath = (pathname) => (r) => new URL(r.url()).pathname === pathname;
const homeHeading = (page) => page.getByRole('heading', { level: 1, name: 'Real Estate' });
// Log out is an item of the user menu (STU-001). The user menu button is the proof of being signed in.
const userMenuButton = (page) => new AppShellPage(page).userMenuButton;
const logOut = (page) => new AppShellPage(page).logOut();
const refreshCookie = async (context) =>
  (await context.cookies()).find((c) => c.name === 'refresh_token');
// A wrong 6-digit code: the right one with its last digit changed.
const otherCode = (code) => `${code.slice(0, 5)}${(Number(code[5]) + 1) % 10}`;

// Home by its heading, then the document's own URL (see session.spec.js expectHome).
const expectHome = async (page) => {
  await expect(homeHeading(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/');
  await expect(userMenuButton(page)).toBeVisible();
};

const openLogin = async (page) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  return login;
};

/** Presses Log in with the values in the form and returns the API's answer. */
const submitAndRead = async (page, login) => {
  // Its own bound, as in session.spec.js: a login normally answers in under 1 s, but its COMMIT
  // waits for the disk, which can stall for seconds on a busy development machine (2026-12-03).
  const response = page.waitForResponse(isPath(LOGIN_PATH), { timeout: 30_000 });
  await login.submit.click();
  const res = await response;
  return { status: res.status(), body: await res.json() };
};

test.describe('AUTH-010 auth journeys in the browser', () => {
  test.describe.configure({ timeout: 60_000 });

  test('staff: Keep me logged in, reload stays signed in, Log out signs out and "/" is closed', async ({
    page,
    context,
  }) => {
    resetLockState(STAFF);
    const login = await openLogin(page);
    await login.identifier.fill(STAFF.email);
    await login.password.fill(STAFF.password);
    await login.keepLoggedIn.check();
    const signedIn = await submitAndRead(page, login);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.data.status).toBe('signed_in');
    await expectHome(page);
    // "Keep me logged in": a persistent cookie of 30 days (AUTH-BR-20), not a browser-session one.
    const kept = await refreshCookie(context);
    const nowSeconds = Date.now() / 1000;
    expect(kept.expires).toBeGreaterThan(nowSeconds + 30 * 24 * 3600 - 120);
    expect(kept.expires).toBeLessThanOrEqual(nowSeconds + 30 * 24 * 3600 + 120);

    // Reload: the startup refresh restores the session (memory-only token) and rotates the cookie.
    const restore = page.waitForResponse(isPath(REFRESH_PATH));
    await page.reload();
    const restored = await restore;
    expect(restored.status()).toBe(200);
    expect((await restored.json()).data.user.email).toBe(STAFF.email);
    await expectHome(page);
    expect((await refreshCookie(context)).value).not.toBe(kept.value);

    // Log out: 204, /login with the logged-out notice, the cookie gone.
    const loggedOut = page.waitForResponse(isPath(LOGOUT_PATH));
    await logOut(page);
    expect((await loggedOut).status()).toBe(204);
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/login');
    await expect(
      new LoginPage(page).card.getByText(authMessages.success.loggedOut, { exact: true }),
    ).toBeVisible();
    expect(await refreshCookie(context)).toBeUndefined();

    // Signed out, "/" is not reachable: the startup refresh is refused and /login opens.
    const again = page.waitForResponse(isPath(REFRESH_PATH));
    await page.goto('/');
    expect((await again).status()).toBe(401);
    await expect(new LoginPage(page).heading).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/login');
    await expect(homeHeading(page)).toHaveCount(0);
  });

  test('admin: password, the code from the test hook, a wrong code shows tries left, the right code opens Home; reload and /me', async ({
    page,
    request,
  }) => {
    resetLockState(ADMIN);
    const startedAt = new Date().toISOString();
    const login = await openLogin(page);
    await login.identifier.fill(ADMIN.staffId);
    await login.password.fill(ADMIN.password);
    await login.keepLoggedIn.check();
    const step = await submitAndRead(page, login);
    expect(step.status).toBe(200);
    expect(step.body.data.status).toBe('two_step_required');
    const twoStep = new TwoStepPage(page);
    await expect(twoStep.heading).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/login/verify');

    const { code } = await latestCode(request, ADMIN.mobile, { after: startedAt });
    const verify = async (value) => {
      const response = page.waitForResponse(isPath(VERIFY_PATH));
      await twoStep.submitCode(value);
      const res = await response;
      return { status: res.status(), body: await res.json() };
    };

    const wrong = await verify(otherCode(code));
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe(ERROR_CODES.TWO_STEP_CODE_WRONG.code);
    const triesLeft = wrong.body.error.details.triesLeft;
    expect(triesLeft).toBe(2);
    const message = formatMessage(authMessages.errors.codeWrong, { n: triesLeft });
    // The screen updates after the response: wait for the field state, then read the message.
    await expect(twoStep.code).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => twoStep.fieldError()).toBe(message);
    await expect(page.getByText(message, { exact: true })).toBeVisible();

    const right = await verify(code);
    expect(right.status).toBe(200);
    expect(right.body.data.user.roles).toEqual([ADMIN.roleCode]);
    await expectHome(page);

    // The two-step session is a normal session: a reload restores it (AUTH-005) ...
    const restore = page.waitForResponse(isPath(REFRESH_PATH));
    await page.reload();
    const restored = await restore;
    expect(restored.status()).toBe(200);
    await expectHome(page);
    // ... and its access token reads /me (AUTH-006) with the roles from the database.
    const { accessToken } = (await restored.json()).data;
    const me = await page.request.get('/api/auth/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(me.status()).toBe(200);
    const { data: user } = await me.json();
    expect(user).toMatchObject({
      email: ADMIN.email,
      staffId: ADMIN.staffId,
      roles: [ADMIN.roleCode],
      school: { slug: GREENFIELD.slug },
    });
    expect(user.permissions.length).toBeGreaterThan(0);
  });

  test('5 wrong passwords lock the account with the unlock time; a reset link unlocks it and the new password opens Home', async ({
    page,
    request,
  }) => {
    restoreAccount(LOCK_RESET);
    const login = await openLogin(page);
    await login.identifier.fill(LOCK_RESET.email);
    await login.password.fill(`${LOCK_RESET.password}x`);

    let answer = await submitAndRead(page, login);
    const { threshold } = answer.body.error.details;
    expect(threshold).toBe(5);
    for (let attempt = 2; attempt <= threshold; attempt += 1) {
      expect(answer.status, `attempt ${attempt - 1}`).toBe(401);
      await expect(login.submit).toBeEnabled();
      answer = await submitAndRead(page, login);
    }
    // The 5th wrong password: Locked, with the unlock time from the API on screen.
    expect(answer.status).toBe(423);
    const { error } = answer.body;
    expect(error.code).toBe(ERROR_CODES.ACCOUNT_LOCKED.code);
    expect(error.details.unlockTime).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    const title = formatMessage(authMessages.alerts.lockedTitle, {
      minutes: error.details.lockMinutes,
    });
    await expect(login.alert).toBeVisible();
    await expect.poll(() => login.alertLines()).toEqual([title, error.message]);
    await expect(login.alert).toContainText(error.details.unlockTime);
    await expect(login.submit).toBeDisabled();

    // "Reset your password to unlock now" (the Locked text): forgot -> link -> reset (AUTH-007).
    const startedAt = new Date().toISOString();
    const forgot = await request.post('/api/auth/password/forgot', {
      data: { identifier: LOCK_RESET.email },
    });
    expect(forgot.status()).toBe(200);
    const { token } = await latestResetLink(request, LOCK_RESET.email, { after: startedAt });
    const newPassword = `${LOCK_RESET.password}New`;
    const reset = await request.post('/api/auth/password/reset', {
      data: { token, password: newPassword, confirmPassword: newPassword },
    });
    expect(reset.status()).toBe(200);
    expect((await reset.json()).data.message).toBe(authMessages.success.passwordReset);

    // A fresh /login: the account is unlocked and the new password signs in.
    const fresh = await openLogin(page);
    await fresh.logIn({ identifier: LOCK_RESET.staffId, password: newPassword });
    await expectHome(page);
  });
});
