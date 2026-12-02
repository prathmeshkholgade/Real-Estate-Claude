import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger, serializers } from './utils/logger.js';
import { apiLimiter } from './middlewares/rateLimiter.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';
import apiRoutes from './routes/index.js';

/**
 * Builds the Express app without listening (server.js listens; tests use supertest).
 * options.extraRoutes: a router mounted under /api before the 404 handler (tests only).
 * options.trustProxy: overrides TRUST_PROXY (tests only).
 * options.apiRouter: replaces the /api router (tests only, for example createApiRouter({ testHooks: false })).
 */
export const createApp = ({
  extraRoutes,
  trustProxy = env.TRUST_PROXY,
  apiRouter = apiRoutes,
} = {}) => {
  const app = express();

  app.disable('x-powered-by');
  // Off by default: X-Forwarded-For (req.ip, per-IP rate limits) and X-Forwarded-Host (the school
  // portal, modules/auth/portal.middleware.js) are believed only from a trusted proxy.
  app.set('trust proxy', trustProxy);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: true,
    }),
  );
  // pino-http would otherwise replace the logger's `err` serializer with pino's standard one,
  // which logs the SQL and row values of database errors.
  app.use(pinoHttp({ logger, serializers, autoLogging: !env.isTest }));
  app.use(express.json({ limit: env.BODY_LIMIT }));
  app.use(express.urlencoded({ extended: false, limit: env.BODY_LIMIT }));
  app.use(cookieParser());

  app.use('/api', apiLimiter, apiRouter);
  if (extraRoutes) app.use('/api', extraRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
};
