// Integration tests of the auth schema itself (migration 20261130120000-create-auth-schema.cjs) against the *_test
// database, which Jest's globalSetup migrates. Every test runs in a transaction that is rolled
// back, so nothing is left behind. Test cases: docs/execution/auth/TEST-CASES.md (AUTH-TC-001..).
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { models, sequelize } from '../index.js';

const require = createRequire(import.meta.url);
const seed = require('../../seeders/20261130130001-auth-roles-permissions.cjs');

let t;
beforeEach(async () => {
  t = await sequelize.transaction();
});
afterEach(async () => {
  await t.rollback();
});
afterAll(async () => {
  await sequelize.close();
});

const q = (sql, replacements = []) => sequelize.query(sql, { replacements, transaction: t });
const insertId = async (sql, replacements) => {
  const [id] = await q(sql, replacements);
  return id;
};

// Unique synthetic slug and code (2-10 capital letters) per call.
let n = 0;
const letters = (i) =>
  (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const nextCode = () => `TS${letters((n += 1))}`;
const school = (slug, code) => {
  const c = code ?? nextCode();
  return insertSchool(slug ?? `school-${c.toLowerCase()}`, c);
};
const insertSchool = (slug, code) =>
  insertId('INSERT INTO schools (slug, code, name, short_name) VALUES (?, ?, ?, ?)', [
    slug,
    code,
    `School ${slug}`,
    slug.slice(0, 30),
  ]);
const user = (fields) => {
  const row = {
    school_id: null,
    full_name: 'Test Person',
    email: null,
    staff_id: null,
    mobile: null,
    ...fields,
  };
  return insertId(
    'INSERT INTO users (school_id, full_name, email, staff_id, mobile) VALUES (?, ?, ?, ?, ?)',
    [row.school_id, row.full_name, row.email, row.staff_id, row.mobile],
  );
};
const role = (code, scope) =>
  insertId('INSERT INTO roles (code, name, scope, is_staff_role) VALUES (?, ?, ?, ?)', [
    code,
    code,
    scope,
    scope === 'school' ? 1 : 0,
  ]);
const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return `${error.name} ${error.parent?.code ?? ''} ${error.parent?.sqlMessage ?? error.message}`;
  }
  return 'no error';
};

// The database also holds the tables of later modules, which have their own tests.
const AUTH_TABLES = [
  'academic_sessions',
  'auth_events',
  'login_challenges',
  'password_reset_tokens',
  'permissions',
  'refresh_tokens',
  'role_permissions',
  'roles',
  'schools',
  'sign_in_sessions',
  'user_roles',
  'users',
];

describe('auth schema: tables', () => {
  it('AUTH-TC-001 creates the 12 auth tables', async () => {
    const [rows] = await q(
      `SELECT TABLE_NAME AS name FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?) ORDER BY TABLE_NAME`,
      [AUTH_TABLES],
    );
    expect(rows.map((r) => r.name)).toEqual(AUTH_TABLES);
  });
});

describe('auth schema: schools and academic sessions', () => {
  it('AUTH-TC-002 rejects a reserved slug and a badly formed slug', async () => {
    expect(await errorOf(school('admin', 'ADM'))).toMatch(/chk_schools_slug_reserved/);
    expect(await errorOf(school('Green_Field', 'GRF'))).toMatch(/chk_schools_slug_format/);
  });

  it('AUTH-TC-003 rejects a duplicate slug and a lower-case school code', async () => {
    await school('greenfield-x', 'GFX');
    expect(await errorOf(school('greenfield-x', 'GFY'))).toMatch(/uq_schools_slug/);
    expect(await errorOf(school('other-x', 'gfz'))).toMatch(/chk_schools_code_format/);
  });

  it('AUTH-TC-004 rejects a primary colour that is not #RRGGBB upper-case', async () => {
    const id = await school();
    expect(
      await errorOf(q("UPDATE schools SET primary_color = '#1f6feb' WHERE id = ?", [id])),
    ).toMatch(/chk_schools_primary_color/);
  });

  it('AUTH-TC-005 allows one current academic session per school, and one in each school', async () => {
    const a = await school();
    const b = await school();
    const add = (schoolId, name, current) =>
      q(
        `INSERT INTO academic_sessions (school_id, name, starts_on, ends_on, is_current)
         VALUES (?, ?, '2026-04-01', '2027-03-31', ?)`,
        [schoolId, name, current],
      );
    await add(a, '2026–2027', 1);
    await add(b, '2026–2027', 1);
    await add(a, '2025–2026', 0);
    expect(await errorOf(add(a, '2027–2028', 1))).toMatch(/uq_academic_sessions_current_school_id/);
    expect(await errorOf(add(a, '2026–2027', 0))).toMatch(/uq_academic_sessions_school_id_name/);
  });

  it('AUTH-TC-006 rejects an academic session that ends before it starts', async () => {
    const a = await school();
    expect(
      await errorOf(
        q(
          `INSERT INTO academic_sessions (school_id, name, starts_on, ends_on)
           VALUES (?, '2026–2027', '2027-03-31', '2026-04-01')`,
          [a],
        ),
      ),
    ).toMatch(/chk_academic_sessions_dates/);
  });
});

