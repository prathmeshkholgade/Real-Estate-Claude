'use strict';

/**
 * students module, 1 of 7: one unique index each on two auth tables, so that students tables can
 * point to an account or an academic session of their own school with a composite foreign key
 * (docs/modules/students/db.md, STU-DB-Q-01, DEC-007). No column, row or rule of auth changes.
 */

const { buildSchema } = require('./lib/schemaKit.cjs');

const KEYS = [
  ['users', 'uq_users_school_id_id'],
  ['academic_sessions', 'uq_academic_sessions_school_id_id'],
];

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      for (const [table, name] of KEYS) {
        await kit.uniqueOnExistingTable(table, ['school_id', 'id'], name);
      }
    }),

  async down(queryInterface) {
    for (const [table, name] of [...KEYS].reverse()) await queryInterface.removeIndex(table, name);
  },
};
