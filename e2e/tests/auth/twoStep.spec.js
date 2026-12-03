// page.evaluate callbacks run in the browser.
/* global document, window */
// AUTH-004: admin sign-in with the SMS code (/login/verify, Figma AD-LOG-02 Two-step
// verification). The journeys run against the real API with their own admin fixture accounts
// (E2E_ADMIN_* in e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs) and read the code
// through the test-only hook (NODE_ENV=test). AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, commonMessages, ERROR_CODES, formatMessage } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { latestCode, TwoStepPage } from '../../pages/auth/TwoStepPage.page.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_ADMIN_SIGN_IN: SIGN_IN,
  E2E_ADMIN_WRONG_CODE: WRONG_CODE,
  E2E_ADMIN_RESEND: RESEND,
  E2E_ADMIN_PARITY: PARITY,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const LOGIN_PATH = '/api/auth/login';
const VERIFY_PATH = '/api/auth/two-step/verify';
const RESEND_PATH = '/api/auth/two-step/resend';
// The masked mobile as the API writes it (+91 + first 5 digits + ••••last digit).
const masked = (mobile) => `+91 ${mobile.slice(3, 8)} ••••${mobile.slice(-1)}`;
// A wrong 6-digit code: the right one with its last digit changed.
const otherCode = (code) => `${code.slice(0, 5)}${(Number(code[5]) + 1) % 10}`;

/** Logs in with an admin fixture account and waits for /login/verify. */
const logInAdmin = async (page, account) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  await login.logIn({ identifier: account.email, password: account.password });
  await expect(page).toHaveURL((url) => url.pathname === '/login/verify');
  const twoStep = new TwoStepPage(page);
  await expect(twoStep.heading).toBeVisible();
  return twoStep;
};

/** Presses Verify code and returns the API's answer. */
const verifyAndRead = async (page, twoStep, code) => {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === VERIFY_PATH);
  await twoStep.submitCode(code);
  const res = await response;
  return { status: res.status(), body: await res.json() };
};

const expectHome = async (page) => {
  await expect(page).toHaveURL((url) => url.pathname === '/');
  await expect(page.getByRole('heading', { level: 1, name: 'Real Estate' })).toBeVisible();
};

