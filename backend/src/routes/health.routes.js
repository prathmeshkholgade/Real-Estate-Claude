import { Router } from 'express';
import { sequelize } from '../models/index.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();

// GET /api/health: the API is up, and whether the database answers.
router.get('/', async (_req, res) => {
  let database = 'up';
  try {
    await sequelize.authenticate();
  } catch {
    database = 'down';
  }
  sendSuccess(res, { status: 'ok', database }, { status: database === 'up' ? 200 : 503 });
});

export default router;
