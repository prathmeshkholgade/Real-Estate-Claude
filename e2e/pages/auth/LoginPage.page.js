// page.evaluate callbacks run in the browser.
/* global document, window */
import { expect } from '@playwright/test';

// The bound of waitForBranding (every call, not only the first page load of a run): long enough
// for a page load through a busy, freshly started Vite dev server, short enough that a branding
// that never loads fails well inside the test timeout.
export const BRANDING_LOAD_MS = 15_000;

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

  /**
   * Waits until the branding has loaded and the web fonts are ready (stable screenshots).
   * The first page loads of a run go through the Vite dev server, which transforms the app's
   * modules on first request while several workers open pages at once; one run needed more than
   * the default 5 s here (STATUS follow-up, AUTH-010). The API itself answers the branding in a few
   * ms right after start (measured 2026-12-02), so the wait gets its own bound, BRANDING_LOAD_MS,
   * instead of the default: a branding that never comes (error, wrong school) still fails.
   */
  async waitForBranding(schoolName) {
    await expect(this.brandPanel.getByText(schoolName, { exact: true })).toBeVisible({
      timeout: BRANDING_LOAD_MS,
    });
    await expect(this.brandPanel).not.toHaveAttribute('aria-busy', 'true');
    await this.page.evaluate(() => document.fonts.ready);
  }

  /** True when the page is not wider than the viewport (no horizontal scroll). */
  hasNoHorizontalScroll() {
    return this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  }
}
