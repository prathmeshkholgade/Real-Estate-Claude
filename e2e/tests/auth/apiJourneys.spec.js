// AUTH-010: API journeys of the flows that have no screens yet (AUTH-Q-002, AUTH-Q-004): forgot
// -> reset (AUTH-007), invitation -> accept (AUTH-008) and the platform portal (AUTH-009). They run
// in the same Playwright suite against the same e2e API and *_test database, straight on the API
// port with an explicit Host header (fixtures/portal.js apiRequestWithHost), so each request is on
// the portal it names. Links and codes come from the test-only hooks (NODE_ENV=test), the
// invitation from the real createInvitation (fixtures/create-invitation.mjs; it has no product
// route). One fixture account per journey, restored at the start of every attempt (CI retries).
// AUTH-TC rows in docs/execution/auth/TEST-CASES.md.
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { authMessages, ERROR_CODES } from '@real-estate/shared';
import { latestCode } from '../../pages/auth/TwoStepPage.page.js';
import { restoreAccount } from '../../fixtures/accountLock.js';
import { createInvitationFor } from '../../fixtures/invitation.js';
import {
  apiRequestWithHost,
  BASE_DOMAIN,
  PLATFORM_HOST,
  portalHost,
} from '../../fixtures/portal.js';
import { latestResetLink } from '../../fixtures/testHooks.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_STAFF_RESET: RESET,
  E2E_STAFF_INVITED: INVITED,
  E2E_ADMIN_INVITER: INVITER,
  E2E_STAFF_PLATFORM_PROBE: SCHOOL_STAFF,
  E2E_SUPER_ADMIN: SUPER_ADMIN,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

// The bare base domain is the default school (Greenfield) in the e2e API (playwright.config.js).
const SCHOOL_HOST = BASE_DOMAIN;
const post = (host, pathname, body, headers) =>
  apiRequestWithHost({ method: 'POST', pathname, host, body, headers });
const refreshTokenOf = (res) => {
  const cookies = [res.headers['set-cookie'] ?? []].flat();
  const cookie = cookies.find((c) => c.startsWith('refresh_token='));
  return cookie ? cookie.split(';')[0].slice('refresh_token='.length) : null;
};
const logIn = (host, identifier, password, keepLoggedIn = false) =>
  post(host, '/api/auth/login', { identifier, password, keepLoggedIn });
const refresh = (host, token) =>
  post(host, '/api/auth/refresh', undefined, { Cookie: `refresh_token=${token}` });

