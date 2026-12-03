import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from '../env.js';

/**
 * Invites a password-less e2e fixture account (`invitee`) on behalf of another fixture account
 * (`inviter`) through the real createInvitation (fixtures/create-invitation.mjs, *_test only), as
 * the later staff-management module will. Returns { token, link, expiresAt }; the token is what an
 * invitation email's link carries. APP_BASE_DOMAIN matches the e2e API (playwright.config.js), so
 * the link points at the same portal hosts.
 */
export const createInvitationFor = (invitee, inviter) => {
  const out = execFileSync(
    process.execPath,
    ['../e2e/fixtures/create-invitation.mjs', invitee.email, inviter.email],
    {
      cwd: path.join(repoRoot, 'backend'),
      env: { ...process.env, NODE_ENV: 'test', APP_BASE_DOMAIN: 'localhost' },
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8',
    },
  );
  const line = out.trim().split('\n').pop();
  return JSON.parse(line);
};
