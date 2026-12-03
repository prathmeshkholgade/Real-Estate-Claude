import crypto from 'node:crypto';
import path from 'node:path';
import { Joi } from '@real-estate/shared';
import loadEnv from './loadEnv.cjs';
import { RESERVED_SLUGS, SLUG_PATTERN } from '../modules/auth/portal.constants.js';

// Base domains that can only be a developer's machine or a reserved test name (RFC 2606/6761):
// localhost and *.localhost, *.test, *.example, *.invalid, example.com/.net/.org, 127.0.0.1. With
// NODE_ENV=test the API must use one of them (review C6): a test process creates and deletes data
// and may expose test hooks, so it must never answer on a real school domain.
const LOCAL_DOMAIN_PATTERN =
  /^(localhost|127\.0\.0\.1|example\.(com|net|org)|([a-z0-9-]+\.)*(localhost|test|example|invalid))$/i;

const positiveInt = (fallback) => Joi.number().integer().positive().default(fallback);

// TRUST_PROXY -> Express "trust proxy": false (default), a hop count, or trusted proxy addresses.
// `true` is refused: it would trust X-Forwarded-For / X-Forwarded-Host from any client.
const PROXY_NAMES = ['loopback', 'linklocal', 'uniquelocal'];
const proxyAddress = Joi.alternatives().try(
  Joi.string().valid(...PROXY_NAMES),
  Joi.string().ip({ cidr: 'optional' }),
);
const trustProxy = Joi.alternatives()
  .try(
    Joi.boolean().valid(false),
    Joi.number().integer().min(1).max(10),
    Joi.string().custom((value, helpers) => {
      const list = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!list.length || list.some((item) => proxyAddress.validate(item).error)) {
        return helpers.error('any.invalid');
      }
      return list;
    }),
  )
  .empty('')
  .default(false)
  .messages({
    'alternatives.match':
      'TRUST_PROXY must be false, a hop count from 1 to 10, or a comma-separated list of proxy addresses (loopback, linklocal, uniquelocal, IP or CIDR)',
  });

// Every variable the backend reads. Messages here are for the developer's console only (never
// sent to a user), and none of them prints a value.
export const envSchema = Joi.object({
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
  // HMAC key of the two-step codes (login_challenges.code_hash, AUTH-BR-14): a plain hash of a
  // 6-digit code is reversed instantly. Required outside tests; see testFallbacks below.
  TWO_STEP_CODE_SECRET: Joi.string()
    .min(32)
    .invalid(Joi.ref('JWT_ACCESS_SECRET'), Joi.ref('JWT_REFRESH_SECRET'))
    .when('NODE_ENV', { is: 'test', then: Joi.optional(), otherwise: Joi.required() })
    .messages({ 'any.invalid': 'TWO_STEP_CODE_SECRET must differ from both JWT secrets' }),
  // Account lockout (AUTH-BR-08): wrong passwords in a row, and how long the lock lasts.
  // Upper bounds: users.failed_login_count is TINYINT UNSIGNED (max 255); 20 is the policy cap (a
  // higher threshold would make the lock pointless). The lock lasts at most one day (1440 minutes).
  AUTH_LOCK_THRESHOLD: positiveInt(5).max(20),
  AUTH_LOCK_MINUTES: positiveInt(5).max(1440),
  // School from the host (DEC-002): <slug>.<APP_BASE_DOMAIN> is a school portal and
  // admin.<APP_BASE_DOMAIN> the platform portal. DEFAULT_SCHOOL_SLUG is used for a host without a
  // subdomain (plain localhost) in development and tests only; never set it in production.
  // APP_BASE_DOMAIN defaults to localhost outside production only: production must name its domain.
  APP_BASE_DOMAIN: Joi.string()
    .hostname()
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.required(),
      otherwise: Joi.optional().default('localhost'),
    })
    .when('NODE_ENV', { is: 'test', then: Joi.string().pattern(LOCAL_DOMAIN_PATTERN) })
    .messages({
      'any.required': 'APP_BASE_DOMAIN is required in production',
      'string.pattern.base':
        'APP_BASE_DOMAIN must be localhost or a reserved test domain (.localhost, .test, .example, .invalid) when NODE_ENV=test',
    }),
  // The public port of the frontend, added to links in emails (reset, invitation:
  // <scheme>://<slug>.<APP_BASE_DOMAIN>[:APP_PUBLIC_PORT]/...). Optional; empty means none (the
  // standard port, as in production). Development: the Vite port, for example 5173.
  APP_PUBLIC_PORT: Joi.number().integer().min(1).max(65535).empty(''),
  // Test-only HTTP hooks for the e2e journeys (modules/auth/testHooks.routes.js): a second, explicit
  // opt-in on top of NODE_ENV=test, refused with any other NODE_ENV.
  ENABLE_TEST_HOOKS: Joi.boolean()
    .empty('')
    .default(false)
    .when('NODE_ENV', { not: 'test', then: Joi.valid(false) })
    .messages({ 'any.only': 'ENABLE_TEST_HOOKS is allowed only with NODE_ENV=test' }),
  DEFAULT_SCHOOL_SLUG: Joi.string()
    .pattern(SLUG_PATTERN)
    .invalid(...RESERVED_SLUGS)
    .empty('')
    .when('NODE_ENV', { is: 'production', then: Joi.forbidden() })
    .messages({
      'any.unknown': 'DEFAULT_SCHOOL_SLUG must not be set in production',
      'any.invalid': `DEFAULT_SCHOOL_SLUG must not be a reserved slug (${RESERVED_SLUGS.join(', ')})`,
    }),
  // Off unless the API runs behind a known reverse proxy. Decides whether X-Forwarded-For (req.ip,
  // the per-IP rate limits) and X-Forwarded-Host (the school portal) are believed.
  TRUST_PROXY: trustProxy,
  // HTTPS-only refresh cookie. Required in production: over plain HTTP the cookie that keeps a
  // person signed in could be read on the network.
  COOKIE_SECURE: Joi.boolean()
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.valid(true).required(),
      otherwise: Joi.optional().default(false),
    })
    .messages({
      'any.only': 'COOKIE_SECURE must be true in production (HTTPS-only cookies)',
      'any.required': 'COOKIE_SECURE must be true in production (HTTPS-only cookies)',
    }),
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
// Exported for the env tests (utils/__tests__/env.test.js).
export const validateEnv = (source) =>
  envSchema.validate(source, {
    abortEarly: false,
    convert: true,
    allowUnknown: true,
    stripUnknown: true,
    errors: { wrap: { label: false } },
  });

const { value: parsed, error } = validateEnv(process.env);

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

// Tests run without TWO_STEP_CODE_SECRET in backend/.env: each test process gets a random one, so no
// secret is ever written to a committed file. Outside tests the schema above requires it.
if (isTest && !e.TWO_STEP_CODE_SECRET)
  e.TWO_STEP_CODE_SECRET = crypto.randomBytes(48).toString('hex');

export const env = Object.freeze({
  ...e,
  isTest,
  isProduction: e.NODE_ENV === 'production',
  testHooksEnabled: isTest && e.ENABLE_TEST_HOOKS === true,
  DB_DATABASE: isTest ? e.DB_NAME_TEST : e.DB_NAME,
  UPLOAD_PATH: path.resolve(loadEnv.backendRoot, e.UPLOAD_DIR),
  LOG_LEVEL: isTest ? 'silent' : e.LOG_LEVEL,
});
