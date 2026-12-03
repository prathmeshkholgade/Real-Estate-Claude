// Auth-table DB errors -> AppError with shared messages, never raw MySQL text (DEC-004, db.md
// "Rules for services"). AUTH-TC-079 (unit), AUTH-TC-080 and AUTH-TC-104 (real errors from the *_test DB).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, jest, test } from '@jest/globals';
import { DatabaseError, ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { ERROR_CODES, commonMessages } from '@real-estate/shared';
import { errorHandler } from '../../../middlewares/errorHandler.js';
import { models, sequelize } from '../../../models/index.js';
import { mapAuthDbError } from '../auth.dbErrors.js';

const silent = { error: jest.fn() };
const map = (err) => mapAuthDbError(err, { logger: silent });

const unique = (key) =>
  new UniqueConstraintError({
    parent: Object.assign(new Error('dup'), {
      errno: 1062,
      sqlMessage: `Duplicate entry 'meera@x.example-3' for key '${key}'`,
    }),
  });
const check = (name) =>
  new DatabaseError(
    Object.assign(new Error('chk'), {
      errno: 3819,
      sqlState: 'HY000',
      sqlMessage: `Check constraint '${name}' is violated.`,
    }),
  );
const trigger = (name) =>
  new DatabaseError(
    Object.assign(new Error('trg'), {
      errno: 1644,
      sqlState: '45000',
      sqlMessage: `${name}: the account cannot change school`,
    }),
  );
const foreignKey = (errno, name) =>
  new ForeignKeyConstraintError({
    parent: Object.assign(new Error('fk'), {
      errno,
      sqlMessage: `Cannot add or update a child row: a foreign key constraint fails (\`db\`.\`t\`, CONSTRAINT \`${name}\` FOREIGN KEY (\`x\`) REFERENCES \`y\` (\`id\`))`,
    }),
  });

const shape = (e) => ({ code: e.code, status: e.status, message: e.message, fields: e.fields });

describe('mapAuthDbError (AUTH-TC-079)', () => {
  test.each([
    ['users.uq_users_school_key_email', 'email'],
    ['users.uq_users_school_key_staff_id', 'staffId'],
    ['users.uq_users_school_key_mobile', 'mobile'],
    ['schools.uq_schools_slug', 'slug'],
    ['schools.uq_schools_code', 'code'],
    ['academic_sessions.uq_academic_sessions_school_id_name', 'name'],
  ])('unique key %s -> 409 CONFLICT on field %s with the shared message', (key, field) => {
    expect(shape(map(unique(key)))).toEqual({
      code: 'CONFLICT',
      status: 409,
      message: ERROR_CODES.CONFLICT.message,
      fields: { [field]: [commonMessages.conflict] },
    });
  });

  test('a second pending two-step attempt or live link (concurrent insert) -> 409 CONFLICT', () => {
    for (const key of [
      'login_challenges.uq_login_challenges_pending_user_id',
      'password_reset_tokens.uq_password_reset_tokens_pending_user_id',
    ]) {
      expect(shape(map(unique(key)))).toMatchObject({ code: 'CONFLICT', fields: undefined });
    }
  });

  test('a token hash or jti collision is a bug -> 500 INTERNAL_ERROR, logged with the name only', () => {
    const logger = { error: jest.fn() };
    const e = mapAuthDbError(unique('refresh_tokens.uq_refresh_tokens_token_hash'), { logger });
    expect(shape(e)).toMatchObject({
      code: 'INTERNAL_ERROR',
      message: commonMessages.internalError,
    });
    expect(logger.error).toHaveBeenCalledWith(
      { constraint: 'uq_refresh_tokens_token_hash' },
      expect.any(String),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('meera');
  });

  test('uq_roles_code and uq_permissions_code (seeded reference data, no user form) -> 500', () => {
    for (const key of ['roles.uq_roles_code', 'permissions.uq_permissions_code']) {
      expect(shape(map(unique(key)))).toEqual({
        code: 'INTERNAL_ERROR',
        status: 500,
        message: commonMessages.internalError,
        fields: undefined,
      });
    }
  });

  test('the two-step counter CHECKs map to their business errors (a race past the limit)', () => {
    expect(map(check('chk_login_challenges_wrong_codes')).code).toBe('TWO_STEP_ATTEMPTS_EXHAUSTED');
    expect(map(check('chk_login_challenges_resends')).code).toBe('TWO_STEP_RESEND_LIMIT');
  });

  test('any other auth CHECK is a bug (input is validated first) -> 500 INTERNAL_ERROR', () => {
    expect(shape(map(check('chk_users_email_lower')))).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      message: commonMessages.internalError,
    });
  });

  test('immutable and append-only triggers are bugs -> 500; same-school triggers -> 404', () => {
    for (const name of [
      'trg_users_school_id_immutable',
      'trg_sign_in_sessions_user_id_immutable',
      'trg_auth_events_append_only',
    ]) {
      expect(map(trigger(name)).code).toBe('INTERNAL_ERROR');
    }
    for (const name of ['trg_auth_events_same_school', 'trg_password_reset_tokens_same_school']) {
      expect(shape(map(trigger(name)))).toMatchObject({
        code: 'NOT_FOUND',
        message: commonMessages.notFound,
      });
    }
  });

  test('AUTH-TC-395 a duplicate PRIMARY on user_roles / role_permissions -> 409 CONFLICT, no raw text', () => {
    for (const key of ['user_roles.PRIMARY', 'role_permissions.PRIMARY']) {
      const e = map(unique(key));
      expect(shape(e)).toEqual({
        code: 'CONFLICT',
        status: 409,
        message: ERROR_CODES.CONFLICT.message,
        fields: undefined,
      });
      expect(JSON.stringify({ message: e.message, details: e.details })).not.toMatch(
        /PRIMARY|Duplicate|user_roles|role_permissions/,
      );
    }
    // The PRIMARY key of any other table is not an auth link: returned unchanged.
    for (const key of ['students.PRIMARY', 'PRIMARY', 'users.PRIMARY']) {
      const err = unique(key);
      expect(map(err)).toBe(err);
    }
  });

  // MySQL adds the table to the key name only from 8.0.19; 8.0.16..18 say just 'PRIMARY'.
  const barePrimary = (sql) =>
    new UniqueConstraintError({
      parent: Object.assign(new Error('dup'), {
        errno: 1062,
        sqlMessage: "Duplicate entry '5-3' for key 'PRIMARY'",
        sql,
      }),
    });

  test.each([
    ['INSERT INTO user_roles (user_id, role_id, scope)\n SELECT ?, r.id, r.scope FROM roles r'],
    ['INSERT INTO `user_roles` (`user_id`,`role_id`) VALUES (?,?);'],
    ['insert ignore into `app`.`role_permissions` (`role_id`) VALUES (1)'],
    ['UPDATE `role_permissions` SET `permission_id`=? WHERE `role_id` = ?'],
  ])('AUTH-TC-403 a bare PRIMARY (MySQL before 8.0.19) takes the table from: %s', (sql) => {
    const e = map(barePrimary(sql));
    expect(shape(e)).toEqual({
      code: 'CONFLICT',
      status: 409,
      message: ERROR_CODES.CONFLICT.message,
      fields: undefined,
    });
  });

  test('AUTH-TC-403 a bare PRIMARY of another table, or without a statement, is returned unchanged', () => {
    for (const sql of [
      undefined,
      'INSERT INTO `students` (`name`) VALUES (?)',
      "INSERT INTO `students` (`name`) VALUES ('INSERT INTO user_roles')",
      'INSERT INTO `user_roles_archive` (`id`) VALUES (1)',
    ]) {
      const err = barePrimary(sql);
      expect(map(err)).toBe(err);
    }
  });

  test('foreign keys: a missing referenced row -> 404 NOT_FOUND, a row still in use -> 409', () => {
    expect(map(foreignKey(1452, 'fk_user_roles_role')).code).toBe('NOT_FOUND');
    expect(map(foreignKey(1451, 'fk_users_school')).code).toBe('CONFLICT');
  });

  test('every uq_, chk_, trg_ and fk_ name of the auth migration is mapped (none leaks through)', () => {
    const migration = fs.readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../migrations/20261130120000-create-auth-schema.cjs',
      ),
      'utf8',
    );
    const names = [...new Set(migration.match(/\b(uq|chk|trg|fk)_[a-z0-9_]+/g))];
    expect(names.length).toBeGreaterThan(60);
    const errorFor = (name) => {
      if (name.startsWith('uq_')) return unique(`t.${name}`);
      if (name.startsWith('chk_')) return check(name);
      if (name.startsWith('trg_')) return trigger(name);
      return foreignKey(1452, name);
    };
    const unmapped = names.filter((name) => {
      const err = errorFor(name);
      return map(err) === err;
    });
    expect(unmapped).toEqual([]);
  });

  test('errors that are not auth constraint errors are returned unchanged', () => {
    const plain = new Error('something else');
    expect(map(plain)).toBe(plain);
    const otherModule = unique('students.uq_students_admission_no');
    expect(map(otherModule)).toBe(otherModule);
    const otherTrigger = trigger('trg_students_something');
    expect(map(otherTrigger)).toBe(otherTrigger);
  });

  test('a mapped error never carries raw MySQL text', () => {
    for (const e of [
      map(unique('users.uq_users_school_key_email')),
      map(check('chk_users_email_lower')),
      map(trigger('trg_users_school_id_immutable')),
    ]) {
      const text = JSON.stringify({ message: e.message, fields: e.fields, details: e.details });
      expect(text).not.toMatch(/Duplicate entry|Check constraint|trg_|uq_|chk_|meera/);
    }
  });
});

