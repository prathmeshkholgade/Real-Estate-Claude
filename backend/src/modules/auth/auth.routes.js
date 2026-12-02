import { Router } from 'express';
import { loginSchema, twoStepResendSchema, twoStepVerifySchema } from '@real-estate/shared';
import { authLimiter } from '../../middlewares/rateLimiter.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './auth.controller.js';
import { requireSchoolPortal, resolvePortal } from './portal.middleware.js';

/**
 * The sign-in routes, mounted at /api/auth. Every one sits behind the per-IP authLimiter
 * (AUTH-BR-37); `limiter` is replaceable so a test can use a small limit. The school always comes
 * from the host (resolvePortal), never from the body (loginSchema refuses unknown keys).
 * AUTH-009 opens /login and the two-step routes to the platform portal (today a non-school host
 * gets 404). The two-step routes (AUTH-004) take the challenge token from the body, never a school.
 */
export const createAuthRouter = ({ limiter = authLimiter } = {}) => {
  const router = Router();
  router.post(
    '/login',
    limiter,
    resolvePortal,
    requireSchoolPortal,
    validate({ body: loginSchema }),
    controller.login,
  );
  router.post(
    '/two-step/verify',
    limiter,
    resolvePortal,
    requireSchoolPortal,
    validate({ body: twoStepVerifySchema }),
    controller.verifyTwoStep,
  );
  router.post(
    '/two-step/resend',
    limiter,
    resolvePortal,
    requireSchoolPortal,
    validate({ body: twoStepResendSchema }),
    controller.resendTwoStep,
  );
  return router;
};

export default createAuthRouter();