describe('auth schema: accounts (users)', () => {
  it('AUTH-TC-007 email is unique per school but may repeat in another school', async () => {
    const a = await school();
    const b = await school();
    await user({ school_id: a, email: 'meera@example.com' });
    await user({ school_id: b, email: 'meera@example.com' });
    expect(await errorOf(user({ school_id: a, email: 'meera@example.com' }))).toMatch(
      /uq_users_school_key_email/,
    );
  });

  it('AUTH-TC-008 two super admins cannot share an email (school_id NULL)', async () => {
    await user({ email: 'root@platform.example', mobile: '+916000000100' });
    expect(
      await errorOf(user({ email: 'root@platform.example', mobile: '+916000000101' })),
    ).toMatch(/uq_users_school_key_email/);
  });

  it('AUTH-TC-009 staff ID is unique per school and may repeat in another school', async () => {
    const a = await school();
    const b = await school();
    await user({ school_id: a, staff_id: 'GIS-STF-0042' });
    await user({ school_id: b, staff_id: 'GIS-STF-0042' });
    expect(await errorOf(user({ school_id: a, staff_id: 'GIS-STF-0042' }))).toMatch(
      /uq_users_school_key_staff_id/,
    );
  });

  it('AUTH-TC-010 mobile is unique per school and may repeat in another school', async () => {
    const a = await school();
    const b = await school();
    await user({ school_id: a, mobile: '+919845012345' });
    await user({ school_id: b, mobile: '+919845012345' });
    expect(await errorOf(user({ school_id: a, mobile: '+919845012345' }))).toMatch(
      /uq_users_school_key_mobile/,
    );
  });

  it('AUTH-TC-011 rejects an upper-case email, a lower-case staff ID and a non-Indian mobile', async () => {
    const a = await school();
    expect(await errorOf(user({ school_id: a, email: 'Meera@Example.com' }))).toMatch(
      /chk_users_email_lower/,
    );
    expect(await errorOf(user({ school_id: a, staff_id: 'gis-stf-1' }))).toMatch(
      /chk_users_staff_id_format/,
    );
    expect(await errorOf(user({ school_id: a, mobile: '9845012345' }))).toMatch(
      /chk_users_mobile_format/,
    );
    expect(await errorOf(user({ school_id: a, mobile: '+915845012345' }))).toMatch(
      /chk_users_mobile_format/,
    );
  });

  it('AUTH-TC-012 a super admin needs an email and a mobile, and has no staff ID', async () => {
    expect(await errorOf(user({ email: 'root@platform.example' }))).toMatch(
      /chk_users_platform_identity/,
    );
    expect(
      await errorOf(
        user({ email: 'root@platform.example', mobile: '+916000000100', staff_id: 'X-1' }),
      ),
    ).toMatch(/chk_users_staff_id_school/);
  });

  it('AUTH-TC-013 an account needs at least one identifier', async () => {
    const a = await school();
    expect(await errorOf(user({ school_id: a }))).toMatch(/chk_users_has_identifier/);
  });

  it('AUTH-TC-014 the User model never returns the password hash by default', async () => {
    const a = await school();
    const id = await user({ school_id: a, email: 'hash@example.com' });
    await q('UPDATE users SET password_hash = ? WHERE id = ?', ['$2b$12$' + 'a'.repeat(53), id]);
    const plain = await models.User.findByPk(id, { transaction: t });
    const withPassword = await models.User.scope('withPassword').findByPk(id, { transaction: t });
    expect(plain.get('passwordHash')).toBeUndefined();
    expect(withPassword.get('passwordHash')).toHaveLength(60);
  });

  it('AUTH-TC-015 a school with accounts cannot be deleted', async () => {
    const a = await school();
    await user({ school_id: a, email: 'keep@example.com' });
    expect(await errorOf(q('DELETE FROM schools WHERE id = ?', [a]))).toMatch(/fk_users_school/);
  });
});

describe('auth schema: roles and permissions', () => {
  it('AUTH-TC-016 a super admin cannot hold a school role, and a school account no platform role', async () => {
    const a = await school();
    const staff = await user({ school_id: a, email: 'staff@example.com' });
    const root = await user({ email: 'root@platform.example', mobile: '+916000000100' });
    const schoolRole = await role('test_school_role', 'school');
    const platformRole = await role('test_platform_role', 'platform');

    await q("INSERT INTO user_roles (user_id, role_id, scope) VALUES (?, ?, 'school')", [
      staff,
      schoolRole,
    ]);
    await q("INSERT INTO user_roles (user_id, role_id, scope) VALUES (?, ?, 'platform')", [
      root,
      platformRole,
    ]);
    for (const [u, r, scope] of [
      [root, schoolRole, 'school'],
      [root, schoolRole, 'platform'],
      [staff, platformRole, 'platform'],
      [staff, platformRole, 'school'],
    ]) {
      expect(
        await errorOf(
          q('INSERT INTO user_roles (user_id, role_id, scope) VALUES (?, ?, ?)', [u, r, scope]),
        ),
      ).toMatch(/fk_user_roles_(user|role)/);
    }
  });

  it('AUTH-TC-017 a role still held by an account cannot be deleted', async () => {
    const a = await school();
    const staff = await user({ school_id: a, email: 'staff@example.com' });
    const r = await role('test_held_role', 'school');
    await q("INSERT INTO user_roles (user_id, role_id, scope) VALUES (?, ?, 'school')", [staff, r]);
    expect(await errorOf(q('DELETE FROM roles WHERE id = ?', [r]))).toMatch(/fk_user_roles_role/);
  });

  it('AUTH-TC-018 a platform role cannot be a staff role, and codes follow their patterns', async () => {
    expect(
      await errorOf(
        q(
          "INSERT INTO roles (code, name, scope, is_staff_role) VALUES ('test_x', 'x', 'platform', 1)",
        ),
      ),
    ).toMatch(/chk_roles_platform_not_staff/);
    expect(
      await errorOf(q("INSERT INTO permissions (code, description) VALUES ('Students.View', 'x')")),
    ).toMatch(/chk_permissions_code_format/);
  });

  it('AUTH-TC-019 the permission module is derived from the code', async () => {
    await q("INSERT INTO permissions (code, description) VALUES ('testmod.do_thing', 'x')");
    const [[row]] = await q("SELECT module FROM permissions WHERE code = 'testmod.do_thing'");
    expect(row.module).toBe('testmod');
  });

  it('AUTH-TC-020 the seeded matrix follows the approved decisions', () => {
    const permissionCodes = seed.PERMISSIONS.map(([code]) => code);
    const roleCodes = seed.ROLES.map(([code]) => code);
    expect(roleCodes).toEqual([
      'super_admin',
      'principal',
      'school_admin',
      'office_staff',
      'admissions_officer',
      'accountant',
      'teacher',
      'parent',
      'student',
    ]);
    for (const [roleCode, granted] of Object.entries(seed.MATRIX)) {
      expect(roleCodes).toContain(roleCode);
      for (const p of granted) expect(permissionCodes).toContain(p);
    }
    // Exact sets for every role (AUTH-TC-039 lists the admissions officer and teacher).
    // Written out, so the test does not repeat the seeder's own filter.
    const schoolPermissions = [
      'users.view',
      'users.create',
      'users.edit',
      'users.disable',
      'users.assign_roles',
      'roles.view',
      'roles.manage',
      'students.view',
      'students.create',
      'students.edit',
      'students.import',
      'students.manage_documents',
      'students.allocate_class',
      'students.promote',
      'students.transfer',
      'parents.view',
      'parents.create',
      'parents.edit',
      'parents.unlink',
      'parents.invite',
    ];
    expect(permissionCodes).toEqual(['schools.view', 'schools.manage', ...schoolPermissions]);
    expect(seed.MATRIX.super_admin).toEqual(['schools.view', 'schools.manage']);
    expect(seed.MATRIX.principal).toEqual(schoolPermissions);
    expect(seed.MATRIX.school_admin).toEqual(schoolPermissions);
    expect(seed.MATRIX.office_staff).toEqual([]);
    expect(seed.MATRIX.accountant).toEqual([]);
    expect(seed.MATRIX.parent).toEqual([]);
    expect(seed.MATRIX.student).toEqual([]);
    // Admissions officers: of the parents permissions only view and create (DB-Q-16).
    expect(seed.MATRIX.admissions_officer.filter((p) => p.startsWith('parents.'))).toEqual([
      'parents.view',
      'parents.create',
    ]);
    const twoStep = seed.ROLES.filter((r) => r[4] === 1).map((r) => r[0]);
    expect(twoStep).toEqual(['super_admin', 'principal', 'school_admin']);
  });
});

