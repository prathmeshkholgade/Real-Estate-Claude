import { test, expect } from '@playwright/test';
import { commonMessages } from '@real-estate/shared';
import { E2E_API_URL } from '../../env.js';

test.describe('smoke', () => {
  // Home is protected since AUTH-006: signed out, it opens /login (e2e/tests/auth/protectedRoute.spec.js).
  test('the app opens: signed out, "/" shows the Log in page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === '/login');
  });

  test('an unknown page shows NotFound with the shared message', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByText(commonMessages.routeNotFound)).toBeVisible();
  });

  test('the API health check answers directly and through the web proxy', async ({ request }) => {
    const expected = { success: true, data: { status: 'ok', database: 'up' } };

    const direct = await request.get(`${E2E_API_URL}/api/health`);
    expect(direct.status()).toBe(200);
    expect(await direct.json()).toEqual(expected);

    const proxied = await request.get('/api/health');
    expect(proxied.status()).toBe(200);
    expect(await proxied.json()).toEqual(expected);
  });
});
