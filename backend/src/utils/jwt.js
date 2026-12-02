import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AUTH_RULES } from '@real-estate/shared';
import { env } from '../config/env.js';

const ALGORITHM = 'HS256';
const HOUR_MS = 60 * 60 * 1000;

// Access token: short-lived (JWT_ACCESS_EXPIRES_IN), sent as "Authorization: Bearer <token>".
// Carries the account id (sub), its school (null for a super admin, AUTH-BR-01), the role codes
// at issue time (informational: authenticate reads the account's roles fresh) and `sid`, the id of
// its sign-in session (sign_in_sessions.id, AUTH-006): authenticate refuses the token as soon as
// that session is revoked or past its end. The school in the token is the only school a request
// may act on (AUTH-BR-35). Throws when sessionId is not a positive integer.
export const signAccessToken = ({ userId, schoolId = null, roles = [], sessionId }) => {
  const sid = Number(sessionId);
  if (!Number.isSafeInteger(sid) || sid < 1) {
    throw new TypeError('signAccessToken: sessionId must be a positive integer');
  }
  return jwt.sign({ schoolId, roles, sid }, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  });
};

// Refuses (throws) a token without a numeric exp: jsonwebtoken would accept one that never expires.
export const verifyAccessToken = (token) => {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ALGORITHM] });
  if (typeof payload?.exp !== 'number') throw new jwt.JsonWebTokenError('jwt exp required');
  return payload;
};

// The absolute end of a new sign-in session (AUTH-BR-20): 12 hours, or 30 days with
// "Keep me logged in". Stored in sign_in_sessions.expires_at and never extended by a refresh.
export const signInSessionExpiresAt = ({ keepLoggedIn, now = new Date() }) =>
  new Date(
    now.getTime() +
      (keepLoggedIn ? AUTH_RULES.keepLoggedInDays * 24 : AUTH_RULES.sessionHours) * HOUR_MS,
  );

// Refresh token: only ever sent as the httpOnly cookie. Store hashToken(token) in the DB, never the
// token. It expires with its sign-in session: pass the session's expiresAt (every rotated token of
// the session gets the same end). Throws when expiresAt is not a future Date.
export const signRefreshToken = ({ userId, expiresAt }) => {
  if (!(expiresAt instanceof Date) || !(expiresAt.getTime() > Date.now())) {
    throw new TypeError('signRefreshToken: expiresAt must be a future Date');
  }
  const jti = crypto.randomUUID();
  const exp = Math.floor(expiresAt.getTime() / 1000);
  const token = jwt.sign({ exp }, env.JWT_REFRESH_SECRET, {
    algorithm: ALGORITHM,
    subject: String(userId),
    jwtid: jti,
  });
  return { token, jti, expiresAt: new Date(exp * 1000) };
};

export const verifyRefreshToken = (token) =>
  jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: [ALGORITHM] });

// SHA-256 of a high-entropy token (refresh, challenge, reset link). Not for the 6-digit codes.
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// HMAC-SHA-256 of a two-step code with TWO_STEP_CODE_SECRET (login_challenges.code_hash): there are
// only a million codes, so a plain hash would be reversed at once if the table leaked (db.md).
export const hashTwoStepCode = (code) =>
  crypto.createHmac('sha256', env.TWO_STEP_CODE_SECRET).update(code).digest('hex');