test.describe('AUTH-010 API journeys (no screens yet)', () => {
  test('forgot -> reset: the link from the test hook sets a new password; the old one fails and every session ends', async ({
    request,
  }) => {
    restoreAccount(RESET);
    // Two sessions with the old password (one kept, one browser-session).
    const kept = await logIn(SCHOOL_HOST, RESET.email, RESET.password, true);
    const plain = await logIn(SCHOOL_HOST, RESET.staffId, RESET.password);
    expect([kept.status, plain.status]).toEqual([200, 200]);
    const sessions = [refreshTokenOf(kept), refreshTokenOf(plain)];
    expect(sessions.every(Boolean)).toBe(true);

    const startedAt = new Date().toISOString();
    const forgot = await post(SCHOOL_HOST, '/api/auth/password/forgot', {
      identifier: RESET.staffId,
    });
    expect(forgot.status).toBe(200);
    expect(forgot.json.data.message).toBe(authMessages.success.forgotPassword);
    const { link, token } = await latestResetLink(request, RESET.email, { after: startedAt });
    // The link is on the account's own school portal (AUTH-007).
    const url = new URL(link);
    expect(url.hostname).toBe(portalHost(GREENFIELD.slug));
    expect(url.pathname).toBe('/reset-password');

    const newPassword = `${RESET.password}New`;
    const reset = await post(SCHOOL_HOST, '/api/auth/password/reset', {
      token,
      password: newPassword,
      confirmPassword: newPassword,
    });
    expect(reset.status).toBe(200);
    expect(reset.json.data.message).toBe(authMessages.success.passwordReset);
    // No auto-login: no refresh cookie.
    expect(refreshTokenOf(reset)).toBeNull();

    // Every session made with the old password has ended.
    for (const session of sessions) {
      const res = await refresh(SCHOOL_HOST, session);
      expect(res.status).toBe(401);
      expect(res.json.error.code).toBe(ERROR_CODES.SESSION_EXPIRED.code);
    }
    // The old password fails, the new one signs in.
    const old = await logIn(SCHOOL_HOST, RESET.email, RESET.password);
    expect(old.status).toBe(401);
    expect(old.json.error.code).toBe(ERROR_CODES.INVALID_CREDENTIALS.code);
    const fresh = await logIn(SCHOOL_HOST, RESET.email, newPassword);
    expect(fresh.status).toBe(200);
    expect(fresh.json.data.status).toBe('signed_in');
    // The link is single-use.
    const again = await post(SCHOOL_HOST, '/api/auth/password/reset', {
      token,
      password: `${newPassword}2`,
      confirmPassword: `${newPassword}2`,
    });
    expect(again.status).toBe(400);
    expect(again.json.error.code).toBe(ERROR_CODES.LINK_INVALID.code);
  });

  test('invitation -> accept: the invited account sets its first password, then signs in', async () => {
    // A password-less account again on every attempt (the seeded state).
    restoreAccount(INVITED);
    const before = await logIn(SCHOOL_HOST, INVITED.email, 'AnyPassword1');
    expect(before.status).toBe(401);
    expect(before.json.error.code).toBe(ERROR_CODES.INVALID_CREDENTIALS.code);

    const invitation = createInvitationFor(INVITED, INVITER);
    const url = new URL(invitation.link);
    expect(url.hostname).toBe(portalHost(GREENFIELD.slug));
    expect(url.pathname).toBe('/accept-invitation');

    // An invitation token is refused by the reset endpoint (its own flow, AUTH-BR-38).
    const password = 'E2eInvitedFirst2026';
    const wrongFlow = await post(SCHOOL_HOST, '/api/auth/password/reset', {
      token: invitation.token,
      password,
      confirmPassword: password,
    });
    expect(wrongFlow.status).toBe(400);
    expect(wrongFlow.json.error.code).toBe(ERROR_CODES.LINK_INVALID.code);

    const accepted = await post(SCHOOL_HOST, '/api/auth/invitation/accept', {
      token: invitation.token,
      password,
      confirmPassword: password,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.json.data.message).toBe(authMessages.success.passwordSet);
    expect(refreshTokenOf(accepted)).toBeNull();

    const signedIn = await logIn(SCHOOL_HOST, INVITED.staffId, password);
    expect(signedIn.status).toBe(200);
    expect(signedIn.json.data.user).toMatchObject({
      email: INVITED.email,
      roles: [INVITED.roleCode],
    });
    // Single use.
    const again = await post(SCHOOL_HOST, '/api/auth/invitation/accept', {
      token: invitation.token,
      password: `${password}2`,
      confirmPassword: `${password}2`,
    });
    expect(again.status).toBe(400);
    expect(again.json.error.code).toBe(ERROR_CODES.LINK_INVALID.code);
  });

  test('platform portal: the super admin signs in on admin.localhost with the code; /me has no school; a school account is refused there', async ({
    request,
  }) => {
    const startedAt = new Date().toISOString();
    const step = await logIn(PLATFORM_HOST, SUPER_ADMIN.email, SUPER_ADMIN.password);
    expect(step.status).toBe(200);
    // A super admin always gets the two-step (BR-LOG-03).
    expect(step.json.data.status).toBe('two_step_required');
    const { code } = await latestCode(request, SUPER_ADMIN.mobile, { after: startedAt });
    const verified = await post(PLATFORM_HOST, '/api/auth/two-step/verify', {
      challengeToken: step.json.data.challengeToken,
      code,
    });
    expect(verified.status).toBe(200);
    const { accessToken, user } = verified.json.data;
    expect(user).toMatchObject({
      email: SUPER_ADMIN.email,
      schoolId: null,
      school: null,
      roles: [SUPER_ADMIN.roleCode],
    });
    expect(refreshTokenOf(verified)).toBeTruthy();

    const auth = { Authorization: `Bearer ${accessToken}` };
    const me = await apiRequestWithHost({
      pathname: '/api/auth/me',
      host: PLATFORM_HOST,
      headers: auth,
    });
    expect(me.status).toBe(200);
    expect(me.json.data).toMatchObject({ email: SUPER_ADMIN.email, schoolId: null, school: null });
    // The platform token is not valid on a school portal.
    const onSchool = await apiRequestWithHost({
      pathname: '/api/auth/me',
      host: SCHOOL_HOST,
      headers: auth,
    });
    expect(onSchool.status).toBe(401);
    expect(onSchool.json.error.code).toBe(ERROR_CODES.UNAUTHORIZED.code);

    // A school account (right password) is refused on the platform portal, by email and staff ID,
    // with the same answer as a wrong password.
    for (const identifier of [SCHOOL_STAFF.email, SCHOOL_STAFF.staffId]) {
      const refused = await logIn(PLATFORM_HOST, identifier, SCHOOL_STAFF.password);
      expect(refused.status, identifier).toBe(401);
      expect(refused.json.error.code).toBe(ERROR_CODES.INVALID_CREDENTIALS.code);
    }
    // Forgot password is school-only (super admin reset is a later ticket).
    const forgot = await post(PLATFORM_HOST, '/api/auth/password/forgot', {
      identifier: SUPER_ADMIN.email,
    });
    expect(forgot.status).toBe(404);
    expect(forgot.json.error.code).toBe(ERROR_CODES.SCHOOL_NOT_FOUND.code);
  });
});
