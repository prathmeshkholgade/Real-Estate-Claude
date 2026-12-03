import { expect } from '@playwright/test';
import { E2E_API_URL } from '../env.js';

/**
 * The latest reset link the API "emailed" to `email`, through the test-only hook
 * GET /api/test/password/latest-reset-link/:email on the API port (NODE_ENV=test with
 * ENABLE_TEST_HOOKS only, loopback only; AUTH-007). Waits until a link sent after `after` (an ISO
 * time, exclusive) exists. -> { link, token, sentAt }
 */
export const latestResetLink = async (request, email, { after = null } = {}) => {
  const url = `${E2E_API_URL}/api/test/password/latest-reset-link/${encodeURIComponent(email)}`;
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
