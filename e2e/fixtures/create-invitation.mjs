// Node script (the lint config gives .mjs files no Node globals).
/* global process, URL, console */
// TEST ONLY (AUTH-010): invites an e2e fixture account through the REAL createInvitation
// (backend/src/modules/auth/invitation.service.js), which has no public route (the later
// staff-management module calls it). Run by e2e/fixtures/invitation.js:
//   node ../e2e/fixtures/create-invitation.mjs <invitee email> <inviter email>
//   (cwd backend/, NODE_ENV=test, APP_BASE_DOMAIN=localhost)
// Prints one JSON line { token, link, expiresAt } on stdout. The invitation email goes to the
// log-only sender of THIS process (silent in tests), so the token is taken from createInvitation's
// own answer instead of the API's test outbox.
// Refuses: anything but NODE_ENV=test and the *_test database (backend/src/test/testDbGuard.cjs),
// and any account that is not a Greenfield e2e fixture (the invitee must be password-less).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { assertTestDb } = require('../../backend/src/test/testDbGuard.cjs');
const fixtures = require('./seeders/20261201130000-e2e-greenfield-staff.cjs');
const {
  SCHOOL: GREENFIELD,
} = require('../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');

const fixtureByEmail = (email) =>
  Object.values(fixtures).find(
    (account) => account && account.email === email && !account.platform,
  );

const main = async () => {
  const [inviteeEmail, inviterEmail] = process.argv.slice(2);
  const invitee = fixtureByEmail(inviteeEmail);
  const inviter = fixtureByEmail(inviterEmail);
  if (!invitee || invitee.password != null || !inviter) {
    throw new Error('Only a password-less e2e fixture can be invited, by an e2e fixture.');
  }
  const database = assertTestDb();
  const { sequelize } = await import('../../backend/src/models/index.js');
  const { createInvitation } = await import('../../backend/src/modules/auth/invitation.service.js');
  try {
    if (sequelize.config.database !== database) throw new Error('Test database mismatch.');
    const [rows] = await sequelize.query(
      `SELECT u.id, u.email FROM users u JOIN schools s ON s.id = u.school_id
       WHERE s.slug = ? AND u.email IN (?, ?)`,
      { replacements: [GREENFIELD.slug, invitee.email, inviter.email] },
    );
    const idOf = (email) => rows.find((row) => row.email === email)?.id;
    const result = await createInvitation({
      userId: idOf(invitee.email),
      requestedByUserId: idOf(inviter.email),
      context: { ip: '127.0.0.1', userAgent: 'e2e fixture' },
    });
    const token = new URL(result.link).searchParams.get('token');
    process.stdout.write(
      `${JSON.stringify({ token, link: result.link, expiresAt: result.expiresAt })}\n`,
    );
  } finally {
    await sequelize.close();
  }
};

main().catch((error) => {
  // Never print the connection settings: a driver or database error shows only its code; only
  // this script's own errors (plain Error, no code) show their message.
  const own = !error.code && !error.original && error.name === 'Error';
  console.error(
    `create-invitation failed: ${own ? error.message : (error.code ?? error.original?.code ?? error.name)}`,
  );
  process.exit(1);
});
