import { Router } from 'express';
import healthRoutes from './health.routes.js';
import schoolsRoutes from '../modules/auth/schools.routes.js';
import authRoutes from '../modules/auth/auth.routes.js';

// Mounts every module router under /api. Shared file: add one line per module.
const router = Router();

router.use('/health', healthRoutes);
router.use('/schools', schoolsRoutes);
router.use('/auth', authRoutes);

export default router;
