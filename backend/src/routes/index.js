import { Router } from 'express';
import { env } from '../config/env.js';
import healthRoutes from './health.routes.js';
import schoolsRoutes from '../modules/auth/schools.routes.js';
import authRoutes from '../modules/auth/auth.routes.js';
import { createTestHooksRouter } from '../modules/auth/testHooks.routes.js';

// Mounts every module router under /api. Shared file: add one line per module.
// testHooks: the test-only routes (/api/test, e2e hooks) exist only when NODE_ENV=test and
// ENABLE_TEST_HOOKS=true (env.testHooksEnabled).
export const createApiRouter = ({ testHooks = env.testHooksEnabled } = {}) => {
  const router = Router();

  router.use('/health', healthRoutes);
  router.use('/schools', schoolsRoutes);
  router.use('/auth', authRoutes);

  const testHooksRouter = createTestHooksRouter({ enabled: testHooks });
  if (testHooksRouter) router.use('/test', testHooksRouter);

  return router;
};

export default createApiRouter();
