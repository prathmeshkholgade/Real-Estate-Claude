import rateLimit from 'express-rate-limit';
import { ERROR_CODES } from '@real-estate/shared';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';

const make = (limit) =>
  rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, ERROR_CODES.TOO_MANY_REQUESTS),
  });

// Whole API (mounted in app.js).
export const apiLimiter = make(env.RATE_LIMIT_MAX);

// Stricter limit for login, sign up and password reset routes.
export const authLimiter = make(env.AUTH_RATE_LIMIT_MAX);
