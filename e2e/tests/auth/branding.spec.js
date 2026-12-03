// AUTH-001: the school's branding on its portal (/login, Figma AD-LOG-01 Login / Default).
// Data: the Greenfield sample school (backend/src/seeders/sample) and the e2e fixture school
// without a current session (e2e/fixtures/seeders), both reset by e2e/global-setup.js.
// AUTH-TC-093..100 and AUTH-TC-105 in docs/execution/auth/TEST-CASES.md. Other schools are opened
// on their real portal host (http://<slug>.localhost:<web port>/login), with no request routing.
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { commonMessages, ERROR_CODES } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { apiGetWithHost, portalHost, portalUrl } from '../../fixtures/portal.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  SCHOOL: NO_SESSION,
} = require('../../fixtures/seeders/20261201120000-e2e-no-session-school.cjs');

const SESSION_LABEL = '2026–2027';
const GREENFIELD_DESCRIPTION =
  'School administration portal for students, staff, attendance, notices and transport — ' +
  `session ${SESSION_LABEL}.`;

test.describe('AUTH-001 school branding on /login', () => {
  test('shows the default school (Greenfield) branding next to the login card', async ({
    page,
  }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForBranding(GREENFIELD.name);

    // Brand panel: short-name wordmark, name, description with the session label, access note.
    await expect(login.brandPanel.getByText(GREENFIELD.short_name, { exact: true })).toBeVisible();
    await expect(login.brandPanel.getByText(GREENFIELD_DESCRIPTION, { exact: true })).toBeVisible();
    await expect(login.brandPanel.getByText(GREENFIELD.access_note, { exact: true })).toBeVisible();

    // Login card, by role and label.
    await expect(login.card).toBeVisible();
    await expect(login.heading).toBeVisible();
    await expect(
      login.card.getByText(`Use your ${GREENFIELD.short_name} staff email or staff ID.`),
    ).toBeVisible();
    await expect(login.identifier).toBeVisible();
    await expect(login.identifier).toHaveValue('');
    await expect(login.password).toHaveAttribute('type', 'password');
    await expect(login.showPassword).toBeVisible();
    await expect(login.keepLoggedIn).not.toBeChecked();
    await expect(login.forgotPassword).toBeVisible();
    await expect(login.submit).toBeVisible();
    await expect(
      login.card.getByText('Protected by two-step verification for admin roles.'),
    ).toBeVisible();
  });

  test('the branding API answers the default school through the web proxy', async ({ request }) => {
    const res = await request.get('/api/schools/current/branding');
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: {
        slug: GREENFIELD.slug,
        name: GREENFIELD.name,
        shortName: GREENFIELD.short_name,
        logoUrl: null,
        primaryColor: GREENFIELD.primary_color,
        portalDescription: GREENFIELD.portal_description,
        accessNote: GREENFIELD.access_note,
        currentSession: { name: SESSION_LABEL },
      },
    });
  });

  test('a school with no current academic session shows no session label', async ({ page }) => {
    const api = await apiGetWithHost('/api/schools/current/branding', portalHost(NO_SESSION.slug));
    expect(api.status).toBe(200);
    expect(JSON.parse(api.body).data.currentSession).toBeNull();

    const login = new LoginPage(page);
    await login.goto(portalUrl(NO_SESSION.slug, '/login'));
    await login.waitForBranding(NO_SESSION.name);
    expect(new URL(page.url()).hostname).toBe(portalHost(NO_SESSION.slug));

    await expect(
      login.brandPanel.getByText(NO_SESSION.portal_description, { exact: true }),
    ).toBeVisible();
    await expect(login.brandPanel).not.toContainText(/session/i);
    await expect(login.brandPanel.getByText(NO_SESSION.access_note, { exact: true })).toBeVisible();
  });

  test('an unknown school shows the not-found page', async ({ page }) => {
    const api = await apiGetWithHost('/api/schools/current/branding', portalHost('nope-school'));
    expect(api.status).toBe(404);
    expect(JSON.parse(api.body).error.code).toBe(ERROR_CODES.SCHOOL_NOT_FOUND.code);

    await page.goto(portalUrl('nope-school', '/login'));
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByText(commonMessages.routeNotFound)).toBeVisible();
    await expect(page.getByRole('form', { name: 'Log in' })).toHaveCount(0);
  });

  test('greenfield.localhost, the school subdomain, opens the Greenfield portal', async ({
    page,
  }) => {
    const brandingResponse = page.waitForResponse('**/api/schools/current/branding');
    const login = new LoginPage(page);
    await login.goto(portalUrl(GREENFIELD.slug, '/login'));
    expect((await brandingResponse).status()).toBe(200);
    await login.waitForBranding(GREENFIELD.name);
    await expect(login.brandPanel.getByText(GREENFIELD_DESCRIPTION, { exact: true })).toBeVisible();
    expect(new URL(page.url()).hostname).toBe(portalHost(GREENFIELD.slug));
  });

  // Visual baselines (full page) and no horizontal scroll at the Figma frame size and the
  // responsive sizes of the ticket. The 1440 x 1000 page was checked against Figma 263:2 in the
  // frontend stage (docs/execution/auth/screenshots/AUTH-001/).
  for (const { width, height } of [
    { width: 1440, height: 1000 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 375, height: 812 },
  ]) {
    test(`visual and no horizontal scroll at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const login = new LoginPage(page);
      await login.goto();
      await login.waitForBranding(GREENFIELD.name);

      expect(await login.hasNoHorizontalScroll()).toBe(true);
      await expect(page).toHaveScreenshot(`login-${width}x${height}.png`, { fullPage: true });
    });
  }
});
