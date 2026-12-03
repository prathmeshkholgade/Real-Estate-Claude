// AUTH-003: lock the account after the threshold of wrong passwords in a row (/login, Figma
// AD-LOG-01 / Locked 289:15283). The journey runs against the real API with its own fixture
// account (E2E_STAFF_LOCKOUT in e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs),
// which e2e/global-setup.js deletes and seeds again every run, so each run starts unlocked.
// AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, ERROR_CODES, formatMessage } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { resetLockState } from '../../fixtures/accountLock.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_STAFF_LOCKOUT: LOCKOUT,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const LOGIN_PATH = '/api/auth/login';
// The Figma sample values (no such account exists): used for the visual state only.
const FIGMA_IDENTIFIER = 'meera.nair@greenfield.edu.in';
const FIGMA_PASSWORD = 'Sample1234';
const FIGMA_UNLOCK_TIME = '10:45 AM';

const openLogin = async (page) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  return login;
};

/** Presses Log in with the values in the form and returns the API's answer. */
const submitAndRead = async (page, login) => {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === LOGIN_PATH);
  await login.submit.click();
  const res = await response;
  return { status: res.status(), body: await res.json() };
};

/** The Locked state on screen for a 423 body: the shared title, the API's body, the controls. */
const expectLocked = async (login, error) => {
  const { details } = error;
  const title = formatMessage(authMessages.alerts.lockedTitle, { minutes: details.lockMinutes });
  await expect(login.alert).toBeVisible();
  await expect(login.alert.getByText(title, { exact: true })).toBeVisible();
  await expect(login.alert.getByText(error.message, { exact: true })).toBeVisible();
  expect(await login.alertLines()).toEqual([title, error.message]);
  await expect(login.password).toBeDisabled();
  await expect(login.showPassword).toBeDisabled();
  await expect(login.submit).toBeDisabled();
  await expect(login.identifier).toBeEnabled();
  await expect(login.keepLoggedIn).toBeEnabled();
  await expect(login.forgotPassword).toBeEnabled();
};

test.describe('AUTH-003 lockout on /login', () => {
  test('the threshold of wrong passwords locks the account; the right password during the lock still shows Locked', async ({
    page,
  }) => {
    // Every attempt (a CI retry too) starts with no failed passwords and no lock.
    resetLockState(LOCKOUT);
    const login = await openLogin(page);
    await login.identifier.fill(LOCKOUT.email);
    await login.password.fill(`${LOCKOUT.password}x`);

    // Wrong passwords before the threshold: 401 and the Error alert, the form stays usable.
    const first = await submitAndRead(page, login);
    expect(first.status).toBe(401);
    expect(first.body.error.code).toBe(ERROR_CODES.INVALID_CREDENTIALS.code);
    const { threshold, lockMinutes } = first.body.error.details;
    expect(threshold).toBeGreaterThan(1);
    for (let attempt = 2; attempt < threshold; attempt += 1) {
      await expect(login.submit).toBeEnabled();
      const res = await submitAndRead(page, login);
      expect(res.status, `attempt ${attempt}`).toBe(401);
      await expect(login.alert).toContainText(authMessages.errors.invalidCredentials);
    }

    // The threshold-th wrong password: 423 ACCOUNT_LOCKED and the Locked state.
    await expect(login.submit).toBeEnabled();
    const locked = await submitAndRead(page, login);
    expect(locked.status).toBe(423);
    const { error } = locked.body;
    expect(error.code).toBe(ERROR_CODES.ACCOUNT_LOCKED.code);
    expect(error.details).toMatchObject({ threshold, lockMinutes });
    expect(error.details.unlockTime).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    // The body on screen is the shared lockedText filled with the API's threshold and unlockTime.
    expect(error.message).toBe(
      formatMessage(authMessages.alerts.lockedText, {
        count: threshold,
        time: error.details.unlockTime,
      }),
    );
    await expectLocked(login, error);
    await expect(login.alert).toContainText(error.details.unlockTime);
    // The clicked Log in is disabled: the focus goes to the identifier.
    await expect(login.identifier).toBeFocused();
    // Enter in the identifier sends nothing while locked.
    const sent = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === LOGIN_PATH) sent.push(r);
    });
    await login.identifier.press('Enter');
    await expect(login.submit).toBeDisabled();
    expect(sent).toHaveLength(0);

    // During the lock the right password is refused too (a fresh page: Log in is enabled again).
    const fresh = await openLogin(page);
    await fresh.identifier.fill(LOCKOUT.staffId);
    await fresh.password.fill(LOCKOUT.password);
    const during = await submitAndRead(page, fresh);
    expect(during.status).toBe(423);
    expect(during.body.error.code).toBe(ERROR_CODES.ACCOUNT_LOCKED.code);
    // Attempts during the lock do not move the unlock time.
    expect(during.body.error.details.unlockAt).toBe(error.details.unlockAt);
    expect(during.body.error.details.unlockTime).toBe(error.details.unlockTime);
    await expectLocked(fresh, during.body.error);
    await expect(fresh.alert).toContainText(error.details.unlockTime);
    await expect(page).toHaveURL((url) => url.pathname === '/login');
  });

  // Visual baselines (full page) and no horizontal scroll for the Locked state, at the Figma frame
  // size and the responsive sizes. A real lock's unlock time changes every run, so the screenshot
  // uses a stubbed 423 with the Figma sample time; its body is the backend contract (README
  // Interfaces), built from the shared messages. The real 423 is covered by the journey above.
  // The 1440 x 1000 state was checked against Figma 289:15283 in the frontend stage
  // (docs/execution/auth/screenshots/AUTH-003/).
  for (const { width, height } of [
    { width: 1440, height: 1000 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 375, height: 812 },
  ]) {
    test(`Locked state: visual and no horizontal scroll at ${width}x${height}`, async ({
      page,
    }) => {
      const threshold = 5;
      const lockMinutes = 5;
      await page.route(`**${LOGIN_PATH}`, (route) =>
        route.fulfill({
          status: 423,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: {
              code: ERROR_CODES.ACCOUNT_LOCKED.code,
              message: formatMessage(authMessages.alerts.lockedText, {
                count: threshold,
                time: FIGMA_UNLOCK_TIME,
              }),
              details: {
                unlockAt: new Date(Date.now() + lockMinutes * 60_000).toISOString(),
                unlockTime: FIGMA_UNLOCK_TIME,
                lockMinutes,
                threshold,
              },
            },
          }),
        }),
      );
      await page.setViewportSize({ width, height });
      const login = await openLogin(page);
      await login.logIn({
        identifier: FIGMA_IDENTIFIER,
        password: FIGMA_PASSWORD,
        keepLoggedIn: true,
      });
      await expect(login.alert).toContainText(
        formatMessage(authMessages.alerts.lockedTitle, { minutes: lockMinutes }),
      );
      await expect(login.submit).toBeDisabled();
      // The focus moves to the identifier after a 423; Figma's frame shows no focus ring.
      await expect(login.identifier).toBeFocused();
      await login.identifier.blur();

      expect(await login.hasNoHorizontalScroll()).toBe(true);
      await expect(page).toHaveScreenshot(`login-locked-${width}x${height}.png`, {
        fullPage: true,
      });
    });
  }
});
