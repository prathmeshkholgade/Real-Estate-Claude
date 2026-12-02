'use strict';

// Clears the lockout state (failed_login_count = 0, locked_until = NULL) of e2e fixture accounts,
// so a test that counts wrong passwords starts from zero on every attempt, retries included
// (CI runs with retries: 2). Called by e2e/fixtures/accountLock.js:
//   node ../e2e/fixtures/reset-account-lock.cjs <email> [<email> ...]   (cwd backend/, NODE_ENV=test)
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
const mysql = require('mysql2/promise');

const FIXTURE_EMAILS = new Set(
  Object.values(fixtures)
    .filter((account) => account && typeof account.email === 'string')
    .map((account) => account.email),
);

const main = async () => {
  const emails = process.argv.slice(2);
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
    await connection.query(
      `UPDATE users u JOIN schools s ON s.id = u.school_id
       SET u.failed_login_count = 0, u.locked_until = NULL
       WHERE s.slug = ? AND u.email IN (?)`,
      [GREENFIELD.slug, emails],
    );
  } finally {
    await connection.end();
  }
};

main().catch((error) => {
  // Never print the connection settings: only the error code and message.
  console.error(`reset-account-lock failed: ${error.code ?? ''} ${error.message}`);
  process.exit(1);
});
