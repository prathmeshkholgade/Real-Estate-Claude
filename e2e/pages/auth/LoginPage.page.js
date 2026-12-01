// page.evaluate callbacks run in the browser.
/* global document, window */
import { expect } from '@playwright/test';

// AD-LOG-01 Login / Default (route /login). Locators by role and label only.
export class LoginPage {
  constructor(page) {
    this.page = page;
    this.brandPanel = page.getByRole('complementary');
    this.card = page.getByRole('form', { name: 'Log in' });
    this.heading = page.getByRole('heading', { level: 1, name: 'Log in' });
    this.identifier = page.getByLabel('Email or staff ID');
    this.password = page.getByLabel('Password', { exact: true });
    this.showPassword = page.getByRole('button', { name: 'Show password' });
    this.keepLoggedIn = page.getByRole('checkbox', { name: 'Keep me logged in' });
    this.forgotPassword = page.getByRole('button', { name: 'Forgot password?' });
    this.submit = page.getByRole('button', { name: 'Log in' });
  }

  /** Opens /login on the default host, or on `url` (a school's portal host, fixtures/portal.js). */
  async goto(url = '/login') {
    await this.page.goto(url);
  }

  /** Waits until the branding has loaded and the web fonts are ready (stable screenshots). */
  async waitForBranding(schoolName) {
    await expect(this.brandPanel.getByText(schoolName, { exact: true })).toBeVisible();
    await expect(this.brandPanel).not.toHaveAttribute('aria-busy', 'true');
    await this.page.evaluate(() => document.fonts.ready);
  }

  /** True when the page is not wider than the viewport (no horizontal scroll). */
  hasNoHorizontalScroll() {
    return this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  }
}
