'use strict';

// E2E fixture (Playwright only, run by e2e/global-setup.js): one active school WITHOUT a current
// academic session, for the "no session label" case of AUTH-001 (AUTH-BR-31). Synthetic data.
// Writes only to the *_test database (DB_NAME_TEST); SAMPLE_SEED_DATABASE is ignored here.
const {
  assertSampleTarget,
} = require('../../../backend/src/seeders/sample/20261130130002-auth-dev-sample.cjs');

const SCHOOL = {
  slug: 'e2e-no-session',
  code: 'EENOSESS',
  name: 'E2E Riverside School',
  short_name: 'Riverside',
  portal_description: 'School administration portal for the end-to-end tests.',
  access_note: 'Need access? Ask the test administrator.',
};

const assertTestDb = (queryInterface) =>
  assertSampleTarget(queryInterface.sequelize.config.database, {
    ...process.env,
    SAMPLE_SEED_DATABASE: '',
  });

module.exports = {
  SCHOOL,

  async up(queryInterface) {
    assertTestDb(queryInterface);
    await queryInterface.sequelize.query(
      `INSERT INTO schools (slug, code, name, short_name, portal_description, access_note)
       VALUES (:slug, :code, :name, :short_name, :portal_description, :access_note)`,
      { replacements: SCHOOL },
    );
  },

  async down(queryInterface) {
    assertTestDb(queryInterface);
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      await q.query(
        'DELETE a FROM academic_sessions a JOIN schools s ON s.id = a.school_id WHERE s.slug = ?',
        { replacements: [SCHOOL.slug], transaction },
      );
      await q.query('DELETE FROM schools WHERE slug = ?', {
        replacements: [SCHOOL.slug],
        transaction,
      });
    });
  },
};
