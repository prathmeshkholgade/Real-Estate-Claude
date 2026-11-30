import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { apiLimiter } from './middlewares/rateLimiter.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';
import apiRoutes from './routes/index.js';

/**
 * Builds the Express app without listening (server.js listens; tests use supertest).
 * options.extraRoutes: a router mounted under /api before the 404 handler (tests only).
 */
export const createApp = ({ extraRoutes } = {}) => {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: true,
    }),
  );
  app.use(pinoHttp({ logger, autoLogging: !env.isTest }));
  app.use(express.json({ limit: env.BODY_LIMIT }));
  app.use(express.urlencoded({ extended: false, limit: env.BODY_LIMIT }));
  app.use(cookieParser());

  app.use('/api', apiLimiter, apiRoutes);
  if (extraRoutes) app.use('/api', extraRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
};
