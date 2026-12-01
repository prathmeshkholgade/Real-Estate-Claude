import path from 'node:path';
import { Joi } from '@real-estate/shared';
import loadEnv from './loadEnv.cjs';

const positiveInt = (fallback) => Joi.number().integer().positive().default(fallback);

// Every variable the backend reads. Messages here are for the developer's console only (never
// sent to a user), and none of them prints a value.
const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: positiveInt(5000),
  CORS_ORIGINS: Joi.string().default('http://localhost:5173'),
  DB_HOST: Joi.string().min(1).default('127.0.0.1'),
  DB_PORT: positiveInt(3306),
  DB_USER: Joi.string().min(1).required(),
  DB_PASSWORD: Joi.string().allow('').default(''),
  DB_NAME: Joi.string().min(1).required(),
  DB_NAME_TEST: Joi.string()
    .pattern(/_test$/)
    .required()
    .messages({ 'string.pattern.base': 'DB_NAME_TEST must end with _test' }),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string()
    .min(32)
    .required()
    .invalid(Joi.ref('JWT_ACCESS_SECRET'))
    .messages({ 'any.invalid': 'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET' }),
  JWT_ACCESS_EXPIRES_IN: Joi.string().min(1).default('15m'),
  JWT_REFRESH_EXPIRES_IN: Joi.string().min(1).default('7d'),
  COOKIE_SECURE: Joi.boolean().default(false),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),
  BODY_LIMIT: Joi.string().default('100kb'),
  RATE_LIMIT_WINDOW_MS: positiveInt(15 * 60 * 1000),
  RATE_LIMIT_MAX: positiveInt(1000),
  AUTH_RATE_LIMIT_MAX: positiveInt(20),
  UPLOAD_DIR: Joi.string().min(1).default('uploads'),
  UPLOAD_MAX_FILE_SIZE_MB: Joi.number().positive().default(5),
});

// process.env holds many other variables: allow them, and keep only the ones declared above.
const { value: parsed, error } = schema.validate(process.env, {
  abortEarly: false,
  convert: true,
  allowUnknown: true,
  stripUnknown: true,
  errors: { wrap: { label: false } },
});

if (error) {
  // Fail fast: print variable names and problems, never values.
  const problems = error.details.map((d) => `  - ${d.path.join('.')}: ${d.message}`).join('\n');
  console.error(`Invalid environment configuration (backend/.env):\n${problems}`);
  process.exit(1);
}

const e = {
  ...parsed,
  CORS_ORIGINS: parsed.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
const isTest = e.NODE_ENV === 'test';

export const env = Object.freeze({
  ...e,
  isTest,
  isProduction: e.NODE_ENV === 'production',
  DB_DATABASE: isTest ? e.DB_NAME_TEST : e.DB_NAME,
  UPLOAD_PATH: path.resolve(loadEnv.backendRoot, e.UPLOAD_DIR),
  LOG_LEVEL: isTest ? 'silent' : e.LOG_LEVEL,
});
