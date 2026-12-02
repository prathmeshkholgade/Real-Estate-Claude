import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from '../env.js';

/**
 * Clears failed_login_count and locked_until of e2e fixture accounts (objects from
 * fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs) in the *_test database, through
 * fixtures/reset-account-lock.cjs. Call it at the start of every test that counts wrong passwords,
 * so a retried attempt (CI retries: 2) starts from zero like the first one.
 */
export const resetLockState = (...accounts) => {
  execFileSync(
    process.execPath,
    ['../e2e/fixtures/reset-account-lock.cjs', ...accounts.map((account) => account.email)],
    {
      cwd: path.join(repoRoot, 'backend'),
      env: { ...process.env, NODE_ENV: 'test' },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  );
};
