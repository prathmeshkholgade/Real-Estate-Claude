'use strict';

// Synthetic sample data for development and tests only (never production): one school with a
// current academic session and one account per staff role, plus one super admin. All names,
// emails (reserved .example domain) and mobiles are made up.
//
// Passwords: set SEED_DEV_PASSWORD in backend/.env (8-72 chars, a letter and a digit) to give every
// sample account that password. Without it the accounts have no password and must use the
// invitation (set-password) flow, like real new staff accounts.
const bcrypt = require('bcryptjs');
const { deleteStudentFiles, deleteStudentsData } = require('../helpers/deleteStudentsData.cjs');

const SCHOOL = {
  slug: 'greenfield',
  code: 'GIS',
  name: 'Greenfield International School',
  short_name: 'Greenfield',
  primary_color: '#1F6FEB',
  portal_description:
    'School administration portal for students, staff, attendance, notices and transport.',
  access_note: 'Need access? Ask your school’s system administrator.',
  time_zone: 'Asia/Kolkata',
};

const SESSION = { name: '2026–2027', starts_on: '2026-04-01', ends_on: '2027-03-31' };

// [roleCode, fullName, email, staffId, mobile] ; staffId/school NULL for the super admin.
const ACCOUNTS = [
  ['super_admin', 'Platform Admin', 'platform.admin@platform.example', null, '+919000000100'],
  [
    'principal',
    'Sample Principal',
    'principal@greenfield.example',
    'GIS-STF-0001',
    '+919000000001',
  ],
  [
    'school_admin',
    'Sample School Admin',
    'school.admin@greenfield.example',
    'GIS-STF-0002',
    '+919000000002',
  ],
  ['office_staff', 'Sample Office Staff', 'office@greenfield.example', 'GIS-STF-0003', null],
  [
    'admissions_officer',
    'Sample Admissions Officer',
    'admissions@greenfield.example',
    'GIS-STF-0004',
    null,
  ],
  ['accountant', 'Sample Accountant', 'accounts@greenfield.example', 'GIS-STF-0005', null],
  ['teacher', 'Sample Teacher', 'teacher@greenfield.example', 'GIS-STF-0006', null],
];

// Kept out of src/seeders so `npm run db:seed` (all environments) never runs it; it runs through
// `npm run db:seed:sample -w backend`. The guard looks at the database it is about to write to, not
// only at the environment name (sequelize-cli's `--env` and an unset NODE_ENV both bypass a
// NODE_ENV check): it writes only to the *_test database (DB_NAME_TEST) or to the one database
// named in SAMPLE_SEED_DATABASE (a developer's own database, set in backend/.env), and never when
// NODE_ENV=production. `up` is not idempotent on purpose: sequelize-cli records it in
// sequelize_data, and a second run fails on uq_schools_slug instead of duplicating anything.
const assertSampleTarget = (database, env = process.env) => {
  if (env.NODE_ENV === 'production') {
    throw new Error('auth-dev-sample is synthetic data and must never run in production.');
  }
  const testDb = /_test$/.test(env.DB_NAME_TEST ?? '') ? env.DB_NAME_TEST : null;
  const allowed = [testDb, env.SAMPLE_SEED_DATABASE].filter(Boolean);
  if (!database || !allowed.includes(database)) {
    throw new Error(
      `auth-dev-sample refuses database "${database}": allowed only DB_NAME_TEST (*_test) or ` +
        'the database named in SAMPLE_SEED_DATABASE.',
    );
  }
};
const assertNotProduction = (queryInterface) =>
  assertSampleTarget(queryInterface.sequelize.config.database);

