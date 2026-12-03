'use strict';

// Clears the lockout state (failed_login_count = 0, locked_until = NULL) of e2e fixture accounts,
// so a test that counts wrong passwords starts from zero on every attempt, retries included
// (CI runs with retries: 2). Called by e2e/fixtures/accountLock.js:
//   node ../e2e/fixtures/reset-account-lock.cjs [--password] <email> [<email> ...]
//   (cwd backend/, NODE_ENV=test)
// With --password (restoreAccount(), AUTH-010) the account also gets its seeded password back (the
// fixture's password hashed with bcrypt, or no password for a password-less fixture such as
// E2E_STAFF_INVITED), for the journeys that change a password (reset, invitation).
// Only the accounts of e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs in the
// Greenfield sample school are accepted; any other email is refused. Refuses anything but the
// *_test database (backend/src/test/testDbGuard.cjs), like reset-greenfield-activity.cjs.
const path = require('node:path');

const backendRoot = path.resolve(__dirname, '../../backend');
const { assertTestDb } = require(path.join(backendRoot, 'src/test/testDbGuard.cjs'));
const config = require(path.join(backendRoot, 'src/config/database.cjs')).test;
const { SCHOOL: GREENFIELD } = require(
  path.join(backendRoot, 'src/seeders/sample/20261130130002-auth-dev-sample.cjs'),
);
const fixtures = require('./seeders/20261201130000-e2e-greenfield-staff.cjs');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

// Greenfield fixture accounts only (the platform account has no school and is never reset here).
const FIXTURES_BY_EMAIL = new Map(
  Object.values(fixtures)
    .filter((account) => account && typeof account.email === 'string' && !account.platform)
    .map((account) => [account.email, account]),
);
const FIXTURE_EMAILS = new Set(FIXTURES_BY_EMAIL.keys());

const main = async () => {
  const args = process.argv.slice(2);
  const withPassword = args.includes('--password');
  const emails = args.filter((arg) => arg !== '--password');
  if (emails.length === 0) throw new Error('No account given.');
  const foreign = emails.filter((email) => !FIXTURE_EMAILS.has(email));
  if (foreign.length > 0) throw new Error('Only e2e fixture accounts can be reset.');
  const database = assertTestDb();
  if (config.database !== database) throw new Error('Test database mismatch.');
  const connection = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.username,
    password: config.password,
    database,
  });
  try {
    // Every given account must exist (a renamed fixture or a missing seed fails loudly instead of
    // resetting nothing).
    const [[{ found }]] = await connection.query(
      `SELECT COUNT(*) AS found FROM users u JOIN schools s ON s.id = u.school_id
       WHERE s.slug = ? AND u.email IN (?)`,
      [GREENFIELD.slug, emails],
    );
    if (Number(found) !== new Set(emails).size) {
      throw new Error(`Expected ${new Set(emails).size} fixture accounts, found ${found}.`);
    }
    await connection.query(
      `UPDATE users u JOIN schools s ON s.id = u.school_id
       SET u.failed_login_count = 0, u.locked_until = NULL
       WHERE s.slug = ? AND u.email IN (?)`,
      [GREENFIELD.slug, emails],
    );
    if (withPassword) {
      for (const email of emails) {
        const { password } = FIXTURES_BY_EMAIL.get(email);
        const hash = password == null ? null : await bcrypt.hash(password, 10);
        const [result] = await connection.query(
          `UPDATE users u JOIN schools s ON s.id = u.school_id
           SET u.password_hash = ?, u.password_changed_at = IF(? IS NULL, NULL, UTC_TIMESTAMP())
           WHERE s.slug = ? AND u.email = ?`,
          [hash, hash, GREENFIELD.slug, email],
        );
        // affectedRows counts matched rows here (mysql2 sets FOUND_ROWS).
        if (result.affectedRows !== 1) throw new Error('Fixture password not restored.');
      }
    }
  } finally {
    await connection.end();
  }
};

main().catch((error) => {
  // Never print the connection settings: a driver or database error shows only its code; only
  // this script's own errors (plain Error, no code) show their message.
  const own = !error.code && !error.original && error.name === 'Error';
  console.error(
    `reset-account-lock failed: ${own ? error.message : (error.code ?? error.original?.code ?? error.name)}`,
  );
  process.exit(1);
});
