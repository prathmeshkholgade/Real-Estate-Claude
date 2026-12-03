// AUTH-010 parity sweep: every field of the auth forms with a screen (AD-LOG-01 Login: Email or
// staff ID, Password; AD-LOG-02 Two-step: Verification code) rejects each kind of invalid input
// with the exact shared message (@real-estate/shared authMessages) under the field, both from the
// form's own check (shared Joi schema, no request) and from the API's 422 error.fields (the request
// body changed on the way, so only the server answers), including wrong JSON types and missing
// keys on the server. The exact inputs already proven in login.spec.js and twoStep.spec.js (empty
// identifier and password on the client; `teacher@`, an empty password and keepLoggedIn `maybe` on
// the server; an empty code and `12ab56` on the client, `12ab56` on the server) are not repeated;
// the same messages appear here for other inputs (for example a 5-digit code). Page objects:
// e2e/pages/auth. AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, ERROR_CODES } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { TwoStepPage } from '../../pages/auth/TwoStepPage.page.js';
import { resetLockState } from '../../fixtures/accountLock.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_ADMIN_SWEEP: SWEEP,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const LOGIN_PATH = '/api/auth/login';
const VERIFY_PATH = '/api/auth/two-step/verify';
const m = authMessages;
// A valid-looking identifier of no account: the server cases never reach an account.
const NO_ACCOUNT = 'sweep.nobody@greenfield.example';
const LONG_EMAIL = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}.io`;

// [field, typed value, shared message]
const LOGIN_CLIENT_CASES = [
  ['identifier', 'teacher@', m.identifier.emailInvalid],
  ['identifier', LONG_EMAIL, m.identifier.emailMax],
  ['identifier', 'GIS 0001', m.identifier.staffIdInvalid],
  ['identifier', 'GIS_0001', m.identifier.staffIdInvalid],
  ['identifier', 'A'.repeat(21), m.identifier.staffIdMax],
  ['identifier', '   ', m.identifier.required],
  ['password', 'p'.repeat(73), m.loginPassword.max],
];
// A key left out of the body (Joi any.required).
const MISSING = Symbol('missing');
/** The intercepted body with `field` set to `value`, or without `field` for MISSING. */
const withValue = (body, field, value) => {
  const next = { ...body };
  if (value === MISSING) delete next[field];
  else next[field] = value;
  return JSON.stringify(next);
};
const label = (field, value) => `${field}=${value === MISSING ? '(missing)' : String(value)}`;
// [field, value sent in the body, shared message]
const LOGIN_SERVER_CASES = [
  ['identifier', 123, m.identifier.required],
  ['identifier', MISSING, m.identifier.required],
  ['password', 123, m.loginPassword.required],
  ['password', MISSING, m.loginPassword.required],
  ['identifier', '', m.identifier.required],
  ['identifier', LONG_EMAIL, m.identifier.emailMax],
  ['identifier', 'GIS 0001', m.identifier.staffIdInvalid],
  ['identifier', 'A'.repeat(21), m.identifier.staffIdMax],
  ['password', 'p'.repeat(73), m.loginPassword.max],
];

const openLogin = async (page) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  return login;
};

/** The message linked to `input` (aria-describedby) is visible on screen with exactly `message`. */
const expectOnScreen = async (page, input, message) => {
  const id = await input.getAttribute('aria-describedby');
  expect(id).toBeTruthy();
  const shown = page.locator(`[id="${id}"]`);
  await expect(shown).toBeVisible();
  await expect(shown).toHaveText(message);
};

const countRequests = (page, pathname) => {
  const sent = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === pathname) sent.push(r);
  });
  return sent;
};

test.describe('AUTH-010 parity sweep: shared messages on screen', () => {
  test('Login, client: each invalid identifier and password shows its shared message, no request', async ({
    page,
  }) => {
    const sent = countRequests(page, LOGIN_PATH);
    const login = await openLogin(page);
    const input = { identifier: login.identifier, password: login.password };
    for (const [field, value, message] of LOGIN_CLIENT_CASES) {
      // The other field holds a valid value, so only this field's message is expected.
      await login.identifier.fill(field === 'identifier' ? value : NO_ACCOUNT);
      await login.password.fill(field === 'password' ? value : 'Valid1234');
      await login.submit.click();
      await expect(input[field], `${field}=${value}`).toHaveAttribute('aria-invalid', 'true');
      await expect.poll(() => login.fieldError(input[field]), `${field}=${value}`).toBe(message);
      await expectOnScreen(page, input[field], message);
      const other = field === 'identifier' ? login.password : login.identifier;
      await expect(other).not.toHaveAttribute('aria-invalid', 'true');
    }
    expect(sent).toHaveLength(0);
  });

  test('Login, server: the API 422 error.fields messages are shown unchanged under the field', async ({
    page,
  }) => {
    const login = await openLogin(page);
    const input = { identifier: login.identifier, password: login.password };
    for (const [field, value, message] of LOGIN_SERVER_CASES) {
      await page.route(`**${LOGIN_PATH}`, (route) =>
        route.continue({
          postData: withValue(route.request().postDataJSON(), field, value),
        }),
      );
      const response = page.waitForResponse((r) => new URL(r.url()).pathname === LOGIN_PATH);
      await login.logIn({ identifier: NO_ACCOUNT, password: 'Valid1234' });
      const res = await response;
      expect(res.status(), label(field, value)).toBe(422);
      const { error } = await res.json();
      expect(error.code).toBe(ERROR_CODES.VALIDATION_ERROR.code);
      expect(error.fields).toEqual({ [field]: [message] });
      await expect.poll(() => login.fieldError(input[field]), label(field, value)).toBe(message);
      await expectOnScreen(page, input[field], message);
      await expect(login.alert).toHaveCount(0);
      await page.unroute(`**${LOGIN_PATH}`);
    }
  });

  test('Two-step code, client and server: each invalid code shows its shared message under the field', async ({
    page,
  }) => {
    test.setTimeout(60_000); // the real login may wait for the disk (see journeys.spec.js)
    // The sweep's own admin account; the validation answers never use up a try.
    resetLockState(SWEEP);
    const login = await openLogin(page);
    await login.logIn({ identifier: SWEEP.email, password: SWEEP.password });
    const twoStep = new TwoStepPage(page);
    await expect(twoStep.heading).toBeVisible({ timeout: 30_000 });
    const sent = countRequests(page, VERIFY_PATH);

    // Client (shared twoStepVerifySchema): spaces only, too short, too long.
    for (const [value, message] of [
      ['      ', m.code.required],
      ['12345', m.code.invalid],
      ['1234567', m.code.invalid],
      ['12 456', m.code.invalid],
    ]) {
      await twoStep.submitCode(value);
      await expect.poll(() => twoStep.fieldError(), `code=${value}`).toBe(message);
      await expect(twoStep.code).toHaveAttribute('aria-invalid', 'true');
      await expectOnScreen(page, twoStep.code, message);
    }
    expect(sent).toHaveLength(0);

    // Server: the body's code is changed on the way (empty, too short, a number, left out).
    for (const [value, message] of [
      ['', m.code.required],
      ['12345', m.code.invalid],
      [123456, m.code.invalid],
      [MISSING, m.code.required],
    ]) {
      await page.route(`**${VERIFY_PATH}`, (route) =>
        route.continue({
          postData: withValue(route.request().postDataJSON(), 'code', value),
        }),
      );
      const response = page.waitForResponse((r) => new URL(r.url()).pathname === VERIFY_PATH);
      await twoStep.submitCode('123456');
      const res = await response;
      expect(res.status(), label('code', value)).toBe(422);
      expect((await res.json()).error.fields).toEqual({ code: [message] });
      await expect.poll(() => twoStep.fieldError(), label('code', value)).toBe(message);
      await expectOnScreen(page, twoStep.code, message);
      await expect(twoStep.card.getByRole('alert')).toHaveCount(0);
      await page.unroute(`**${VERIFY_PATH}`);
    }
    await expect(page).toHaveURL((url) => url.pathname === '/login/verify');
  });
});
