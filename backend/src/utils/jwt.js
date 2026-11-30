import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const ALGORITHM = 'HS256';

// Access token: short-lived, sent as "Authorization: Bearer <token>".
export const signAccessToken = ({ userId, roles = [] }) =>
  jwt.sign({ roles }, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  });

export const verifyAccessToken = (token) =>
  jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ALGORITHM] });

// Refresh token: only ever sent as the httpOnly cookie. Store hashToken(token) in the DB, never the token.
export const signRefreshToken = ({ userId }) => {
  const jti = crypto.randomUUID();
  const token = jwt.sign({}, env.JWT_REFRESH_SECRET, {
    algorithm: ALGORITHM,
    subject: String(userId),
    jwtid: jti,
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  });
  const { exp } = jwt.decode(token);
  return { token, jti, expiresAt: new Date(exp * 1000) };
};

export const verifyRefreshToken = (token) =>
  jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: [ALGORITHM] });

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