module.exports = {
  SCHOOL,
  ACCOUNTS,
  assertSampleTarget,

  async up(queryInterface) {
    assertNotProduction(queryInterface);
    const q = queryInterface.sequelize;
    const password = process.env.SEED_DEV_PASSWORD;
    // bcrypt reads at most 72 bytes, so the limit is checked in UTF-8 bytes, not characters.
    if (
      password &&
      (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password) || Buffer.byteLength(password) > 72)
    ) {
      throw new Error('SEED_DEV_PASSWORD must be 8-72 bytes with a letter and a digit.');
    }
    const passwordHash = password ? await bcrypt.hash(password, 12) : null;

    await q.transaction(async (transaction) => {
      const roleCodes = [...new Set(ACCOUNTS.map(([roleCode]) => roleCode))];
      const [[{ found }]] = await q.query('SELECT COUNT(*) AS found FROM roles WHERE code IN (?)', {
        replacements: [roleCodes],
        transaction,
      });
      if (Number(found) !== roleCodes.length) {
        throw new Error('auth-dev-sample needs the reference roles: run "npm run db:seed" first.');
      }
      await q.query(
        `INSERT INTO schools (slug, code, name, short_name, primary_color, portal_description,
           access_note, time_zone)
         VALUES (:slug, :code, :name, :short_name, :primary_color, :portal_description,
           :access_note, :time_zone)`,
        { replacements: SCHOOL, transaction },
      );
      const [[school]] = await q.query('SELECT id FROM schools WHERE slug = ?', {
        replacements: [SCHOOL.slug],
        transaction,
      });
      await q.query(
        `INSERT INTO academic_sessions (school_id, name, starts_on, ends_on, is_current)
         VALUES (?, ?, ?, ?, 1)`,
        {
          replacements: [school.id, SESSION.name, SESSION.starts_on, SESSION.ends_on],
          transaction,
        },
      );

      for (const [roleCode, fullName, email, staffId, mobile] of ACCOUNTS) {
        const schoolId = roleCode === 'super_admin' ? null : school.id;
        await q.query(
          `INSERT INTO users (school_id, full_name, email, staff_id, mobile, password_hash,
             password_changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          {
            replacements: [
              schoolId,
              fullName,
              email,
              staffId,
              mobile,
              passwordHash,
              passwordHash ? new Date() : null,
            ],
            transaction,
          },
        );
        // INSERT ... SELECT inserts nothing (no error) when the role or account is not found.
        const [, roleRows] = await q.query(
          `INSERT INTO user_roles (user_id, role_id, scope)
           SELECT u.id, r.id, r.scope FROM users u JOIN roles r ON r.code = ?
           WHERE u.school_key = ? AND u.email = ?`,
          {
            replacements: [roleCode, schoolId ?? 0, email],
            transaction,
            type: q.QueryTypes.INSERT,
          },
        );
        if (roleRows !== 1) {
          throw new Error(
            `user_roles: expected 1 row for ${email} (${roleCode}), got ${roleRows}.`,
          );
        }
      }
    });
  },

  async down(queryInterface) {
    assertNotProduction(queryInterface);
    const q = queryInterface.sequelize;
    // Students registered by hand in the sample school would block the deletes below (FK RESTRICT).
    // The students sample (20261203170000) is undone before this one, see db:seed:sample:undo.
    const hasStudents = await queryInterface.tableExists('students');
    let studentFiles = [];
    await q.transaction(async (transaction) => {
      if (hasStudents) {
        const run = (sql, replacements) => q.query(sql, { replacements, transaction });
        const [schools] = await run('SELECT id FROM schools WHERE slug = ?', [SCHOOL.slug]);
        studentFiles = await deleteStudentsData(
          run,
          schools.map((school) => school.id),
        );
      }
      const schoolEmails = ACCOUNTS.filter(([role]) => role !== 'super_admin').map((a) => a[2]);
      const platformEmails = ACCOUNTS.filter(([role]) => role === 'super_admin').map((a) => a[2]);
      // Only the sample school's rows and the sample super admin: never an account of another
      // school that happens to share an email. Sessions, tokens, challenges and role links go with
      // the accounts (ON DELETE CASCADE); the sample school's security events are removed so the
      // school row can be deleted (FK RESTRICT).
      await q.query(
        `DELETE e FROM auth_events e JOIN schools s ON s.id = e.school_id WHERE s.slug = ?`,
        { replacements: [SCHOOL.slug], transaction },
      );
      await q.query(
        `DELETE u FROM users u JOIN schools s ON s.id = u.school_id
         WHERE s.slug = ? AND u.email IN (?)`,
        { replacements: [SCHOOL.slug, schoolEmails], transaction },
      );
      await q.query('DELETE FROM users WHERE school_id IS NULL AND email IN (?)', {
        replacements: [platformEmails],
        transaction,
      });
      await q.query(
        `DELETE a FROM academic_sessions a JOIN schools s ON s.id = a.school_id WHERE s.slug = ?`,
        { replacements: [SCHOOL.slug], transaction },
      );
      await q.query('DELETE FROM schools WHERE slug = ?', {
        replacements: [SCHOOL.slug],
        transaction,
      });
    });
    await deleteStudentFiles(studentFiles);
  },
};
