import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from '../env.js';

const runReset = (args) =>
  execFileSync(process.execPath, ['../e2e/fixtures/reset-account-lock.cjs', ...args], {
    cwd: path.join(repoRoot, 'backend'),
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

/**
 * Clears failed_login_count and locked_until of e2e fixture accounts (objects from
 * fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs) in the *_test database, through
 * fixtures/reset-account-lock.cjs. Call it at the start of every test that counts wrong passwords,
 * so a retried attempt (CI retries: 2) starts from zero like the first one.
 */
export const resetLockState = (...accounts) => runReset(accounts.map((account) => account.email));

/**
 * resetLockState() plus the account's seeded password (or none, for a password-less fixture), for
 * the journeys that change a password (AUTH-010: reset, invitation), so a retried attempt starts
 * from the seeded account like the first one.
 */
export const restoreAccount = (...accounts) =>
  runReset(['--password', ...accounts.map((account) => account.email)]);
