'use strict';

// E2E fixture (Playwright only, run by e2e/global-setup.js): active non-admin staff accounts in the
// Greenfield sample school with a known, test-only password, for the AUTH-002 sign-in journeys.
// Every account has one job, so no two journeys share an account:
//   E2E_STAFF           signs in with its email (success journey only)
//   E2E_STAFF_BY_ID     signs in with its staff ID (success journey only)
//   E2E_STAFF_FAILURES  wrong passwords, server validation and the Loading state only, so the
//                       failed attempts it collects never touch the accounts the success journeys
//                       sign in with (it stays below the lock threshold in a run).
//   E2E_STAFF_LOCKOUT   AUTH-003's lockout journey only: locked by wrong passwords in every run.
// Every run of e2e/global-setup.js deletes and re-inserts these rows, so each run starts with no
// failed attempts and no lock (failed_login_count 0, locked_until NULL, the column defaults).
// Within a run, the tests that send wrong passwords (FAILURES, LOCKOUT) also call
// resetLockState() from e2e/fixtures/accountLock.js (fixtures/reset-account-lock.cjs, *_test only)
// at the start of every attempt, so a retried attempt (CI retries: 2) never starts with the
// failed attempts or the lock of an earlier one.
// The sample seeder's own passwords come from SEED_DEV_PASSWORD in backend/.env, which the e2e
// tests do not read, so they use these accounts instead. Synthetic data; the passwords are fixture
// values, not secrets, and exist only in the *_test database.
// Writes only to the *_test database (DB_NAME_TEST); SAMPLE_SEED_DATABASE is ignored here.
const bcrypt = require('bcryptjs');
const {
  SCHOOL: GREENFIELD,
  assertSampleTarget,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');

const E2E_STAFF = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Teacher',
  email: 'e2e.teacher@greenfield.example',
  staffId: 'GIS-E2E-0001',
  password: 'E2eTeacher2026',
});
const E2E_STAFF_BY_ID = Object.freeze({
  roleCode: 'office_staff',
  fullName: 'E2E Office Staff',
  email: 'e2e.office@greenfield.example',
  staffId: 'GIS-E2E-0002',
  password: 'E2eOffice2026',
});
const E2E_STAFF_FAILURES = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Failures Teacher',
  email: 'e2e.failures@greenfield.example',
  staffId: 'GIS-E2E-0003',
  password: 'E2eFailures2026',
});
const E2E_STAFF_LOCKOUT = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Lockout Teacher',
  email: 'e2e.lockout@greenfield.example',
  staffId: 'GIS-E2E-0004',
  password: 'E2eLockout2026',
});
const ACCOUNTS = [E2E_STAFF, E2E_STAFF_BY_ID, E2E_STAFF_FAILURES, E2E_STAFF_LOCKOUT];

const assertTestDb = (queryInterface) =>
  assertSampleTarget(queryInterface.sequelize.config.database, {
    ...process.env,
    SAMPLE_SEED_DATABASE: '',
  });

module.exports = {
  E2E_STAFF,
  E2E_STAFF_BY_ID,
  E2E_STAFF_FAILURES,
  E2E_STAFF_LOCKOUT,

  async up(queryInterface) {
    assertTestDb(queryInterface);
    const q = queryInterface.sequelize;
    const hashes = await Promise.all(ACCOUNTS.map((a) => bcrypt.hash(a.password, 10)));
    await q.transaction(async (transaction) => {
      const [[school]] = await q.query('SELECT id FROM schools WHERE slug = ?', {
        replacements: [GREENFIELD.slug],
        transaction,
      });
      if (!school) throw new Error('e2e-greenfield-staff needs the Greenfield sample school.');
      for (const [i, account] of ACCOUNTS.entries()) {
        await q.query(
          `INSERT INTO users (school_id, full_name, email, staff_id, mobile, password_hash,
             password_changed_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?)`,
          {
            replacements: [
              school.id,
              account.fullName,
              account.email,
              account.staffId,
              hashes[i],
              new Date(),
            ],
            transaction,
          },
        );
        await q.query(
          `INSERT INTO user_roles (user_id, role_id, scope)
           SELECT u.id, r.id, r.scope FROM users u JOIN roles r ON r.code = ?
           WHERE u.school_key = ? AND u.email = ?`,
          { replacements: [account.roleCode, school.id, account.email], transaction },
        );
      }
    });
  },

  async down(queryInterface) {
    assertTestDb(queryInterface);
    // Sessions, refresh tokens, challenges and role links go with the accounts (ON DELETE CASCADE);
    // e2e/fixtures/reset-greenfield-activity.cjs removes them (and the events) first anyway.
    await queryInterface.sequelize.query(
      `DELETE u FROM users u JOIN schools s ON s.id = u.school_id
       WHERE s.slug = ? AND u.email IN (?)`,
      { replacements: [GREENFIELD.slug, ACCOUNTS.map((a) => a.email)] },
    );
  },
};