test.describe('AUTH-004 two-step verification on /login/verify', () => {
  test.describe('journeys (real API)', () => {
    test('admin login: password, the SMS code, the Verified state, then Home', async ({
      page,
      request,
    }) => {
      const startedAt = new Date().toISOString();
      const twoStep = await logInAdmin(page, SIGN_IN);

      await expect(twoStep.subtitle()).toHaveText(
        `We sent it by SMS to ${masked(SIGN_IN.mobile)} for ${SIGN_IN.fullName}. The code works for 5 minutes.`,
      );
      await expect(twoStep.resend).toBeDisabled();
      await expect(twoStep.resend).toHaveText(/^Resend code \(again in 0:[0-3]\d\)$/);
      // The challenge is memory only.
      expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
      expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);

      const { code } = await latestCode(request, SIGN_IN.mobile, { after: startedAt });
      const answer = await verifyAndRead(page, twoStep, code);

      expect(answer.status).toBe(200);
      expect(answer.body.data.status).toBe('signed_in');
      expect(await TwoStepPage.lines(twoStep.status)).toEqual([
        authMessages.alerts.verifiedTitle,
        authMessages.alerts.verifiedText,
      ]);
      await expectHome(page);
      expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    });

    test('a wrong code shows the tries left under the field; then the right code signs in', async ({
      page,
      request,
    }) => {
      const startedAt = new Date().toISOString();
      const twoStep = await logInAdmin(page, WRONG_CODE);
      const { code } = await latestCode(request, WRONG_CODE.mobile, { after: startedAt });

      const wrong = await verifyAndRead(page, twoStep, otherCode(code));

      expect(wrong.status).toBe(401);
      expect(wrong.body.error.code).toBe(ERROR_CODES.TWO_STEP_CODE_WRONG.code);
      expect(wrong.body.error.details.triesLeft).toBe(2);
      const message = formatMessage(authMessages.errors.codeWrong, { n: 2 });
      expect(wrong.body.error.message).toBe(message);
      await expect(twoStep.code).toHaveAttribute('aria-invalid', 'true');
      expect(await twoStep.fieldError()).toBe(message);
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(twoStep.code).toHaveValue(otherCode(code));

      const right = await verifyAndRead(page, twoStep, code);
      expect(right.status).toBe(200);
      await expectHome(page);
    });

    test('Resend code: the info alert, the countdown again, the older code refused, the new one works', async ({
      page,
      request,
    }) => {
      // Resend opens 30 s after the SMS (AUTH-BR-16): this journey waits for it on purpose.
      test.setTimeout(120_000);
      const startedAt = new Date().toISOString();
      const twoStep = await logInAdmin(page, RESEND);
      const first = await latestCode(request, RESEND.mobile, { after: startedAt });

      await expect(twoStep.resend).toBeEnabled({ timeout: 45_000 });
      await expect(twoStep.resend).toHaveText('Resend code');
      const response = page.waitForResponse((r) => new URL(r.url()).pathname === RESEND_PATH);
      await twoStep.resend.click();
      const res = await response;
      expect(res.status()).toBe(200);
      const sent = (await res.json()).data;

      const lines = await TwoStepPage.lines(twoStep.status);
      const [, time] = /^New code sent at (\d{1,2}:\d{2} (?:AM|PM))$/.exec(lines[0]) ?? [];
      expect(time).toBeTruthy();
      expect(lines).toEqual([
        formatMessage(authMessages.alerts.codeResentTitle, { time }),
        formatMessage(authMessages.alerts.codeResentText, { mobile: masked(RESEND.mobile) }),
      ]);
      expect(sent.mobileMasked).toBe(masked(RESEND.mobile));
      await expect(twoStep.resend).toBeDisabled();
      await expect(twoStep.resend).toHaveText(/^Resend code \(again in 0:(30|29|28)\)$/);
      await expect(twoStep.code).toHaveValue('');

      const second = await latestCode(request, RESEND.mobile, { after: first.sentAt });
      // The older code no longer works (unless the new one happens to be the same digits).
      if (second.code !== first.code) {
        const old = await verifyAndRead(page, twoStep, first.code);
        expect(old.status).toBe(401);
        expect(old.body.error.code).toBe(ERROR_CODES.TWO_STEP_CODE_WRONG.code);
        expect(await twoStep.fieldError()).toBe(old.body.error.message);
      }
      const right = await verifyAndRead(page, twoStep, second.code);
      expect(right.status).toBe(200);
      await expectHome(page);
    });

    test('validation parity: client and server show the same shared messages under the field', async ({
      page,
    }) => {
      const twoStep = await logInAdmin(page, PARITY);
      const sent = [];
      page.on('request', (r) => {
        if (new URL(r.url()).pathname === VERIFY_PATH) sent.push(r);
      });

      // Client (shared twoStepVerifySchema): no request is sent.
      await twoStep.verify.click();
      await expect(twoStep.code).toHaveAttribute('aria-invalid', 'true');
      expect(await twoStep.fieldError()).toBe(authMessages.code.required);
      await twoStep.submitCode('12ab56');
      await expect.poll(() => twoStep.fieldError()).toBe(authMessages.code.invalid);
      expect(sent).toHaveLength(0);

      // Server: the form sends a valid-looking code, the request body is changed on the way so only
      // the API's validation answers (422 error.fields.code), and the page shows it unchanged.
      await page.route(`**${VERIFY_PATH}`, (route) =>
        route.continue({
          postData: JSON.stringify({ ...route.request().postDataJSON(), code: '12ab56' }),
        }),
      );
      const answer = await verifyAndRead(page, twoStep, '123456');
      expect(answer.status).toBe(422);
      expect(answer.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR.code);
      expect(answer.body.error.message).toBe(commonMessages.invalidInput);
      expect(answer.body.error.fields).toEqual({ code: [authMessages.code.invalid] });
      await expect.poll(() => twoStep.fieldError()).toBe(authMessages.code.invalid);
      await expect(twoStep.card.getByRole('alert')).toHaveCount(0);
      await expect(page).toHaveURL((url) => url.pathname === '/login/verify');
    });
  });

  // Visual states with stubbed answers: these tests check layout only (what each state looks like);
  // the real API behaviour of each state is proven by the journeys above, the AUTH-010 journeys and
  // the RTL/supertest rows of AUTH-004.
  test.describe('visual states (stubbed answers)', () => {
    // Visual baselines (full page) and no horizontal scroll for Default and Wrong code, at the Figma
    // frame size and the responsive sizes. A real challenge's countdown and mobile change every run,
    // so the login and verify answers are stubbed with the Figma sample values (contract shapes
    // from the README "Interfaces", messages from shared) and the browser clock is fixed, so the
    // countdown text stays still. The real API is covered by the journeys above. The 1440 x 1000
    // states were checked against Figma 322:32637 and 322:32705 in the frontend stage
    // (docs/execution/auth/screenshots/AUTH-004/).
    const FIXED_NOW = new Date('2026-12-02T05:00:36.000Z');
    // The Resend state shows the browser's clock time: a fixed zone for every test of this describe
    // (the visual states only), so the baseline is the same on every machine.
    test.use({ timezoneId: 'Asia/Kolkata' });
    const stubLogin = (page, { resendInSeconds }) =>
      page.route(`**${LOGIN_PATH}`, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { Date: FIXED_NOW.toUTCString() },
          body: JSON.stringify({
            success: true,
            data: {
              status: 'two_step_required',
              challengeToken: 'f'.repeat(64),
              fullName: 'Meera Nair',
              mobileMasked: '+91 98450 ••••5',
              codeExpiresAt: new Date(FIXED_NOW.getTime() + 300_000).toISOString(),
              resendAvailableAt: new Date(
                FIXED_NOW.getTime() + resendInSeconds * 1000,
              ).toISOString(),
              triesLeft: 3,
            },
          }),
        }),
      );
    // clock 'fixed': Date.now() stays at FIXED_NOW (timers still run), so the countdown text stays
    // still. clock 'install': fake timers from FIXED_NOW, so a test can pause them (Success).
    const openStubbed = async (page, { width, height }, { resendInSeconds, clock = 'fixed' }) => {
      if (clock === 'install') await page.clock.install({ time: FIXED_NOW });
      else await page.clock.setFixedTime(FIXED_NOW);
      await stubLogin(page, { resendInSeconds });
      await page.setViewportSize({ width, height });
      const login = new LoginPage(page);
      await login.goto();
      await login.waitForBranding(GREENFIELD.name);
      await login.logIn({ identifier: 'meera.nair@greenfield.edu.in', password: 'Sample1234' });
      const twoStep = new TwoStepPage(page);
      await expect(twoStep.heading).toBeVisible();
      await expect(twoStep.brandPanel).not.toHaveAttribute('aria-busy', 'true');
      await page.evaluate(() => document.fonts.ready);
      return twoStep;
    };

    for (const size of [
      { width: 1440, height: 1000 },
      { width: 1366, height: 768 },
      { width: 1280, height: 720 },
      { width: 375, height: 812 },
    ]) {
      const { width, height } = size;
      test(`Default state: visual and no horizontal scroll at ${width}x${height}`, async ({
        page,
      }) => {
        const twoStep = await openStubbed(page, size, { resendInSeconds: 24 });
        await expect(twoStep.resend).toHaveText('Resend code (again in 0:24)');
        await twoStep.code.fill('482917');
        await twoStep.code.blur();

        expect(await twoStep.hasNoHorizontalScroll()).toBe(true);
        await expect(page).toHaveScreenshot(`two-step-default-${width}x${height}.png`, {
          fullPage: true,
        });
      });

      test(`Wrong code state: visual and no horizontal scroll at ${width}x${height}`, async ({
        page,
      }) => {
        const message = formatMessage(authMessages.errors.codeWrong, { n: 2 });
        await page.route(`**${VERIFY_PATH}`, (route) =>
          route.fulfill({
            status: 401,
            contentType: 'application/json',
            body: JSON.stringify({
              success: false,
              error: {
                code: ERROR_CODES.TWO_STEP_CODE_WRONG.code,
                message,
                details: { triesLeft: 2 },
              },
            }),
          }),
        );
        const twoStep = await openStubbed(page, size, { resendInSeconds: 0 });
        await twoStep.submitCode('482971');
        await expect.poll(() => twoStep.fieldError()).toBe(message);
        await expect(twoStep.resend).toBeEnabled();
        // The focus goes back to the field after a wrong code; Figma's frame shows no focus ring.
        await expect(twoStep.code).toBeFocused();
        await twoStep.code.blur();
        // The pointer leaves Verify code (Figma shows its default colour, not hover).
        await page.mouse.move(0, 0);

        expect(await twoStep.hasNoHorizontalScroll()).toBe(true);
        await expect(page).toHaveScreenshot(`two-step-wrong-code-${width}x${height}.png`, {
          fullPage: true,
        });
      });

      // AUTH-010: the other AD-LOG-02 states (Verifying 339:36214, Success 322:32933, Code expired
      // 322:32781, Resend 322:32856), compared at 1440 x 1000 in AUTH-004
      // (docs/execution/auth/screenshots/AUTH-004/); the baselines here add the four sizes.
      test(`Verifying state: visual and no horizontal scroll at ${width}x${height}`, async ({
        page,
      }) => {
        let release;
        const held = new Promise((resolve) => {
          release = resolve;
        });
        await page.route(`**${VERIFY_PATH}`, async (route) => {
          await held;
          await route.abort();
        });
        const twoStep = await openStubbed(page, size, { resendInSeconds: 24 });
        await twoStep.submitCode('482917');
        await expect(twoStep.verify).toHaveAttribute('aria-busy', 'true');
        await expect(twoStep.resend).toBeDisabled();
        await expect(twoStep.resend).toHaveText('Resend code (again in 0:24)');
        await page.mouse.move(0, 0);

        expect(await twoStep.hasNoHorizontalScroll()).toBe(true);
        await expect(page).toHaveScreenshot(`two-step-verifying-${width}x${height}.png`, {
          fullPage: true,
        });
        release();
      });

      test(`Success state: visual and no horizontal scroll at ${width}x${height}`, async ({
        page,
      }) => {
        await page.route(`**${VERIFY_PATH}`, (route) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              data: {
                status: 'signed_in',
                accessToken: 'e2e.stub.token',
                // The shape of a real verify answer (a Greenfield principal, copied from the e2e API
                // on 2026-12-02), with the Figma sample person.
                user: {
                  id: 101,
                  fullName: 'Meera Nair',
                  email: 'meera.nair@greenfield.edu.in',
                  staffId: 'GIS-STF-0001',
                  mobileMasked: '+91 98450 ••••5',
                  schoolId: 1,
                  roles: ['principal'],
                  permissions: [
                    'parents.create',
                    'parents.edit',
                    'parents.invite',
                    'parents.unlink',
                    'parents.view',
                    'roles.manage',
                    'roles.view',
                    'students.allocate_class',
                    'students.create',
                    'students.edit',
                    'students.import',
                    'students.manage_documents',
                    'students.promote',
                    'students.transfer',
                    'students.view',
                    'users.assign_roles',
                    'users.create',
                    'users.disable',
                    'users.edit',
                    'users.view',
                  ],
                  school: {
                    id: 1,
                    slug: GREENFIELD.slug,
                    name: GREENFIELD.name,
                    shortName: GREENFIELD.short_name,
                    timeZone: GREENFIELD.time_zone,
                  },
                },
              },
            }),
          }),
        );
        const twoStep = await openStubbed(page, size, { resendInSeconds: 0, clock: 'install' });
        await twoStep.code.fill('482917');
        // Home opens 1 s after Verified: the page's timers are paused first, so the state stays.
        // pauseAt must lie ahead of the page's clock when the call arrives: 5 s ahead (nothing on
        // the page is due within 5 s: Resend is already open and the code works for 5 minutes).
        const now = await page.evaluate(() => Date.now());
        await page.clock.pauseAt(now + 5_000);
        await twoStep.verify.click();
        await expect
          .poll(() => TwoStepPage.lines(twoStep.status))
          .toEqual([authMessages.alerts.verifiedTitle, authMessages.alerts.verifiedText]);
        await expect(page).toHaveURL((url) => url.pathname === '/login/verify');
        await page.mouse.move(0, 0);

        expect(await twoStep.hasNoHorizontalScroll()).toBe(true);
        await expect(page).toHaveScreenshot(`two-step-success-${width}x${height}.png`, {
          fullPage: true,
        });
      });

      test(`Code expired state: visual and no horizontal scroll at ${width}x${height}`, async ({
        page,
      }) => {
        await page.route(`**${VERIFY_PATH}`, (route) =>
          route.fulfill({
            status: 401,
            contentType: 'application/json',
            // The real answer: the shared error code and message, no details (README Interfaces;
            // errorHandler leaves out absent fields and details).
            body: JSON.stringify({
              success: false,
              error: {
                code: ERROR_CODES.TWO_STEP_CODE_EXPIRED.code,
                message: ERROR_CODES.TWO_STEP_CODE_EXPIRED.message,
              },
            }),
          }),
        );
        const twoStep = await openStubbed(page, size, { resendInSeconds: 0 });
        await twoStep.submitCode('482917');
        await expect
          .poll(() => TwoStepPage.lines(twoStep.alert))
          .toEqual([authMessages.errors.codeExpired, authMessages.alerts.codeExpiredText]);
        await expect(twoStep.code).toHaveValue('');
        await twoStep.code.blur();
        await page.mouse.move(0, 0);

        expect(await twoStep.hasNoHorizontalScroll()).toBe(true);
        await expect(page).toHaveScreenshot(`two-step-code-expired-${width}x${height}.png`, {
          fullPage: true,
        });
      });

      test(`Resend state: visual and no horizontal scroll at ${width}x${height}`, async ({
        page,
      }) => {
        await page.route(`**${RESEND_PATH}`, (route) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { Date: FIXED_NOW.toUTCString() },
            body: JSON.stringify({
              success: true,
              data: {
                codeSentAt: FIXED_NOW.toISOString(),
                codeExpiresAt: new Date(FIXED_NOW.getTime() + 300_000).toISOString(),
                resendAvailableAt: new Date(FIXED_NOW.getTime() + 30_000).toISOString(),
                resendsLeft: 4,
                mobileMasked: '+91 98450 ••••5',
              },
            }),
          }),
        );
        const twoStep = await openStubbed(page, size, { resendInSeconds: 0 });
        await expect(twoStep.resend).toBeEnabled();
        await twoStep.resend.click();
        // The time is the browser's (Asia/Kolkata, the describe's test.use above): 05:00 UTC is
        // 10:30 AM.
        await expect
          .poll(() => TwoStepPage.lines(twoStep.status))
          .toEqual([
            formatMessage(authMessages.alerts.codeResentTitle, { time: '10:30 AM' }),
            formatMessage(authMessages.alerts.codeResentText, { mobile: '+91 98450 ••••5' }),
          ]);
        await expect(twoStep.resend).toHaveText('Resend code (again in 0:30)');
        await twoStep.code.blur();
        await page.mouse.move(0, 0);

        expect(await twoStep.hasNoHorizontalScroll()).toBe(true);
        await expect(page).toHaveScreenshot(`two-step-resend-${width}x${height}.png`, {
          fullPage: true,
        });
      });
    }
  });
});
