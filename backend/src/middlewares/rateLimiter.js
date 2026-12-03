import rateLimit from 'express-rate-limit';
import { ERROR_CODES } from '@real-estate/shared';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';

// Per-IP limiter (key = req.ip, which follows TRUST_PROXY) answering 429 with the shared
// TOO_MANY_REQUESTS body. Exported so a test can build one with a small limit.
export const createRateLimiter = ({ limit, windowMs = env.RATE_LIMIT_WINDOW_MS }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, ERROR_CODES.TOO_MANY_REQUESTS),
  });

// Whole API (mounted in app.js).
export const apiLimiter = createRateLimiter({ limit: env.RATE_LIMIT_MAX });

// Sign-in routes (AUTH-BR-37: login, verify code, resend, refresh, logout, forgot, reset,
// invitation), added per route by the auth router; not on GET /api/auth/me or the branding route.
export const authLimiter = createRateLimiter({ limit: env.AUTH_RATE_LIMIT_MAX });