describe('auth schema: sign-in sessions, tokens, two-step and reset links', () => {
  const session = (userId, extra = '') =>
    insertId(
      `INSERT INTO sign_in_sessions (user_id, keep_logged_in, expires_at, ip_address${extra ? ', revoked_at' : ''})
       VALUES (?, 0, UTC_TIMESTAMP() + INTERVAL 12 HOUR, '127.0.0.1'${extra ? `, ${extra}` : ''})`,
      [userId],
    );
  const hash = (c) => c.repeat(64);

  it('AUTH-TC-021 a revoked sign-in session needs a reason', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 's@example.com' });
    expect(await errorOf(session(u, 'UTC_TIMESTAMP()'))).toMatch(/chk_sign_in_sessions_revoked/);
  });

  it('AUTH-TC-022 a refresh token hash is unique and a token is replaced at most once', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 's@example.com' });
    const s = await session(u);
    const token = (h, jti) =>
      insertId(
        `INSERT INTO refresh_tokens (sign_in_session_id, token_hash, jti, expires_at)
         VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 12 HOUR)`,
        [s, h, jti],
      );
    const t1 = await token(hash('a'), '00000000-0000-4000-8000-000000000001');
    const t2 = await token(hash('b'), '00000000-0000-4000-8000-000000000002');
    const t3 = await token(hash('c'), '00000000-0000-4000-8000-000000000003');
    expect(await errorOf(token(hash('a'), '00000000-0000-4000-8000-000000000004'))).toMatch(
      /uq_refresh_tokens_token_hash/,
    );
    await q('UPDATE refresh_tokens SET replaced_by_id = ? WHERE id = ?', [t2, t1]);
    expect(
      await errorOf(q('UPDATE refresh_tokens SET replaced_by_id = ? WHERE id = ?', [t2, t3])),
    ).toMatch(/uq_refresh_tokens_replaced_by_id/);
  });

  it('AUTH-TC-023 a two-step attempt allows at most 3 wrong codes and 5 resends', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'p@example.com', mobile: '+916000000001' });
    const id = await insertId(
      `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at, code_expires_at,
         expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE,
         UTC_TIMESTAMP() + INTERVAL 15 MINUTE)`,
      [u, hash('d'), hash('e')],
    );
    await q('UPDATE login_challenges SET wrong_code_count = 3, resend_count = 5 WHERE id = ?', [
      id,
    ]);
    expect(
      await errorOf(q('UPDATE login_challenges SET wrong_code_count = 4 WHERE id = ?', [id])),
    ).toMatch(/chk_login_challenges_wrong_codes/);
    expect(
      await errorOf(q('UPDATE login_challenges SET resend_count = 6 WHERE id = ?', [id])),
    ).toMatch(/chk_login_challenges_resends/);
    expect(
      await errorOf(q("UPDATE login_challenges SET status = 'passed' WHERE id = ?", [id])),
    ).toMatch(/chk_login_challenges_ended/);
    await q(
      "UPDATE login_challenges SET status = 'passed', ended_at = UTC_TIMESTAMP() WHERE id = ?",
      [id],
    );
  });

  it('AUTH-TC-024 a reset or invitation link ends with a status and an end time together', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'r@example.com' });
    const link = (purpose, h) =>
      insertId(
        `INSERT INTO password_reset_tokens (user_id, purpose, token_hash, expires_at, requested_ip)
         VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 30 MINUTE, '127.0.0.1')`,
        [u, purpose, h],
      );
    const id = await link('reset', hash('f'));
    expect(
      await errorOf(q("UPDATE password_reset_tokens SET status = 'used' WHERE id = ?", [id])),
    ).toMatch(/chk_password_reset_tokens_ended/);
    await q(
      "UPDATE password_reset_tokens SET status = 'used', ended_at = UTC_TIMESTAMP() WHERE id = ?",
      [id],
    );
    await link('invitation', hash('9'));
    expect(await errorOf(link('other', hash('8')))).toMatch(/purpose|Data truncated/);
  });

  it('AUTH-TC-025 deleting an account removes its auth rows and keeps its security events', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'gone@example.com' });
    const r = await role('test_gone_role', 'school');
    await q("INSERT INTO user_roles (user_id, role_id, scope) VALUES (?, ?, 'school')", [u, r]);
    const s = await session(u);
    await q(
      `INSERT INTO refresh_tokens (sign_in_session_id, token_hash, jti, expires_at)
       VALUES (?, ?, '00000000-0000-4000-8000-0000000000aa', UTC_TIMESTAMP() + INTERVAL 1 HOUR)`,
      [s, hash('7')],
    );
    await q(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip)
       VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 30 MINUTE, '127.0.0.1')`,
      [u, hash('6')],
    );
    const ev = await insertId(
      `INSERT INTO auth_events (event_type, user_id, school_id, ip_address)
       VALUES ('login_succeeded', ?, ?, '127.0.0.1')`,
      [u, a],
    );
    await q(
      `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at, code_expires_at,
         expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE,
         UTC_TIMESTAMP() + INTERVAL 15 MINUTE)`,
      [u, hash('5'), hash('4')],
    );

    await q('DELETE FROM users WHERE id = ?', [u]);

    const [[counts]] = await q(
      `SELECT (SELECT COUNT(*) FROM user_roles WHERE user_id = :u) AS roles,
              (SELECT COUNT(*) FROM sign_in_sessions WHERE user_id = :u) AS sessions,
              (SELECT COUNT(*) FROM refresh_tokens WHERE sign_in_session_id = :s) AS tokens,
              (SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = :u) AS links,
              (SELECT COUNT(*) FROM login_challenges WHERE user_id = :u) AS challenges`,
      { u, s },
    );
    expect(counts).toEqual({ roles: 0, sessions: 0, tokens: 0, links: 0, challenges: 0 });
    const [[event]] = await q('SELECT user_id, school_id FROM auth_events WHERE id = ?', [ev]);
    expect(event).toEqual({ user_id: null, school_id: a });
  });

  it('AUTH-TC-026 a security event reason must be a lower-case code', async () => {
    expect(
      await errorOf(
        q(
          "INSERT INTO auth_events (event_type, reason, ip_address) VALUES ('login_failed', 'Bad Password!', '1.1.1.1')",
        ),
      ),
    ).toMatch(/chk_auth_events_reason_format/);
  });
});

// Fixes from /db-design-review auth (2026-12-01): AUTH-TC-031..037.
describe('auth schema: review fixes', () => {
  const hash = (c) => c.repeat(64);
  const session = (userId) =>
    insertId(
      `INSERT INTO sign_in_sessions (user_id, expires_at, ip_address)
       VALUES (?, UTC_TIMESTAMP() + INTERVAL 12 HOUR, '127.0.0.1')`,
      [userId],
    );
  const challenge = (userId, h) =>
    insertId(
      `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at, code_expires_at,
         expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE,
         UTC_TIMESTAMP() + INTERVAL 15 MINUTE)`,
      [userId, h, h],
    );
  const link = (userId, purpose, h, requestedBy = null) =>
    insertId(
      `INSERT INTO password_reset_tokens (user_id, purpose, token_hash, expires_at, requested_ip,
         requested_by_user_id)
       VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 30 MINUTE, '127.0.0.1', ?)`,
      [userId, purpose, h, requestedBy],
    );
  const explainOf = async (run) => {
    let sql;
    await run((logged) => {
      sql = logged.replace(/^Executing \([^)]*\):\s*/, '');
    });
    const [[plan]] = await q(`EXPLAIN ${sql}`);
    return plan;
  };

  it('AUTH-TC-031 User.findByIdentifier finds the account of this school only, through the unique index', async () => {
    const a = await school();
    const b = await school();
    const mine = await user({ school_id: a, email: 'same@example.com', staff_id: 'GIS-STF-0009' });
    await user({ school_id: b, email: 'same@example.com', staff_id: 'GIS-STF-0009' });
    const root = await user({ email: 'same@example.com', mobile: '+916000000200' });

    const byEmail = await models.User.findByIdentifier(
      a,
      { email: 'same@example.com' },
      { transaction: t },
    );
    const byStaffId = await models.User.findByIdentifier(
      a,
      { staffId: 'GIS-STF-0009' },
      { transaction: t },
    );
    const onPlatform = await models.User.findByIdentifier(
      0,
      { email: 'same@example.com' },
      { transaction: t },
    );
    expect([byEmail.id, byStaffId.id, onPlatform.id]).toEqual([mine, mine, root]);
    expect(byEmail.get('passwordHash')).toBeUndefined();

    const emailPlan = await explainOf((logging) =>
      models.User.findByIdentifier(a, { email: 'same@example.com' }, { transaction: t, logging }),
    );
    const staffPlan = await explainOf((logging) =>
      models.User.findByIdentifier(a, { staffId: 'GIS-STF-0009' }, { transaction: t, logging }),
    );
    expect([emailPlan.type, emailPlan.key]).toEqual(['const', 'uq_users_school_key_email']);
    expect([staffPlan.type, staffPlan.key]).toEqual(['const', 'uq_users_school_key_staff_id']);
    expect(() => models.User.findByIdentifier(a, { email: 'x@example.com', staffId: 'X' })).toThrow(
      TypeError,
    );
  });

  it('AUTH-TC-032 an account can never change school, or move between a school and the platform', async () => {
    const a = await school();
    const b = await school();
    const u = await user({ school_id: a, email: 'stay@example.com', mobile: '+916000000300' });
    expect(await errorOf(q('UPDATE users SET school_id = ? WHERE id = ?', [b, u]))).toMatch(
      /trg_users_school_id_immutable/,
    );
    expect(await errorOf(q('UPDATE users SET school_id = NULL WHERE id = ?', [u]))).toMatch(
      /trg_users_school_id_immutable/,
    );
    // A super admin (no school) cannot be moved into a school either.
    const root = await user({ email: 'root3@platform.example', mobile: '+916000000301' });
    expect(await errorOf(q('UPDATE users SET school_id = ? WHERE id = ?', [a, root]))).toMatch(
      /trg_users_school_id_immutable/,
    );
    await q("UPDATE users SET full_name = 'Renamed' WHERE id = ?", [u]);
  });

  it('AUTH-TC-033 at most one pending two-step attempt and one live emailed link per account', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'p@example.com', mobile: '+916000000400' });
    const admin = await user({ school_id: a, email: 'admin@example.com' });
    const c1 = await challenge(u, hash('1'));
    expect(await errorOf(challenge(u, hash('2')))).toMatch(/uq_login_challenges_pending_user_id/);
    await q(
      "UPDATE login_challenges SET status = 'superseded', ended_at = UTC_TIMESTAMP() WHERE id = ?",
      [c1],
    );
    await challenge(u, hash('2'));

    const l1 = await link(u, 'invitation', hash('3'), admin);
    expect(await errorOf(link(u, 'reset', hash('4')))).toMatch(
      /uq_password_reset_tokens_pending_user_id/,
    );
    await q(
      "UPDATE password_reset_tokens SET status = 'superseded', ended_at = UTC_TIMESTAMP() WHERE id = ?",
      [l1],
    );
    await link(u, 'reset', hash('4'));

    await q('DELETE FROM users WHERE id = ?', [admin]);
    const [[row]] = await q('SELECT requested_by_user_id FROM password_reset_tokens WHERE id = ?', [
      l1,
    ]);
    expect(row.requested_by_user_id).toBeNull();
  });

  it('AUTH-TC-034 rejects an email with non-ASCII characters', async () => {
    const a = await school();
    expect(await errorOf(user({ school_id: a, email: 'josé@example.com' }))).toMatch(
      /chk_users_email_ascii/,
    );
  });

  it('AUTH-TC-035 User.assignRole sets the role scope; a school role on a super admin still fails', async () => {
    const a = await school();
    const staff = await user({ school_id: a, email: 'staff@example.com' });
    const root = await user({ email: 'root2@platform.example', mobile: '+916000000500' });
    await role('test_assign_role', 'school');
    await models.User.assignRole(staff, 'test_assign_role', { transaction: t });
    const [[row]] = await q('SELECT scope FROM user_roles WHERE user_id = ?', [staff]);
    expect(row.scope).toBe('school');
    await expect(models.User.assignRole(staff, 'no_such_role', { transaction: t })).rejects.toThrow(
      'assignRole: unknown role "no_such_role"',
    );
    expect(
      await errorOf(models.User.assignRole(root, 'test_assign_role', { transaction: t })),
    ).toMatch(/fk_user_roles_user/);
  });

  it('AUTH-TC-036 deleting a sign-in session removes its whole refresh token chain', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'chain@example.com' });
    const s = await session(u);
    const token = (h, n) =>
      insertId(
        `INSERT INTO refresh_tokens (sign_in_session_id, token_hash, jti, expires_at)
         VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 12 HOUR)`,
        [s, h, `00000000-0000-4000-8000-00000000010${n}`],
      );
    const t1 = await token(hash('a'), 1);
    const t2 = await token(hash('b'), 2);
    const t3 = await token(hash('c'), 3);
    await q(
      'UPDATE refresh_tokens SET used_at = UTC_TIMESTAMP(), replaced_by_id = ? WHERE id = ?',
      [t2, t1],
    );
    await q(
      'UPDATE refresh_tokens SET used_at = UTC_TIMESTAMP(), replaced_by_id = ? WHERE id = ?',
      [t3, t2],
    );
    await q('DELETE FROM sign_in_sessions WHERE id = ?', [s]);
    const [[{ left }]] = await q(
      'SELECT COUNT(*) AS `left` FROM refresh_tokens WHERE sign_in_session_id = ?',
      [s],
    );
    expect(left).toBe(0);
  });

  it('AUTH-TC-037 a permission code fits its column (module up to 30, action up to 29)', async () => {
    const insert = (code) =>
      q('INSERT INTO permissions (code, description) VALUES (?, ?)', [code, 'x']);
    const ok = `${'m'.repeat(30)}.${'a'.repeat(29)}`;
    await insert(ok);
    // Both refused codes are exactly 60 characters, so they fit `code`. A 30-character action can
    // only be refused by the CHECK; a 31-character module is already refused by the generated
    // column `module` (VARCHAR(30)), before the CHECK runs.
    const longAction = `${'n'.repeat(29)}.${'a'.repeat(30)}`;
    const longModule = `${'o'.repeat(31)}.${'a'.repeat(28)}`;
    expect([longAction.length, longModule.length]).toEqual([60, 60]);
    expect(await errorOf(insert(longAction))).toMatch(/chk_permissions_code_format/);
    expect(await errorOf(insert(longModule))).toMatch(/Data too long for column 'module'/);
  });
});

// Fixes from the qa-reviewer (2026-12-01): AUTH-TC-029 (automated), AUTH-TC-038..040.
describe('auth schema: qa-review fixes', () => {
  const sample = require('../../seeders/sample/20261130130002-auth-dev-sample.cjs');
  const fakeQueryInterface = (database) => ({
    sequelize: {
      config: { database },
      transaction: () => Promise.reject(new Error('DB WAS TOUCHED')),
      query: () => Promise.reject(new Error('DB WAS TOUCHED')),
    },
  });

  it('AUTH-TC-029 the sample seeder writes only to the test database or the one named in SAMPLE_SEED_DATABASE', async () => {
    const env = {
      NODE_ENV: 'development',
      DB_NAME_TEST: 'school_test',
      SAMPLE_SEED_DATABASE: 'school_dev',
    };
    expect(() => sample.assertSampleTarget('school_test', env)).not.toThrow();
    expect(() => sample.assertSampleTarget('school_dev', env)).not.toThrow();
    expect(() => sample.assertSampleTarget('school_prod', env)).toThrow(
      /refuses database "school_prod"/,
    );
    expect(() =>
      sample.assertSampleTarget('school_dev', { ...env, SAMPLE_SEED_DATABASE: '' }),
    ).toThrow(/refuses database/);
    expect(() =>
      sample.assertSampleTarget('school_test', { ...env, NODE_ENV: 'production' }),
    ).toThrow(/never run in production/);
    expect(() => sample.assertSampleTarget('school', { ...env, DB_NAME_TEST: 'school' })).toThrow(
      /refuses database/,
    );
    // The real up/down refuse a non-allowed database before touching it.
    await expect(sample.up(fakeQueryInterface('real_estate_prod'))).rejects.toThrow(
      /refuses database/,
    );
    await expect(sample.down(fakeQueryInterface('real_estate_prod'))).rejects.toThrow(
      /refuses database/,
    );
  });

  it('AUTH-TC-038 findByIdentifier on the withPassword scope returns the password hash', async () => {
    const a = await school();
    const id = await user({ school_id: a, email: 'login@example.com' });
    await q('UPDATE users SET password_hash = ? WHERE id = ?', ['$2b$12$' + 'b'.repeat(53), id]);
    const found = await models.User.scope('withPassword').findByIdentifier(
      a,
      { email: 'login@example.com' },
      { transaction: t },
    );
    expect(found.id).toBe(id);
    expect(found.get('passwordHash')).toHaveLength(60);
  });

  it('AUTH-TC-391 the withPassword scope selects password_hash once, also with an include', async () => {
    const a = await school();
    const id = await user({ school_id: a, email: 'scope@example.com' });
    await q('UPDATE users SET password_hash = ? WHERE id = ?', ['$2b$12$' + 'c'.repeat(53), id]);
    const sql = [];
    const logging = (text) => sql.push(text);
    const plain = await models.User.scope('withPassword').findByPk(id, { transaction: t, logging });
    const withRoles = await models.User.scope('withPassword').findByPk(id, {
      include: [
        { model: models.Role, as: 'roles', attributes: ['code'], through: { attributes: [] } },
      ],
      transaction: t,
      logging,
    });
    expect(plain.get('passwordHash')).toHaveLength(60);
    expect(withRoles.get('passwordHash')).toHaveLength(60);
    expect(sql).toHaveLength(2);
    for (const text of sql) expect(text.match(/`password_hash`/g)).toHaveLength(1);
    // The default scope still never selects it.
    const hidden = await models.User.findByPk(id, { transaction: t });
    expect(hidden.get('passwordHash')).toBeUndefined();
  });

  it('AUTH-TC-398 SignInSession.lastUsedAt defaults to the DB CURRENT_TIMESTAMP, like the migration', async () => {
    const a = await school();
    const id = await user({ school_id: a, email: 'lastused@example.com' });
    const sql = [];
    const session = await models.SignInSession.create(
      { userId: id, expiresAt: new Date(Date.now() + 3_600_000), ipAddress: '203.0.113.1' },
      { transaction: t, logging: (text) => sql.push(text) },
    );
    const insert = sql.find((text) => /INSERT INTO `sign_in_sessions`/.test(text));
    expect(insert).toMatch(/CURRENT_TIMESTAMP/);
    const [[row]] = await q(
      'SELECT last_used_at IS NOT NULL AS has, ABS(TIMESTAMPDIFF(SECOND, last_used_at, NOW())) AS diff FROM sign_in_sessions WHERE id = ?',
      [session.id],
    );
    expect(Number(row.has)).toBe(1);
    expect(Number(row.diff)).toBeLessThanOrEqual(5);
  });

  // A queryInterface that answers the seeders' reads and reports `roleRows` inserted rows for
  // every INSERT ... SELECT into user_roles (0: no account or role matched).
  const seederQueryInterface = (roleRows) => ({
    sequelize: {
      config: { database: sequelize.config.database },
      QueryTypes: sequelize.QueryTypes,
      transaction: (work) => work({}),
      query: async (sql, { replacements } = {}) => {
        if (/SELECT COUNT\(\*\) AS found FROM roles/.test(sql))
          return [[{ found: replacements[0].length }], null];
        if (/SELECT id FROM schools/.test(sql)) return [[{ id: 1 }], null];
        if (/INSERT INTO user_roles/.test(sql)) return [0, roleRows];
        return [1, 1];
      },
    },
  });

  it('AUTH-TC-397 the sample and e2e seeders throw when a user_roles INSERT ... SELECT adds no row', async () => {
    const e2e = require('../../../../e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs');
    for (const seeder of [sample, e2e]) {
      await expect(seeder.up(seederQueryInterface(0))).rejects.toThrow(/user_roles/);
      await expect(seeder.up(seederQueryInterface(1))).resolves.toBeUndefined();
    }
  }, 60_000);

  it('AUTH-TC-039 admissions officers and teachers get exactly the approved permissions', () => {
    expect(seed.MATRIX.admissions_officer).toEqual([
      'students.view',
      'students.create',
      'students.import',
      'students.manage_documents',
      'parents.view',
      'parents.create',
    ]);
    expect(seed.MATRIX.teacher).toEqual(['students.view', 'parents.view']);
    for (const r of ['office_staff', 'accountant', 'parent', 'student'])
      expect(seed.MATRIX[r]).toEqual([]);
  });

  it('AUTH-TC-040 the reference seeder writes the approved data and can run twice', async () => {
    // Commits reference data (roles, permissions, links) to the _test DB: the same rows `db:seed` writes.
    await seed.up(sequelize.getQueryInterface());
    // The update branch: a changed role name and permission description are restored on re-run.
    await sequelize.query(
      "UPDATE roles SET name = 'Changed', is_staff_role = 0 WHERE code = 'teacher'",
    );
    await sequelize.query(
      "UPDATE permissions SET description = 'Changed' WHERE code = 'students.view'",
    );
    await seed.up(sequelize.getQueryInterface());
    const [[teacher]] = await sequelize.query(
      "SELECT name, is_staff_role FROM roles WHERE code = 'teacher'",
    );
    expect(teacher).toEqual({ name: 'Teacher', is_staff_role: 1 });
    const [[studentsView]] = await sequelize.query(
      "SELECT description FROM permissions WHERE code = 'students.view'",
    );
    expect(studentsView.description).toBe(
      seed.PERMISSIONS.find(([code]) => code === 'students.view')[1],
    );
    const roleCodes = seed.ROLES.map(([code]) => code);
    const permissionCodes = seed.PERMISSIONS.map(([code]) => code);
    const [[counts]] = await sequelize.query(
      `SELECT (SELECT COUNT(*) FROM roles WHERE code IN (:roleCodes)) AS roles,
              (SELECT COUNT(*) FROM permissions WHERE code IN (:permissionCodes)) AS permissions,
              (SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
                 WHERE r.code IN (:roleCodes)) AS links`,
      { replacements: { roleCodes, permissionCodes } },
    );
    expect(counts).toEqual({ roles: 9, permissions: 22, links: 50 });
    const [rows] = await sequelize.query(
      `SELECT r.code, COUNT(rp.permission_id) AS n FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id WHERE r.code IN (:roleCodes)
       GROUP BY r.code`,
      { replacements: { roleCodes } },
    );
    const byRole = Object.fromEntries(rows.map((r) => [r.code, Number(r.n)]));
    for (const [code, granted] of Object.entries(seed.MATRIX))
      expect(byRole[code]).toBe(granted.length);
  });
});

// Second review (db-architect + qa-reviewer, 2026-12-01): school-isolation triggers and the
// constraints that had no test yet. AUTH-TC-041..052.
describe('auth schema: isolation triggers and remaining constraints', () => {
  const hash = (c) => c.repeat(64);
  const session = (userId) =>
    insertId(
      `INSERT INTO sign_in_sessions (user_id, expires_at, ip_address)
       VALUES (?, UTC_TIMESTAMP() + INTERVAL 12 HOUR, '127.0.0.1')`,
      [userId],
    );
  const refreshToken = (sessionId, h, jti) =>
    insertId(
      `INSERT INTO refresh_tokens (sign_in_session_id, token_hash, jti, expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 12 HOUR)`,
      [sessionId, h, jti],
    );
  const challenge = (userId, h) =>
    insertId(
      `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at, code_expires_at,
         expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE,
         UTC_TIMESTAMP() + INTERVAL 15 MINUTE)`,
      [userId, h, h],
    );
  const link = (userId, h, requestedBy = null, purpose = 'invitation') =>
    insertId(
      `INSERT INTO password_reset_tokens (user_id, purpose, token_hash, expires_at, requested_ip,
         requested_by_user_id)
       VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 72 HOUR, '127.0.0.1', ?)`,
      [userId, purpose, h, requestedBy],
    );
  const event = (userId, schoolId, type = 'login_succeeded') =>
    insertId(
      `INSERT INTO auth_events (event_type, user_id, school_id, ip_address)
       VALUES (?, ?, ?, '127.0.0.1')`,
      [type, userId, schoolId],
    );

  it('AUTH-TC-041 an academic session can never move to another school', async () => {
    const a = await school();
    const b = await school();
    const id = await insertId(
      `INSERT INTO academic_sessions (school_id, name, starts_on, ends_on)
       VALUES (?, '2026–2027', '2026-04-01', '2027-03-31')`,
      [a],
    );
    expect(
      await errorOf(q('UPDATE academic_sessions SET school_id = ? WHERE id = ?', [b, id])),
    ).toMatch(/trg_academic_sessions_school_id_immutable/);
    await q('UPDATE academic_sessions SET is_current = 1 WHERE id = ?', [id]);
  });

  it('AUTH-TC-042 an invitation is sent by an account of the same school (or a super admin) and never re-pointed', async () => {
    const a = await school();
    const b = await school();
    const invited = await user({ school_id: a, email: 'new@example.com' });
    const otherInvited = await user({ school_id: a, email: 'new2@example.com' });
    const adminA = await user({ school_id: a, email: 'admin-a@example.com' });
    const adminB = await user({ school_id: b, email: 'admin-b@example.com' });
    const root = await user({ email: 'root4@platform.example', mobile: '+916000000600' });

    expect(await errorOf(link(invited, hash('1'), adminB))).toMatch(
      /trg_password_reset_tokens_same_school/,
    );
    const l1 = await link(invited, hash('2'), adminA);
    const l2 = await link(otherInvited, hash('3'), root);
    await link(adminB, hash('4'), null, 'reset');

    expect(
      await errorOf(q('UPDATE password_reset_tokens SET user_id = ? WHERE id = ?', [adminB, l1])),
    ).toMatch(/trg_password_reset_tokens_owner_immutable/);
    expect(
      await errorOf(
        q('UPDATE password_reset_tokens SET requested_by_user_id = ? WHERE id = ?', [adminB, l2]),
      ),
    ).toMatch(/trg_password_reset_tokens_owner_immutable/);
    // Ending a link (the normal update) still works.
    await q(
      "UPDATE password_reset_tokens SET status = 'used', ended_at = UTC_TIMESTAMP() WHERE id = ?",
      [l1],
    );
  });

  it('AUTH-TC-043 a security event carries its account school and can never be changed', async () => {
    const a = await school();
    const b = await school();
    const staff = await user({ school_id: a, email: 'ev@example.com' });
    const root = await user({ email: 'root5@platform.example', mobile: '+916000000700' });

    await event(staff, a);
    await event(root, null);
    await event(null, b, 'login_failed'); // unknown identifier at school B
    expect(await errorOf(event(staff, b))).toMatch(/trg_auth_events_same_school/);
    expect(await errorOf(event(staff, null))).toMatch(/trg_auth_events_same_school/);
    expect(await errorOf(event(root, a))).toMatch(/trg_auth_events_same_school/);

    const id = await event(staff, a, 'logout');
    expect(
      await errorOf(q("UPDATE auth_events SET event_type = 'login_failed' WHERE id = ?", [id])),
    ).toMatch(/trg_auth_events_append_only/);
    expect(await errorOf(q('UPDATE auth_events SET school_id = ? WHERE id = ?', [b, id]))).toMatch(
      /trg_auth_events_append_only/,
    );
    // The purge deletes rows; deleting is allowed.
    await q('DELETE FROM auth_events WHERE id = ?', [id]);
  });

  it('AUTH-TC-044 sessions, refresh tokens and two-step attempts never change account or session', async () => {
    const a = await school();
    const b = await school();
    const u = await user({ school_id: a, email: 'mine@example.com', mobile: '+916000000800' });
    const other = await user({ school_id: b, email: 'theirs@example.com' });
    const s1 = await session(u);
    const s2 = await session(other);
    const rt = await refreshToken(s1, hash('a'), '00000000-0000-4000-8000-000000000201');
    const c = await challenge(u, hash('b'));

    expect(
      await errorOf(q('UPDATE sign_in_sessions SET user_id = ? WHERE id = ?', [other, s1])),
    ).toMatch(/trg_sign_in_sessions_user_id_immutable/);
    expect(
      await errorOf(q('UPDATE refresh_tokens SET sign_in_session_id = ? WHERE id = ?', [s2, rt])),
    ).toMatch(/trg_refresh_tokens_sign_in_session_id_immutable/);
    expect(
      await errorOf(q('UPDATE login_challenges SET user_id = ? WHERE id = ?', [other, c])),
    ).toMatch(/trg_login_challenges_user_id_immutable/);
    // The normal updates still work.
    await q(
      "UPDATE sign_in_sessions SET revoked_at = UTC_TIMESTAMP(), revoke_reason = 'logout' WHERE id = ?",
      [s1],
    );
    await q('UPDATE refresh_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ?', [rt]);
    await q('UPDATE login_challenges SET wrong_code_count = 1 WHERE id = ?', [c]);
  });

  it('AUTH-TC-045 the migration creates exactly the 25 CHECK constraints and the 9 triggers', async () => {
    const [checks] = await q(
      `SELECT COUNT(*) AS n FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = 'CHECK' AND TABLE_NAME IN (?)`,
      [AUTH_TABLES],
    );
    expect(Number(checks[0].n)).toBe(25);
    const [triggers] = await q(
      `SELECT TRIGGER_NAME AS name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event,
              EVENT_OBJECT_TABLE AS tbl
       FROM information_schema.TRIGGERS
       WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE IN (?) ORDER BY TRIGGER_NAME`,
      [AUTH_TABLES],
    );
    expect(triggers.map((r) => `${r.name} ${r.timing} ${r.event} ${r.tbl}`)).toEqual([
      'trg_academic_sessions_school_id_immutable BEFORE UPDATE academic_sessions',
      'trg_auth_events_append_only BEFORE UPDATE auth_events',
      'trg_auth_events_same_school BEFORE INSERT auth_events',
      'trg_login_challenges_user_id_immutable BEFORE UPDATE login_challenges',
      'trg_password_reset_tokens_owner_immutable BEFORE UPDATE password_reset_tokens',
      'trg_password_reset_tokens_same_school BEFORE INSERT password_reset_tokens',
      'trg_refresh_tokens_sign_in_session_id_immutable BEFORE UPDATE refresh_tokens',
      'trg_sign_in_sessions_user_id_immutable BEFORE UPDATE sign_in_sessions',
      'trg_users_school_id_immutable BEFORE UPDATE users',
    ]);
  });

  it('AUTH-TC-046 sessions, two-step attempts, codes and links must expire after they start', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'exp@example.com', mobile: '+916000000900' });
    expect(
      await errorOf(
        q(
          `INSERT INTO sign_in_sessions (user_id, expires_at, ip_address, created_at)
           VALUES (?, '2026-01-01 00:00:00', '127.0.0.1', '2026-01-01 00:00:00')`,
          [u],
        ),
      ),
    ).toMatch(/chk_sign_in_sessions_expiry/);
    expect(
      await errorOf(
        q(
          `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at,
             code_expires_at, expires_at)
           VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 15 MINUTE)`,
          [u, hash('c'), hash('c')],
        ),
      ),
    ).toMatch(/chk_login_challenges_code_expiry/);
    expect(
      await errorOf(
        q(
          `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at,
             code_expires_at, expires_at, created_at)
           VALUES (?, ?, ?, '2026-01-01 00:00:00', '2026-01-01 00:05:00', '2026-01-01 00:00:00',
             '2026-01-01 00:00:00')`,
          [u, hash('d'), hash('d')],
        ),
      ),
    ).toMatch(/chk_login_challenges_expiry/);
    expect(
      await errorOf(
        q(
          `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip,
             created_at)
           VALUES (?, ?, '2026-01-01 00:00:00', '127.0.0.1', '2026-01-01 00:00:00')`,
          [u, hash('e')],
        ),
      ),
    ).toMatch(/chk_password_reset_tokens_expiry/);
  });

  it('AUTH-TC-047 role codes follow their pattern and www / api are reserved slugs', async () => {
    expect(
      await errorOf(
        q(
          "INSERT INTO roles (code, name, scope, is_staff_role) VALUES ('Bad-Role', 'x', 'school', 1)",
        ),
      ),
    ).toMatch(/chk_roles_code_format/);
    expect(await errorOf(school('www', 'WWW'))).toMatch(/chk_schools_slug_reserved/);
    expect(await errorOf(school('api', 'API'))).toMatch(/chk_schools_slug_reserved/);
  });

  it('AUTH-TC-048 refresh token ids, two-step token hashes and link token hashes are unique', async () => {
    const a = await school();
    const u = await user({ school_id: a, email: 'uq@example.com', mobile: '+916000001000' });
    const v = await user({ school_id: a, email: 'uq2@example.com' });
    const s = await session(u);
    await refreshToken(s, hash('1'), '00000000-0000-4000-8000-000000000301');
    expect(
      await errorOf(refreshToken(s, hash('2'), '00000000-0000-4000-8000-000000000301')),
    ).toMatch(/uq_refresh_tokens_jti/);
    await challenge(u, hash('3'));
    expect(await errorOf(challenge(v, hash('3')))).toMatch(/uq_login_challenges_token_hash/);
    await link(u, hash('4'), null, 'reset');
    expect(await errorOf(link(v, hash('4'), null, 'reset'))).toMatch(
      /uq_password_reset_tokens_token_hash/,
    );
  });

  it('AUTH-TC-049 two super admins cannot share a mobile (platform key 0)', async () => {
    await user({ email: 'root6@platform.example', mobile: '+916000001100' });
    expect(
      await errorOf(user({ email: 'root7@platform.example', mobile: '+916000001100' })),
    ).toMatch(/uq_users_school_key_mobile/);
  });

  it('AUTH-TC-050 a school with sessions or events cannot be deleted; permission links go with their role or permission', async () => {
    const a = await school();
    await q(
      `INSERT INTO academic_sessions (school_id, name, starts_on, ends_on)
       VALUES (?, '2026–2027', '2026-04-01', '2027-03-31')`,
      [a],
    );
    expect(await errorOf(q('DELETE FROM schools WHERE id = ?', [a]))).toMatch(
      /fk_academic_sessions_school/,
    );
    const b = await school();
    await event(null, b, 'login_failed');
    expect(await errorOf(q('DELETE FROM schools WHERE id = ?', [b]))).toMatch(
      /fk_auth_events_school/,
    );

    const r = await role('test_link_role', 'school');
    const p1 = await insertId(
      "INSERT INTO permissions (code, description) VALUES ('testlink.one', 'x')",
    );
    const p2 = await insertId(
      "INSERT INTO permissions (code, description) VALUES ('testlink.two', 'x')",
    );
    await q('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?), (?, ?)', [
      r,
      p1,
      r,
      p2,
    ]);
    const links = async () => {
      const [[row]] = await q('SELECT COUNT(*) AS n FROM role_permissions WHERE role_id = ?', [r]);
      return Number(row.n);
    };
    await q('DELETE FROM permissions WHERE id = ?', [p1]);
    expect(await links()).toBe(1);
    await q('DELETE FROM roles WHERE id = ?', [r]);
    expect(await links()).toBe(0);
  });

  it('AUTH-TC-051 an unknown security event type is refused', async () => {
    expect(await errorOf(event(null, null, 'password_guessed'))).toMatch(
      /event_type|Data truncated/,
    );
  });

  it('AUTH-TC-053 school codes, role codes and permission codes are unique', async () => {
    await school('unique-a', 'UQA');
    expect(await errorOf(school('unique-b', 'UQA'))).toMatch(/uq_schools_code/);
    await role('test_unique_role', 'school');
    expect(await errorOf(role('test_unique_role', 'school'))).toMatch(/uq_roles_code/);
    const permission = () =>
      q("INSERT INTO permissions (code, description) VALUES ('testuq.same', 'x')");
    await permission();
    expect(await errorOf(permission())).toMatch(/uq_permissions_code/);
  });

  it('AUTH-TC-052 every ENUM in the models equals the ENUM in the database', async () => {
    const [columns] = await q(
      `SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, COLUMN_TYPE AS type
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND DATA_TYPE = 'enum'`,
    );
    const dbEnums = Object.fromEntries(
      columns.map((c) => [
        `${c.tbl}.${c.col}`,
        [...c.type.matchAll(/'([^']*)'/g)].map((m) => m[1]),
      ]),
    );
    const modelEnums = {};
    for (const model of Object.values(models)) {
      for (const attribute of Object.values(model.getAttributes())) {
        if (attribute.type?.key === 'ENUM') {
          modelEnums[`${model.getTableName()}.${attribute.field}`] = attribute.values;
        }
      }
    }
    // Every ENUM column except the generated users.scope is declared in a model.
    expect(Object.keys(modelEnums).sort()).toEqual(
      Object.keys(dbEnums)
        .filter((key) => key !== 'users.scope')
        .sort(),
    );
    for (const [key, values] of Object.entries(modelEnums)) expect(values).toEqual(dbEnums[key]);
  });
});
