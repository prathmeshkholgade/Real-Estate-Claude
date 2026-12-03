'use strict';

// E2E fixture (Playwright only, run by e2e/global-setup.js): active staff accounts in the Greenfield
// sample school with a known, test-only password (one of them, E2E_STAFF_INVITED, has no password:
// an invited account), plus one platform super admin without a school (E2E_SUPER_ADMIN, AUTH-009),
// for the sign-in journeys of AUTH-002..AUTH-010.
// Every account has one job, so no two journeys share an account:
//   E2E_STAFF           signs in with its email (success journey only)
//   E2E_STAFF_BY_ID     signs in with its staff ID (success journey only)
//   E2E_STAFF_FAILURES  wrong passwords, server validation and the Loading state only, so the
//                       failed attempts it collects never touch the accounts the success journeys
//                       sign in with (it stays below the lock threshold in a run).
//   E2E_STAFF_LOCKOUT   AUTH-003's lockout journey only: locked by wrong passwords in every run.
// AUTH-004 admin accounts (principal / school admin, so the password step answers
// two_step_required), each with its own made-up mobile for the SMS code, one per journey:
//   E2E_ADMIN_SIGN_IN    password, then the right code, then Home
//   E2E_ADMIN_WRONG_CODE a wrong code (tries left on screen), then the right code
//   E2E_ADMIN_RESEND     Resend code; the older code is refused, the new one works
//   E2E_ADMIN_PARITY     the code field's client and server validation messages
// AUTH-005 session accounts (teachers, signed in with "Keep me logged in"), one per journey:
//   E2E_STAFF_RELOAD     reload restores the session and rotates the refresh cookie
//   E2E_STAFF_TWO_TABS   two tabs reloaded at the same time both stay signed in
//   E2E_STAFF_LOGOUT     Log out on Home, then refresh and reload no longer sign in
//   E2E_STAFF_LOGOUT_RETRY  a logout that fails on the network is retried on the next start
// AUTH-006 route protection (teacher, "Keep me logged in"):
//   E2E_STAFF_PROTECTED  a kept session reloaded on the protected Home never passes /login
//   E2E_STAFF_RESTORE_RETRY    a failed startup refresh (503) is retried; Home, never /login
//   E2E_STAFF_RESTORE_GIVE_UP  every startup refresh fails: /login, then a reload recovers
// AUTH-010 cross-ticket journeys (e2e/tests/auth/journeys.spec.js, apiJourneys.spec.js,
// paritySweep.spec.js), one account per journey:
//   E2E_STAFF_JOURNEY    "Keep me logged in", reload, Log out, then signed out
//   E2E_ADMIN_JOURNEY    password, a wrong code, the right code, Home, reload, /me
//   E2E_STAFF_LOCK_RESET locked by wrong passwords, then a reset link unlocks it
//   E2E_STAFF_RESET      forgot -> reset through the API (old password and sessions end)
//   E2E_STAFF_INVITED    no password (an invited account); accepts an invitation through the API
//   E2E_ADMIN_INVITER    sends that invitation (never signs in)
//   E2E_STAFF_PLATFORM_PROBE  a school account whose right password is refused on admin.localhost
//   E2E_ADMIN_SWEEP      the two-step code field of the parity sweep
//   E2E_SUPER_ADMIN      a platform account (no school, super_admin) on admin.localhost
// Accounts whose password a journey changes (LOCK_RESET, RESET, INVITED) get it back through
// restoreAccount() (e2e/fixtures/accountLock.js) at the start of every attempt (CI retries).
// The e2e tests read the codes through the test-only hook GET /api/test/two-step/latest-code/:mobile
// (NODE_ENV=test only). A new login supersedes an older attempt, so a CI retry starts clean.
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
const E2E_ADMIN_SIGN_IN = Object.freeze({
  roleCode: 'principal',
  fullName: 'E2E Principal',
  email: 'e2e.principal@greenfield.example',
  staffId: 'GIS-E2E-0101',
  mobile: '+919000000111',
  password: 'E2ePrincipal2026',
});
const E2E_ADMIN_WRONG_CODE = Object.freeze({
  roleCode: 'school_admin',
  fullName: 'E2E Wrong Code Admin',
  email: 'e2e.admin.wrongcode@greenfield.example',
  staffId: 'GIS-E2E-0102',
  mobile: '+919000000112',
  password: 'E2eWrongCode2026',
});
const E2E_ADMIN_RESEND = Object.freeze({
  roleCode: 'principal',
  fullName: 'E2E Resend Principal',
  email: 'e2e.principal.resend@greenfield.example',
  staffId: 'GIS-E2E-0103',
  mobile: '+919000000113',
  password: 'E2eResend2026',
});
const E2E_ADMIN_PARITY = Object.freeze({
  roleCode: 'school_admin',
  fullName: 'E2E Parity Admin',
  email: 'e2e.admin.parity@greenfield.example',
  staffId: 'GIS-E2E-0104',
  mobile: '+919000000114',
  password: 'E2eParity2026',
});
const E2E_STAFF_RELOAD = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Reload Teacher',
  email: 'e2e.reload@greenfield.example',
  staffId: 'GIS-E2E-0005',
  password: 'E2eReload2026',
});
const E2E_STAFF_TWO_TABS = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Two Tabs Teacher',
  email: 'e2e.twotabs@greenfield.example',
  staffId: 'GIS-E2E-0006',
  password: 'E2eTwoTabs2026',
});
const E2E_STAFF_LOGOUT = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Logout Teacher',
  email: 'e2e.logout@greenfield.example',
  staffId: 'GIS-E2E-0007',
  password: 'E2eLogout2026',
});
const E2E_STAFF_LOGOUT_RETRY = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Logout Retry Teacher',
  email: 'e2e.logout.retry@greenfield.example',
  staffId: 'GIS-E2E-0008',
  password: 'E2eLogoutRetry2026',
});
const E2E_STAFF_PROTECTED = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Protected Teacher',
  email: 'e2e.protected@greenfield.example',
  staffId: 'GIS-E2E-0009',
  password: 'E2eProtected2026',
});
const E2E_STAFF_RESTORE_RETRY = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Restore Retry Teacher',
  email: 'e2e.restore.retry@greenfield.example',
  staffId: 'GIS-E2E-0010',
  password: 'E2eRestoreRetry2026',
});
const E2E_STAFF_RESTORE_GIVE_UP = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Restore Give Up Teacher',
  email: 'e2e.restore.giveup@greenfield.example',
  staffId: 'GIS-E2E-0011',
  password: 'E2eRestoreGiveUp2026',
});
const E2E_STAFF_JOURNEY = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Journey Teacher',
  email: 'e2e.journey@greenfield.example',
  staffId: 'GIS-E2E-0012',
  password: 'E2eJourney2026',
});
const E2E_ADMIN_JOURNEY = Object.freeze({
  roleCode: 'principal',
  fullName: 'E2E Journey Principal',
  email: 'e2e.principal.journey@greenfield.example',
  staffId: 'GIS-E2E-0105',
  mobile: '+919000000115',
  password: 'E2eAdminJourney2026',
});
const E2E_STAFF_LOCK_RESET = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Lock Reset Teacher',
  email: 'e2e.lock.reset@greenfield.example',
  staffId: 'GIS-E2E-0013',
  password: 'E2eLockReset2026',
});
const E2E_STAFF_RESET = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Reset Teacher',
  email: 'e2e.reset@greenfield.example',
  staffId: 'GIS-E2E-0014',
  password: 'E2eReset2026',
});
// No password: the state of an account created by staff management and invited (AUTH-BR-38).
const E2E_STAFF_INVITED = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Invited Teacher',
  email: 'e2e.invited@greenfield.example',
  staffId: 'GIS-E2E-0015',
  password: null,
});
const E2E_ADMIN_SWEEP = Object.freeze({
  roleCode: 'school_admin',
  fullName: 'E2E Sweep Admin',
  email: 'e2e.admin.sweep@greenfield.example',
  staffId: 'GIS-E2E-0106',
  mobile: '+919000000116',
  password: 'E2eSweep2026',
});
const E2E_ADMIN_INVITER = Object.freeze({
  roleCode: 'school_admin',
  fullName: 'E2E Inviter Admin',
  email: 'e2e.admin.inviter@greenfield.example',
  staffId: 'GIS-E2E-0107',
  mobile: '+919000000117',
  password: 'E2eInviter2026',
});
const E2E_STAFF_PLATFORM_PROBE = Object.freeze({
  roleCode: 'teacher',
  fullName: 'E2E Platform Probe Teacher',
  email: 'e2e.platform.probe@greenfield.example',
  staffId: 'GIS-E2E-0016',
  password: 'E2ePlatformProbe2026',
});
// A platform account (users.school_id NULL, AUTH-009): needs an email and a mobile
// (chk_users_platform_identity), never a staff ID (chk_users_staff_id_school).
const E2E_SUPER_ADMIN = Object.freeze({
  roleCode: 'super_admin',
  platform: true,
  fullName: 'E2E Super Admin',
  email: 'e2e.superadmin@platform.example',
  staffId: null,
  mobile: '+919000000121',
  password: 'E2eSuperAdmin2026',
});
const ACCOUNTS = [
  E2E_STAFF,
  E2E_STAFF_BY_ID,
  E2E_STAFF_FAILURES,
  E2E_STAFF_LOCKOUT,
  E2E_ADMIN_SIGN_IN,
  E2E_ADMIN_WRONG_CODE,
  E2E_ADMIN_RESEND,
  E2E_ADMIN_PARITY,
  E2E_STAFF_RELOAD,
  E2E_STAFF_TWO_TABS,
  E2E_STAFF_LOGOUT,
  E2E_STAFF_LOGOUT_RETRY,
  E2E_STAFF_PROTECTED,
  E2E_STAFF_RESTORE_RETRY,
  E2E_STAFF_RESTORE_GIVE_UP,
  E2E_STAFF_JOURNEY,
  E2E_ADMIN_JOURNEY,
  E2E_STAFF_LOCK_RESET,
  E2E_STAFF_RESET,
  E2E_STAFF_INVITED,
  E2E_ADMIN_SWEEP,
  E2E_ADMIN_INVITER,
  E2E_STAFF_PLATFORM_PROBE,
];
// Platform accounts: no school (deleted by their own statement in down()).
const PLATFORM_ACCOUNTS = [E2E_SUPER_ADMIN];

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
  E2E_ADMIN_SIGN_IN,
  E2E_ADMIN_WRONG_CODE,
  E2E_ADMIN_RESEND,
  E2E_ADMIN_PARITY,
  E2E_STAFF_RELOAD,
  E2E_STAFF_TWO_TABS,
  E2E_STAFF_LOGOUT,
  E2E_STAFF_LOGOUT_RETRY,
  E2E_STAFF_PROTECTED,
  E2E_STAFF_RESTORE_RETRY,
  E2E_STAFF_RESTORE_GIVE_UP,
  E2E_STAFF_JOURNEY,
  E2E_ADMIN_JOURNEY,
  E2E_STAFF_LOCK_RESET,
  E2E_STAFF_RESET,
  E2E_STAFF_INVITED,
  E2E_ADMIN_SWEEP,
  E2E_ADMIN_INVITER,
  E2E_STAFF_PLATFORM_PROBE,
  E2E_SUPER_ADMIN,
  PLATFORM_ACCOUNTS,

  async up(queryInterface) {
    assertTestDb(queryInterface);
    const q = queryInterface.sequelize;
    const all = [...ACCOUNTS, ...PLATFORM_ACCOUNTS];
    const hashes = await Promise.all(
      all.map((a) => (a.password == null ? null : bcrypt.hash(a.password, 10))),
    );
    await q.transaction(async (transaction) => {
      const [[school]] = await q.query('SELECT id FROM schools WHERE slug = ?', {
        replacements: [GREENFIELD.slug],
        transaction,
      });
      if (!school) throw new Error('e2e-greenfield-staff needs the Greenfield sample school.');
      for (const [i, account] of all.entries()) {
        const schoolId = account.platform ? null : school.id;
        await q.query(
          `INSERT INTO users (school_id, full_name, email, staff_id, mobile, password_hash,
             password_changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          {
            replacements: [
              schoolId,
              account.fullName,
              account.email,
              account.staffId,
              account.mobile ?? null,
              hashes[i],
              hashes[i] == null ? null : new Date(),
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
            replacements: [account.roleCode, schoolId ?? 0, account.email],
            transaction,
            type: q.QueryTypes.INSERT,
          },
        );
        if (roleRows !== 1) {
          throw new Error(
            `user_roles: expected 1 row for ${account.email} (${account.roleCode}), got ${roleRows}.`,
          );
        }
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
    await queryInterface.sequelize.query(
      'DELETE FROM users WHERE school_id IS NULL AND email IN (?)',
      { replacements: [PLATFORM_ACCOUNTS.map((a) => a.email)] },
    );
  },
};
