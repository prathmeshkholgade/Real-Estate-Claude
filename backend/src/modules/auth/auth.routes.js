import { Router } from 'express';
import {
  acceptInvitationSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  twoStepResendSchema,
  twoStepVerifySchema,
} from '@real-estate/shared';
import { authenticateAnyPortal } from '../../middlewares/authenticate.js';
import { authLimiter } from '../../middlewares/rateLimiter.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './auth.controller.js';
import { requireSchoolPortal, requireSignInPortal, resolvePortal } from './portal.middleware.js';

/**
 * The sign-in routes, mounted at /api/auth. Every one sits behind the per-IP authLimiter
 * (AUTH-BR-37); `limiter` is replaceable so a test can use a small limit. The school always comes
 * from the host (resolvePortal), never from the body (loginSchema refuses unknown keys).
 * The sign-in routes (login, two-step verify and resend, refresh, logout, /me) accept a school
 * portal and the platform portal (requireSignInPortal, AUTH-009: the super admin); the services
 * keep each account on its own portal. Forgot, reset and invitation stay school-only
 * (requireSchoolPortal; super admin reset is a later ticket). Any other host gets 404.
 * The two-step routes (AUTH-004) take the challenge token from the body, never a school.
 * Refresh and logout (AUTH-005) take no body: only the `refresh_token` cookie (path /api/auth).
 * GET /me (AUTH-006) is the one route here without the limiter: it needs a valid access token.
 */
export const createAuthRouter = ({ limiter = authLimiter } = {}) => {
  const router = Router();
  router.post(
    '/login',
    limiter,
    resolvePortal,
    requireSignInPortal,
    validate({ body: loginSchema }),
    controller.login,
  );
  router.post(
    '/two-step/verify',
    limiter,
    resolvePortal,
    requireSignInPortal,
    validate({ body: twoStepVerifySchema }),
    controller.verifyTwoStep,
  );
  router.post(
    '/two-step/resend',
    limiter,
    resolvePortal,
    requireSignInPortal,
    validate({ body: twoStepResendSchema }),
    controller.resendTwoStep,
  );
  router.post('/refresh', limiter, resolvePortal, requireSignInPortal, controller.refresh);
  router.post('/logout', limiter, resolvePortal, requireSignInPortal, controller.logout);
  // AUTH-007: forgot and reset password (the token comes in the body, never a school).
  router.post(
    '/password/forgot',
    limiter,
    resolvePortal,
    requireSchoolPortal,
    validate({ body: forgotPasswordSchema }),
    controller.forgotPassword,
  );
  router.post(
    '/password/reset',
    limiter,
    resolvePortal,
    requireSchoolPortal,
    validate({ body: resetPasswordSchema }),
    controller.resetPassword,
  );
  // AUTH-008: the first password from an invitation link (its own flow, never forgot/reset).
  router.post(
    '/invitation/accept',
    limiter,
    resolvePortal,
    requireSchoolPortal,
    validate({ body: acceptInvitationSchema }),
    controller.acceptInvitation,
  );
  // AUTH-006: no authLimiter (README Common rules). Like every auth route, a host that is
  // neither an active school nor the platform is 404 SCHOOL_NOT_FOUND (no pointless refresh);
  // authenticateAnyPortal (opt-in to the platform, AUTH-009) then refuses with 401, also a token
  // of the other kind of portal.
  router.get('/me', resolvePortal, requireSignInPortal, authenticateAnyPortal, controller.me);
  return router;
};

export default createAuthRouter();
