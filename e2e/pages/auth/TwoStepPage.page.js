// page.evaluate callbacks run in the browser.
/* global document, window */
import { expect } from '@playwright/test';
import { E2E_API_URL } from '../../env.js';

// AD-LOG-02 Two-step verification (route /login/verify): Default, Verifying, Success, Wrong code,
// Code expired, Resend. Locators by role and label.
export class TwoStepPage {
  constructor(page) {
    this.page = page;
    this.brandPanel = page.getByRole('complementary');
    this.card = page.getByRole('form', { name: 'Enter the 6-digit code' });
    this.heading = page.getByRole('heading', { level: 1, name: 'Enter the 6-digit code' });
    this.code = page.getByLabel('Verification code');
    this.verify = page.getByRole('button', { name: 'Verify code' });
    this.resend = page.getByRole('button', { name: /^Resend code/ });
    // Success, Code expired and Resend: the alert above the field (error tone = role alert).
    this.alert = this.card.getByRole('alert');
    this.status = this.card.getByRole('status');
  }

  /** The subtitle under the title (masked mobile and full name). */
  subtitle() {
    return this.heading.locator('xpath=following-sibling::p[1]');
  }

  /** The field message linked to the code input by aria-describedby. */
  fieldError() {
    return this.code.evaluate((el) => {
      const id = el.getAttribute('aria-describedby');
      return id ? (document.getElementById(id)?.textContent ?? null) : null;
    });
  }

  /** Lines (title, body) of an alert locator as shown on screen. */
  static lines(alert) {
    return alert.locator('p').allTextContents();
  }

  /** Types the code and presses Verify code. */
  async submitCode(code) {
    await this.code.fill(code);
    await this.verify.click();
  }

  /** True when the page is not wider than the viewport (no horizontal scroll). */
  hasNoHorizontalScroll() {
    return this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  }
}

/**
 * The latest SMS code the API "sent" to `mobile` (E.164), through the test-only hook
 * GET /api/test/two-step/latest-code/:mobile on the API port (NODE_ENV=test only).
 * Waits until a code newer than `after` (an ISO time, exclusive) exists. Returns { code, sentAt }.
 */
export const latestCode = async (request, mobile, { after = null } = {}) => {
  const url = `${E2E_API_URL}/api/test/two-step/latest-code/${encodeURIComponent(mobile)}`;
  let found = null;
  await expect
    .poll(
      async () => {
        const res = await request.get(url);
        if (!res.ok()) return false;
        const { data } = await res.json();
        if (after && Date.parse(data.sentAt) <= Date.parse(after)) return false;
        found = data;
        return true;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  return found;
};
