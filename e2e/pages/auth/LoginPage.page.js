// page.evaluate callbacks run in the browser.
/* global document, window */
import { expect } from '@playwright/test';

// AD-LOG-01 Login (route /login): Default, Field error, Error, Loading, Locked. Locators by role
// and label.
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
    // AD-LOG-01 / Error and / Locked: the alert above the fields.
    this.alert = this.card.getByRole('alert');
  }

  /** Types the credentials (and ticks Keep me logged in when asked), then presses Log in. */
  async logIn({ identifier = '', password = '', keepLoggedIn = false } = {}) {
    if (identifier) await this.identifier.fill(identifier);
    if (password) await this.password.fill(password);
    if (keepLoggedIn) await this.keepLoggedIn.check();
    await this.submit.click();
  }

  /** The alert's lines (title, then body) as shown on screen. */
  alertLines() {
    return this.alert.locator('p').allTextContents();
  }

  /** The field message linked to an input by aria-describedby (AD-LOG-01 / Field error). */
  fieldError(input) {
    return input.evaluate((el) => {
      const id = el.getAttribute('aria-describedby');
      return id ? (document.getElementById(id)?.textContent ?? null) : null;
    });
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
