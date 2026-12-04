// STU-001: the app shell (sidebar, top bar, user menu, phone drawer) around Home, in the browser.
// Data: the Greenfield sample school and the e2e teacher E2E_STAFF_PROTECTED (a read-only account:
// this spec only signs in and looks), reset by e2e/global-setup.js. The sidebar list belongs to the
// modules and grows with them, so no item is checked here: item filtering by permission is covered by
// the component tests (frontend/src/components/layout/__tests__).
// Screenshots of the shell at the four sizes are baselines; the 1440 one was compared with Figma
// AD-STU-01 (docs/execution/students/screenshots/STU-001/).
// page.evaluate callbacks run in the browser.
/* global document, window */
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { layoutMessages, ROLE_LABELS } from '@real-estate/shared';
import { LoginPage } from '../../pages/auth/LoginPage.page.js';
import { AppShellPage } from '../../pages/shell/AppShell.page.js';

const require = createRequire(import.meta.url);
const {
  SCHOOL: GREENFIELD,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');
const {
  E2E_STAFF_PROTECTED: TEACHER,
} = require('../../fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');

const isPath = (pathname) => (r) => new URL(r.url()).pathname === pathname;

/** Signs in on /login and waits for Home inside the shell. */
const signIn = async (page) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.waitForBranding(GREENFIELD.name);
  const answered = page.waitForResponse(isPath('/api/auth/login'), { timeout: 30_000 });
  await login.logIn({ identifier: TEACHER.email, password: TEACHER.password });
  expect((await answered).status()).toBe(200);
  const shell = new AppShellPage(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Real Estate' })).toBeVisible();
  await expect(shell.userMenuButton).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return shell;
};

test.describe('STU-001 app shell', () => {
  test.describe.configure({ timeout: 60_000 });

  test('the sign-in page is not in the shell', async ({ page }) => {
    await new LoginPage(page).goto();
    await expect(new LoginPage(page).heading).toBeVisible();
    const shell = new AppShellPage(page);
    await expect(shell.topBar).toHaveCount(0);
    await expect(shell.skipLink).toHaveCount(0);
  });

  test('Home is inside the shell: school brand, the person, the role and the school', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const shell = await signIn(page);

    await expect(shell.sidebar.getByText(GREENFIELD.short_name, { exact: true })).toBeVisible();
    await expect(shell.sidebar.getByText(TEACHER.fullName)).toBeVisible();
    await expect(shell.sidebar.getByText(ROLE_LABELS.teacher, { exact: true })).toBeVisible();
    await expect(shell.userMenuButton).toContainText(TEACHER.fullName);
    await expect(shell.userMenuButton).toContainText(`${ROLE_LABELS.teacher} · ${GREENFIELD.name}`);
    // The sidebar's list belongs to the modules (it grows with them): only the navigation is checked.
    await expect(shell.nav).toHaveCount(1);
    // No global search, no notifications.
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /notifications/i })).toHaveCount(0);
    await expect(shell.main).toContainText('The project foundation is running.');
  });

  test('the user menu has only Log out and works by keyboard', async ({ page }) => {
    const shell = await signIn(page);
    await shell.userMenuButton.focus();
    await page.keyboard.press('Enter');
    await expect(shell.logOutItem).toBeFocused();
    await expect(page.getByRole('menuitem')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(shell.userMenuButton).toBeFocused();
  });

  test('"Skip to content" is the first Tab stop and moves the focus to the page', async ({
    page,
  }) => {
    const shell = await signIn(page);
    // A fresh load (the session is restored), so the Tab key starts at the top of the document.
    await page.reload();
    await expect(shell.userMenuButton).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(shell.skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(shell.main).toBeFocused();
  });

  test('a laptop starts with the sidebar collapsed (72 px) and can expand it (240 px)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const shell = await signIn(page);
    await expect(shell.expandButton).toBeVisible();
    expect((await shell.sidebar.boundingBox()).width).toBe(72);

    await shell.expandButton.click();

    await expect(shell.collapseButton).toBeVisible();
    expect((await shell.sidebar.boundingBox()).width).toBe(240);
    expect(await shell.hasNoHorizontalScroll()).toBe(true);
  });

  test('1440 starts expanded (240 px) and can collapse', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const shell = await signIn(page);
    expect((await shell.sidebar.boundingBox()).width).toBe(240);
    await shell.collapseButton.click();
    expect((await shell.sidebar.boundingBox()).width).toBe(72);
    // In memory only: nothing about a person is written to browser storage (React Router keeps the
    // scroll positions of ScrollRestoration in sessionStorage, nothing else).
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    expect(
      await page.evaluate(() =>
        Object.keys(window.sessionStorage).filter((key) => key !== 'react-router-scroll-positions'),
      ),
    ).toEqual([]);
  });

  test('a phone has a drawer: opens by button, closes with Escape and returns the focus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const shell = await signIn(page);
    await expect(shell.sidebar).toHaveCount(0);

    await shell.openMenuButton.click();
    await expect(shell.drawer).toBeVisible();
    await expect(
      shell.drawer.getByRole('button', { name: layoutMessages.closeMenu }),
    ).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(shell.drawer).toHaveCount(0);
    await expect(shell.openMenuButton).toBeFocused();

    await shell.openMenuButton.click();
    await page.mouse.click(360, 400);
    await expect(shell.drawer).toHaveCount(0);
  });

  for (const { width, height } of [
    { width: 1440, height: 1000 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 375, height: 812 },
  ]) {
    test(`visual and no horizontal scroll at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const shell = await signIn(page);
      expect(await shell.hasNoHorizontalScroll()).toBe(true);
      await expect(page).toHaveScreenshot(`shell-${width}x${height}.png`, { fullPage: true });
    });
  }

  test('the drawer open at 375x812 (visual)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const shell = await signIn(page);
    await shell.openMenuButton.click();
    await expect(shell.drawer).toBeVisible();
    await expect(page).toHaveScreenshot('shell-drawer-375x812.png');
  });

  test('the area under the top bar has the default page background, the top bar stays white', async ({
    page,
  }) => {
    const shell = await signIn(page);
    const colors = await page.evaluate(() => {
      const color = (el) => window.getComputedStyle(el).backgroundColor;
      return {
        main: color(document.querySelector('main').parentElement),
        topBar: color(document.querySelector('header')),
      };
    });
    expect(colors.main).toBe('rgb(248, 250, 252)');
    expect(colors.topBar).toBe('rgb(255, 255, 255)');
    await expect(shell.topBar).toBeVisible();
  });

  // The database allows 100 characters for a person and 150 for a school (AUTH db.md). The API
  // answers are stubbed (the startup refresh and the branding), no data is added. No page sets a
  // breadcrumb yet, so a long breadcrumb is covered by the component tests and checked by eye.
  const LONG_PERSON = `Venkatanarasimharajuvaripeta ${'Subramaniam '.repeat(5)}Iyer`.slice(0, 100);
  const LONG_SCHOOL =
    `Saraswati Vidya Mandir Senior Secondary International Residential School ${'and Junior College '.repeat(4)}`.slice(
      0,
      150,
    );
  for (const { width, height } of [
    { width: 1280, height: 720 },
    { width: 800, height: 700 },
    { width: 375, height: 812 },
  ]) {
    test(`a 100-character name and a 150-character school do not scroll sideways at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.route('**/api/auth/refresh', (route) =>
        route.fulfill({
          json: {
            success: true,
            data: {
              accessToken: 'stubbed-token',
              user: {
                id: 1,
                fullName: LONG_PERSON,
                email: 'long@example.test',
                staffId: 'GIS-LONG',
                mobileMasked: null,
                schoolId: 1,
                roles: ['admissions_officer'],
                permissions: [],
                school: {
                  id: 1,
                  slug: 'greenfield',
                  name: LONG_SCHOOL,
                  shortName: LONG_SCHOOL.slice(0, 40),
                  timeZone: 'Asia/Kolkata',
                },
              },
            },
          },
        }),
      );
      await page.goto('/');
      const shell = new AppShellPage(page);
      await expect(shell.userMenuButton).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      expect(await shell.hasNoHorizontalScroll()).toBe(true);
      // The button stays inside the window, and the full text is still in the page.
      const box = await shell.userMenuButton.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await expect(shell.userMenuButton).toHaveAttribute(
        'aria-label',
        new RegExp(LONG_PERSON.slice(0, 20)),
      );
      await expect(shell.userMenuButton).toContainText(LONG_SCHOOL);
      await expect(page).toHaveScreenshot(`shell-long-names-${width}x${height}.png`);
    });
  }
});