describe('real errors from the _test database (AUTH-TC-080)', () => {
  afterAll(() => sequelize.close());

  // Runs `fn` in a transaction that is always rolled back, maps what it throws, and sends it
  // through the real errorHandler so the exact HTTP body is checked.
  const responseFor = async (fn) => {
    const t = await sequelize.transaction();
    let thrown;
    try {
      await fn(t);
    } catch (err) {
      thrown = err;
    } finally {
      await t.rollback();
    }
    expect(thrown).toBeDefined();
    const app = express();
    app.get('/x', () => {
      throw map(thrown);
    });
    app.use(errorHandler);
    return request(app).get('/x');
  };
  const school = (t, slug, extra = {}) =>
    models.School.create(
      { slug, code: `TC${slug.slice(-2).toUpperCase()}`, name: 'T', shortName: 'T', ...extra },
      { transaction: t },
    );

  test('uq_schools_slug -> 409 with the shared field message', async () => {
    const res = await responseFor(async (t) => {
      await school(t, 'tc-dberr-aa');
      await school(t, 'tc-dberr-aa', { code: 'TCZZ' });
    });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'CONFLICT',
        message: commonMessages.conflict,
        fields: { slug: [commonMessages.conflict] },
      },
    });
  });

  test('chk_schools_primary_color -> 500 with the shared message', async () => {
    const res = await responseFor((t) => school(t, 'tc-dberr-bb', { primaryColor: '#1f6feb' }));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: commonMessages.internalError },
    });
  });

  test('fk_user_roles_role (MySQL 1452, a role id that does not exist) -> 404 NOT_FOUND (AUTH-TC-104)', async () => {
    let errno;
    const res = await responseFor(async (t) => {
      const a = await school(t, 'tc-dberr-ee');
      const [userId] = await sequelize.query(
        'INSERT INTO users (school_id, full_name, email) VALUES (?, ?, ?)',
        { replacements: [a.id, 'Test Person', 'tc.dberr.fk@test.example'], transaction: t },
      );
      try {
        await sequelize.query('INSERT INTO user_roles (user_id, role_id, scope) VALUES (?, ?, ?)', {
          replacements: [userId, 4294967295, 'school'],
          transaction: t,
        });
      } catch (err) {
        errno = err.parent?.errno;
        throw err;
      }
    });
    expect(errno).toBe(1452);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: ERROR_CODES.NOT_FOUND.message },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/fk_|foreign key|user_roles/i);
  });

  test('AUTH-TC-396 the same role given twice (user_roles PRIMARY, MySQL 1062) -> 409 CONFLICT', async () => {
    let errno;
    const res = await responseFor(async (t) => {
      const a = await school(t, 'tc-dberr-ff');
      const [userId] = await sequelize.query(
        'INSERT INTO users (school_id, full_name, email) VALUES (?, ?, ?)',
        { replacements: [a.id, 'Test Person', 'tc.dberr.pk@test.example'], transaction: t },
      );
      await models.User.assignRole(userId, 'teacher', { transaction: t });
      try {
        await models.User.assignRole(userId, 'teacher', { transaction: t });
      } catch (err) {
        errno = err.parent?.errno;
        throw err;
      }
    });
    expect(errno).toBe(1062);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'CONFLICT', message: ERROR_CODES.CONFLICT.message },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/PRIMARY|Duplicate|user_roles/i);
  });

  test('trg_users_school_id_immutable -> 500 with the shared message, no trigger text', async () => {
    const res = await responseFor(async (t) => {
      const a = await school(t, 'tc-dberr-cc');
      const b = await school(t, 'tc-dberr-dd');
      const [userId] = await sequelize.query(
        'INSERT INTO users (school_id, full_name, email) VALUES (?, ?, ?)',
        { replacements: [a.id, 'Test Person', 'tc.dberr@test.example'], transaction: t },
      );
      await sequelize.query('UPDATE users SET school_id = ? WHERE id = ?', {
        replacements: [b.id, userId],
        transaction: t,
      });
    });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: commonMessages.internalError },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/trg_|school/i);
  });
});
