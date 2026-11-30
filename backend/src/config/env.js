import path from 'node:path';
import { z } from 'zod';
import loadEnv from './loadEnv.cjs';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    DB_HOST: z.string().min(1).default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().positive().default(3306),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().default(''),
    DB_NAME: z.string().min(1),
    DB_NAME_TEST: z.string().regex(/_test$/, 'DB_NAME_TEST must end with _test'),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().min(1).default('7d'),
    COOKIE_SECURE: bool,
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    BODY_LIMIT: z.string().default('100kb'),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1000),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    UPLOAD_DIR: z.string().min(1).default('uploads'),
    UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().positive().default(5),
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    path: ['JWT_REFRESH_SECRET'],
    message: 'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET',
  });

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  // Fail fast: print variable names and problems, never values.
  const problems = parsed.error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  console.error(`Invalid environment configuration (backend/.env):\n${problems}`);
  process.exit(1);
}

const e = parsed.data;
const isTest = e.NODE_ENV === 'test';

export const env = Object.freeze({
  ...e,
  isTest,
  isProduction: e.NODE_ENV === 'production',
  DB_DATABASE: isTest ? e.DB_NAME_TEST : e.DB_NAME,
  UPLOAD_PATH: path.resolve(loadEnv.backendRoot, e.UPLOAD_DIR),
  LOG_LEVEL: isTest ? 'silent' : e.LOG_LEVEL,
});
