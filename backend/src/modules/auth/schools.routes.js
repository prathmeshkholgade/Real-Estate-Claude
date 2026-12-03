import { Router } from 'express';
import { requireSchoolPortal, resolvePortal } from './portal.middleware.js';
import * as controller from './schools.controller.js';

// Mounted at /api/schools. The school always comes from the host, never from the request.
const router = Router();

// Public, and not behind authLimiter (README "Common rules"); the /api limiter still applies.
router.get('/current/branding', resolvePortal, requireSchoolPortal, controller.getCurrentBranding);

export default router;
