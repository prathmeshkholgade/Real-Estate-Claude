import crypto from 'node:crypto';

// A fingerprint of an account's password as it was when it was checked (AUTH-007 review fix 1):
// SHA-256 of the stored hash and password_changed_at, never the hash itself, so it can travel with
// the verified account to the sign-in write, which refuses when the stored password has changed
// since (a reset committed between bcrypt and the sign-in commit).
export const passwordStampOf = ({ passwordHash, passwordChangedAt }) =>
  crypto
    .createHash('sha256')
    .update(
      `${passwordHash ?? ''}|${passwordChangedAt ? new Date(passwordChangedAt).toISOString() : ''}`,
    )
    .digest('hex');
