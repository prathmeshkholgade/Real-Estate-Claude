// Logged errors never contain the SQL, its values or MySQL's message (AUTH-TC-107).
import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { afterAll, describe, expect, test } from '@jest/globals';
import { errorHandler } from '../../middlewares/errorHandler.js';
import { models, sequelize } from '../../models/index.js';
import { DB_MESSAGE_REDACTED, logger, serializeError, serializers } from '../logger.js';

const SLUG = 'tc-log-secret-slug';

// A real Sequelize UniqueConstraintError from the *_test DB (rolled back, nothing kept).
const realDuplicateError = async () => {
  const t = await sequelize.transaction();
  try {
    const row = { slug: SLUG, code: 'TCLG', name: 'Log Test', shortName: 'Log' };
    await models.School.create(row, { transaction: t });
    await models.School.create({ ...row, code: 'TCLH' }, { transaction: t });
  } catch (err) {
    return err;
  } finally {
    await t.rollback();
  }
  throw new Error('expected a duplicate-key error');
};

// A real Sequelize DatabaseError from a raw query with bound values (CHECK constraint).
const realCheckError = async () => {
  try {
    await sequelize.query(
      'INSERT INTO schools (slug, code, name, short_name, primary_color) VALUES (?, ?, ?, ?, ?)',
      { replacements: ['tc-log-check', 'TCLC', 'Secret Name Value', 'S', '#zzzzzz'] },
    );
  } catch (err) {
    return err;
  }
  throw new Error('expected a CHECK error');
};

const LEAKS = [
  /INSERT INTO/i,
  /tc-log-secret-slug/,
  /Secret Name Value/,
  /#zzzzzz/,
  /Duplicate entry/,
];
const expectNoLeak = (text) => {
  for (const pattern of LEAKS) expect(text).not.toMatch(pattern);
  expect(text).not.toMatch(/"(sql|parameters|sqlMessage|original|parent)"/);
};

afterAll(() => sequelize.close());

describe('serializeError (AUTH-TC-107)', () => {
  test('a unique-key error keeps name, code and constraint, never SQL, values or MySQL text', async () => {
    const err = await realDuplicateError();
    expect(err.name).toBe('SequelizeUniqueConstraintError');
    expect(err.sql).toMatch(/INSERT INTO/); // the raw error does carry it...
    const out = serializeError(err);
    expectNoLeak(JSON.stringify(out)); // ...the logged one does not
    expect(out).toMatchObject({
      name: 'SequelizeUniqueConstraintError',
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      constraint: 'uq_schools_slug',
      message: DB_MESSAGE_REDACTED,
    });
    expect(out.stack.split('\n')[0]).toBe('SequelizeUniqueConstraintError');
  });

  test('a raw-query error with bound values (CHECK) logs no sql, parameters or values', async () => {
    const err = await realCheckError();
    const out = serializeError(err);
    expectNoLeak(JSON.stringify(out));
    expect(out).toMatchObject({
      name: 'SequelizeDatabaseError',
      errno: 3819,
      constraint: 'chk_schools_primary_color',
    });
  });

  test('a database error as the cause of another error is cleaned too', async () => {
    const wrapped = new Error('Failed to save', { cause: await realDuplicateError() });
    const out = serializeError(wrapped);
    expect(out.message).toBe('Failed to save');
    expect(out.cause.constraint).toBe('uq_schools_slug');
    expectNoLeak(JSON.stringify(out));
  });

  test('other errors keep their message, stack and own fields', () => {
    const err = Object.assign(new TypeError('boom'), { code: 'E_X' });
    const out = serializeError(err);
    expect(out).toMatchObject({
      type: 'TypeError',
      name: 'TypeError',
      message: 'boom',
      code: 'E_X',
    });
    expect(out.stack).toContain('boom');
    expect(serializeError('not an error')).toBe('not an error');
    // Any error carrying SQL is treated as a database error: no sql, no message.
    const withSql = serializeError(Object.assign(new Error('x = 1'), { sql: 'SELECT 1' }));
    expect(withSql).not.toHaveProperty('sql');
    expect(withSql.message).toBe(DB_MESSAGE_REDACTED);
  });

  test('the app logger uses it', () => {
    expect(logger[pino.symbols.serializersSym].err).toBe(serializeError);
  });

  test('through pino-http and the errorHandler, the logged line has no SQL or values', async () => {
    const lines = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const err = await realDuplicateError();
    const app = express();
    // Same wiring as app.js.
    app.use(pinoHttp({ logger: pino({ serializers }, stream), serializers, autoLogging: false }));
    app.get('/x', () => {
      throw err;
    });
    app.use(errorHandler);

    const res = await request(app).get('/x');
    expect(res.status).toBe(500);
    const logged = lines.join('');
    expect(logged).toContain('Unhandled error');
    expect(logged).toContain('uq_schools_slug');
    expectNoLeak(logged);
  });
});
