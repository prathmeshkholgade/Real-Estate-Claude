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

describe('auth schema: tables', () => {
  it('AUTH-TC-001 creates the 12 auth tables', async () => {
    const [rows] = await q(
      `SELECT TABLE_NAME AS name FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME NOT IN ('sequelize_meta', 'sequelize_data')
       ORDER BY TABLE_NAME`,
    );
    expect(rows.map((r) => r.name)).toEqual([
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
    ]);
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
    expect(seed.MATRIX.office_staff).toEqual([]);
    expect(seed.MATRIX.accountant).toEqual([]);
    expect(seed.MATRIX.admissions_officer).toEqual(
      expect.arrayContaining(['parents.view', 'parents.create']),
    );
    expect(seed.MATRIX.admissions_officer).not.toContain('students.edit');
    expect(seed.MATRIX.super_admin.every((p) => p.startsWith('schools.'))).toBe(true);
    expect(seed.MATRIX.principal.some((p) => p.startsWith('schools.'))).toBe(false);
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
    const ok = `${'m'.repeat(30)}.${'a'.repeat(29)}`;
    await q('INSERT INTO permissions (code, description) VALUES (?, ?)', [ok, 'x']);
    expect(
      await errorOf(
        q('INSERT INTO permissions (code, description) VALUES (?, ?)', [
          `${'n'.repeat(30)}.${'a'.repeat(30)}`,
          'x',
        ]),
      ),
    ).toMatch(/chk_permissions_code_format|Data too long/);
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
    await seed.up(sequelize.getQueryInterface());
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
