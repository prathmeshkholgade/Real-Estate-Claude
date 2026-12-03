import pino from 'pino';
import { env } from '../config/env.js';

// Database errors carry the SQL, its bound values and MySQL's message (for example "Duplicate entry
// 'meera@...' for key ..."): personal data that must never reach a log. For those errors only the
// identifying parts are kept (type, name, code, errno, sqlState, constraint, index, table) plus
// the stack frames; the message is replaced. Other errors are logged as usual, but the SQL keys
// below are dropped from every error and every cause.
const SQL_KEYS = new Set(['sql', 'parameters', 'sqlMessage', 'original', 'parent']);
// Sequelize error keys that hold row values (UniqueConstraintError.fields / .errors[].value;
// pino's standard serializer, which pino-http runs before this one, copies .errors to
// aggregateErrors).
const DB_VALUE_KEYS = new Set(['errors', 'aggregateErrors', 'fields', 'value', 'instance']);
const DB_SAFE_FROM_DRIVER = ['code', 'errno', 'sqlState'];
export const DB_MESSAGE_REDACTED = '[database error: message not logged]';

const isDatabaseError = (err) =>
  Boolean(err) &&
  typeof err === 'object' &&
  (typeof err.sql === 'string' ||
    typeof err.sqlMessage === 'string' ||
    String(err.name ?? '').startsWith('Sequelize') ||
    isDatabaseError(err.parent) ||
    isDatabaseError(err.original));

// The constraint or trigger name from MySQL's message (a schema name, never a row value).
const CONSTRAINT_PATTERNS = [
  /for key '([^']+)'$/,
  /^Check constraint '([^']+)'/,
  /CONSTRAINT `([^`]+)`/,
  /^(trg_[a-z0-9_]+):/,
];
const constraintNameOf = (sqlMessage) => {
  if (typeof sqlMessage !== 'string') return undefined;
  for (const pattern of CONSTRAINT_PATTERNS) {
    const match = pattern.exec(sqlMessage);
    if (match) return match[1].split('.').pop();
  }
  return undefined;
};

// Stack frames without the first line (which repeats the message).
const framesOnly = (stack, name) =>
  typeof stack === 'string' ? [name, ...stack.split('\n').slice(1)].join('\n') : undefined;

/**
 * pino `err` serializer used by the app logger and pino-http. Never outputs Sequelize `sql`,
 * `parameters`, `sqlMessage`, `original` / `parent` (and so never `original.sql`), and for a
 * database error neither its message nor its row values.
 */
export const serializeError = (err, seen = new WeakSet()) => {
  if (!err || typeof err !== 'object') return err;
  if (seen.has(err)) return '[Circular]';
  seen.add(err);

  const db = isDatabaseError(err);
  const name = err.name ?? 'Error';
  const out = {
    // pino-http passes the output of pino's standard serializer, which already has `type`.
    type: typeof err.type === 'string' ? err.type : (err.constructor?.name ?? 'Object'),
    name,
    message: db ? DB_MESSAGE_REDACTED : err.message,
    stack: db ? framesOnly(err.stack, name) : err.stack,
  };
  for (const [key, value] of Object.entries(err)) {
    if (key in out || key === 'cause' || SQL_KEYS.has(key) || typeof value === 'function') continue;
    if (db && DB_VALUE_KEYS.has(key)) continue;
    out[key] = value;
  }
  if (db) {
    const driver = err.parent ?? err.original;
    for (const key of DB_SAFE_FROM_DRIVER) {
      if (out[key] === undefined && driver?.[key] !== undefined) out[key] = driver[key];
    }
    out.constraint ??= constraintNameOf(driver?.sqlMessage ?? err.sqlMessage);
    if (out.constraint === undefined) delete out.constraint;
  }
  if (err.cause) out.cause = serializeError(err.cause, seen);
  return out;
};

export const serializers = Object.freeze({ err: serializeError });

// Never log passwords, tokens or full personal data. These paths are always redacted (exported so
// a test can build a logger with the same rules on its own stream, AUTH-TC-260).
export const REDACT = Object.freeze({
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    '*.password',
    '*.passwordHash',
    '*.token',
    '*.accessToken',
    '*.refreshToken',
  ],
  censor: '[redacted]',
});

export const logger = pino({
  level: env.LOG_LEVEL,
  serializers,
  redact: { paths: [...REDACT.paths], censor: REDACT.censor },
});
