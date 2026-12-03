'use strict';

// Run by e2e/global-setup.js (node, cwd backend/, NODE_ENV=test) before the e2e fixtures and the
// sample seeder are undone: deletes what sign-ins left behind for EVERY fixture school (the
// Greenfield sample school and the e2e-no-session school), so the undo never fails on a foreign key
// and every run starts clean. Only those schools' rows:
//   auth_events of the school (FK RESTRICT on schools), refresh tokens, sign-in sessions,
//   login challenges and password links of its accounts.
// Refuses anything but the *_test database (backend/src/test/testDbGuard.cjs).
// (The file name is kept from AUTH-002's first version; it now covers every fixture school.)
// Since AUTH-010 also the platform fixture accounts (no school, PLATFORM_ACCOUNTS of the staff
// seeder): their events (school_id NULL) and sign-in rows, by account.
const path = require('node:path');

const backendRoot = path.resolve(__dirname, '../../backend');
const { assertTestDb } = require(path.join(backendRoot, 'src/test/testDbGuard.cjs'));
const config = require(path.join(backendRoot, 'src/config/database.cjs')).test;
const { SCHOOL: GREENFIELD } = require(
  path.join(backendRoot, 'src/seeders/sample/20261130130002-auth-dev-sample.cjs'),
);
const { SCHOOL: NO_SESSION_SCHOOL } = require('./seeders/20261201120000-e2e-no-session-school.cjs');

// Every school the e2e fixtures create or use. A school added by a later fixture goes here too.
const FIXTURE_SCHOOL_SLUGS = Object.freeze([GREENFIELD.slug, NO_SESSION_SCHOOL.slug]);
const { PLATFORM_ACCOUNTS } = require('./seeders/20261201130000-e2e-greenfield-staff.cjs');
const mysql = require('mysql2/promise');

// The User-Agent of the e2e API requests (E2E_USER_AGENT in fixtures/portal.js): their
// account-less events (an identifier of no account on the platform portal) have no school and no
// user, so they are found by it.
const E2E_USER_AGENT = 'real-estate-e2e';
const PLATFORM_EMAILS = Object.freeze(PLATFORM_ACCOUNTS.map((account) => account.email));
// The fixture accounts: every account of a fixture school, and the platform fixture accounts.
const USERS_OF_SCHOOL = `SELECT u.id FROM users u LEFT JOIN schools s ON s.id = u.school_id
  WHERE s.slug IN (?) OR (u.school_id IS NULL AND u.email IN (?))`;

const main = async () => {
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
    await connection.beginTransaction();
    // One `?` bound to the array: mysql2 expands it to the list ('greenfield', 'e2e-no-session').
    const fixtureUsers = [FIXTURE_SCHOOL_SLUGS, PLATFORM_EMAILS];
    await connection.query(
      'DELETE e FROM auth_events e JOIN schools s ON s.id = e.school_id WHERE s.slug IN (?)',
      [FIXTURE_SCHOOL_SLUGS],
    );
    await connection.query(
      `DELETE e FROM auth_events e JOIN users u ON u.id = e.user_id
       WHERE e.school_id IS NULL AND u.school_id IS NULL AND u.email IN (?)`,
      [PLATFORM_EMAILS],
    );
    await connection.query(
      `DELETE FROM auth_events
       WHERE school_id IS NULL AND user_id IS NULL AND user_agent = ?`,
      [E2E_USER_AGENT],
    );
    // refresh_tokens.replaced_by_id points at other rows of the same table: cleared first, so the
    // delete never depends on the order MySQL visits the chain in.
    await connection.query(
      `UPDATE refresh_tokens rt JOIN sign_in_sessions ss ON ss.id = rt.sign_in_session_id
       SET rt.replaced_by_id = NULL
       WHERE ss.user_id IN (${USERS_OF_SCHOOL}) AND rt.replaced_by_id IS NOT NULL`,
      fixtureUsers,
    );
    await connection.query(
      `DELETE rt FROM refresh_tokens rt JOIN sign_in_sessions ss ON ss.id = rt.sign_in_session_id
       WHERE ss.user_id IN (${USERS_OF_SCHOOL})`,
      fixtureUsers,
    );
    await connection.query(
      `DELETE FROM sign_in_sessions WHERE user_id IN (${USERS_OF_SCHOOL})`,
      fixtureUsers,
    );
    await connection.query(
      `DELETE FROM login_challenges WHERE user_id IN (${USERS_OF_SCHOOL})`,
      fixtureUsers,
    );
    await connection.query(
      `DELETE FROM password_reset_tokens WHERE user_id IN (${USERS_OF_SCHOOL})`,
      fixtureUsers,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
};

main().catch((error) => {
  // Never print the connection settings: a driver or database error shows only its code; only
  // this script's own errors (plain Error, no code) show their message.
  const own = !error.code && !error.original && error.name === 'Error';
  console.error(
    `reset-greenfield-activity failed: ${own ? error.message : (error.code ?? error.original?.code ?? error.name)}`,
  );
  process.exit(1);
});
