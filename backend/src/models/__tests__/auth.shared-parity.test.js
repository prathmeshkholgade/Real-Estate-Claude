// The shared contract (limits, role and permission codes) equals the database and the reference
// seeder, so a Joi .max() can never accept more than a column holds (.claude/rules/database.md).
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@jest/globals';
import {
  LIMITS,
  ALL_ROLE_CODES,
  STAFF_ROLE_CODES,
  TWO_STEP_ROLE_CODES,
  PERMISSION_CODES,
} from '@real-estate/shared';
import { sequelize } from '../index.js';

const require = createRequire(import.meta.url);
const seed = require('../../seeders/20261130130001-auth-roles-permissions.cjs');
const L = LIMITS.auth;

afterAll(() => sequelize.close());

describe('auth shared contract = database', () => {
  it('AUTH-TC-054 every shared length limit equals its column length in the migrated DB', async () => {
    const [rows] = await sequelize.query(
      `SELECT CONCAT(TABLE_NAME, '.', COLUMN_NAME) AS col, CHARACTER_MAXIMUM_LENGTH AS len
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
    );
    const length = Object.fromEntries(rows.map((r) => [r.col, Number(r.len)]));
    const expected = {
      'schools.slug': L.schoolSlugMax,
      'schools.code': L.schoolCodeMax,
      'schools.name': L.schoolNameMax,
      'schools.short_name': L.schoolShortNameMax,
      'schools.portal_description': L.portalDescriptionMax,
      'schools.access_note': L.accessNoteMax,
      'schools.time_zone': L.timeZoneMax,
      'academic_sessions.name': L.sessionNameMax,
      'users.full_name': L.fullNameMax,
      'users.email': L.emailMax,
      'users.staff_id': L.staffIdMax,
      'users.mobile': L.mobileMax,
      'roles.code': L.roleCodeMax,
      'roles.name': L.roleNameMax,
      'permissions.code': L.permissionCodeMax,
      // the tokens are hex SHA-256 inputs of the same size as the stored hash
      'login_challenges.token_hash': L.challengeTokenLength,
      'password_reset_tokens.token_hash': L.resetTokenLength,
    };
    for (const [col, max] of Object.entries(expected))
      expect([col, length[col]]).toEqual([col, max]);
  });

  it('AUTH-TC-055 shared role and permission codes equal the reference seeder and the DB rows', async () => {
    expect([...ALL_ROLE_CODES].sort()).toEqual(seed.ROLES.map(([code]) => code).sort());
    expect([...PERMISSION_CODES].sort()).toEqual(seed.PERMISSIONS.map(([code]) => code).sort());
    expect([...STAFF_ROLE_CODES].sort()).toEqual(
      seed.ROLES.filter((r) => r[3] === 1)
        .map(([code]) => code)
        .sort(),
    );
    expect([...TWO_STEP_ROLE_CODES].sort()).toEqual(
      seed.ROLES.filter((r) => r[4] === 1)
        .map(([code]) => code)
        .sort(),
    );
    // The test DB holds the reference rows (AUTH-TC-040 seeds them); every DB role is a shared one.
    const [roles] = await sequelize.query('SELECT code FROM roles WHERE is_system = 1');
    for (const { code } of roles) expect(ALL_ROLE_CODES).toContain(code);
  });

  it('AUTH-TC-394 the DB flags roles.is_staff_role / requires_two_step equal the shared lists', async () => {
    // The shared STAFF_ROLE_CODES / TWO_STEP_ROLE_CODES are what the code decides with; the DB
    // rows must say the same (db.md roles). Read from the migrated, seeded _test database.
    const [rows] = await sequelize.query(
      'SELECT code, is_staff_role, requires_two_step FROM roles WHERE code IN (?) ORDER BY code',
      { replacements: [ALL_ROLE_CODES] },
    );
    expect(rows.map((r) => r.code)).toEqual([...ALL_ROLE_CODES].sort());
    const flagged = (column) =>
      rows
        .filter((r) => Number(r[column]) === 1)
        .map((r) => r.code)
        .sort();
    expect(flagged('is_staff_role')).toEqual([...STAFF_ROLE_CODES].sort());
    expect(flagged('requires_two_step')).toEqual([...TWO_STEP_ROLE_CODES].sort());
  });
});
