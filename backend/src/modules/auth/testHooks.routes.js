import { Router } from 'express';
import { AUTH_RULES } from '@real-estate/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { sendSuccess } from '../../utils/response.js';
import { getTestOutbox } from './auth.testOutbox.js';

// TEST ONLY: hooks for the Playwright journeys, mounted at /api/test by routes/index.js. Three
// guards (review fix 7):
// 1. createTestHooksRouter() returns null unless NODE_ENV=test AND ENABLE_TEST_HOOKS=true
//    (env.testHooksEnabled; env.js refuses ENABLE_TEST_HOOKS with any other NODE_ENV), so the
//    paths do not exist otherwise (404 like any unknown path; AUTH-TC-199, 205, 233);
// 2. every hook answers only requests from the loopback interface (the socket address, never
//    X-Forwarded-For); anything else gets the same 404 (AUTH-TC-232);
// 3. a test process only runs on localhost or a reserved test domain (env.js APP_BASE_DOMAIN).
//
// GET /api/test/two-step/latest-code/:mobile
//   -> 200 { success: true, data: { code, sentAt } }: the code of the latest SMS the log-only sender
//      "sent" to this mobile (E.164, URL-encoded: %2B919000000101). 404 NOT_FOUND when none.
//   The mobile is only compared with the in-memory outbox (no database, no shared schema: this is
//   not a product route and is never part of the contract).

const CODE_IN_MESSAGE = new RegExp(`\\b(\\d{${AUTH_RULES.twoStepCodeLength}})\\b`);
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export const isLoopbackAddress = (address) => LOOPBACK.has(String(address ?? ''));

// Lets only loopback requests through; anything else is the 404 of an unknown path.
export const requireLoopback = (req, _res, next) =>
  next(isLoopbackAddress(req.socket?.remoteAddress) ? undefined : new AppError('NOT_FOUND'));

export const createTestHooksRouter = ({
  enabled = env.testHooksEnabled,
  outbox = getTestOutbox({ enabled }),
} = {}) => {
  if (!enabled || !outbox) return null;
  const router = Router();
  router.use(requireLoopback);
  router.get('/two-step/latest-code/:mobile', (req, res) => {
    const sms = outbox.latest('sms', req.params.mobile);
    const code = sms && CODE_IN_MESSAGE.exec(sms.message)?.[1];
    if (!code) throw new AppError('NOT_FOUND');
    sendSuccess(res, { code, sentAt: sms.sentAt.toISOString() });
  });
  return router;
};
