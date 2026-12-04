'use strict';

// parents module: new columns on parents and student_guardians, and the table guardian_unlinkings
// (docs/modules/parents/db.md, DEC-008). The two tables belong to the students migration
// 20261203160200, which is never edited.

const { buildSchema, hasFormat, otherSchoolAccount } = require('./lib/schemaKit.cjs');

// A landline is allowed, so the first digit is 1 to 9. A mobile starts with 6 to 9.
const PHONE = '[+]91[1-9][0-9]{9}';

/**
 * Every step with what removes it again, in order. `kit` is only needed to build. The two tables stay,
 * so dropping them cannot undo a step as it does in the students migrations: up() runs the undo of the
 * finished steps when one fails, and down() runs all of them.
 */
function stepsOf(queryInterface, kit) {
  const qi = queryInterface;
  const run = (sql) => qi.sequelize.query(sql);

  const column = (table, name, definition) => ({
    what: `column ${table}.${name}`,
    add: () => qi.addColumn(table, name, definition()),
    remove: () => qi.removeColumn(table, name),
  });
  // DROP CHECK works in every version from 8.0.16, DROP CONSTRAINT only from 8.0.19.
  const check = (table, name, fields, condition) => ({
    what: `check ${name}`,
    add: () => kit.check(table, name, fields, condition),
    remove: () => run(`ALTER TABLE \`${table}\` DROP CHECK \`${name}\``),
  });
  const index = (table, fields, name) => ({
    what: `index ${name}`,
    add: () => kit.index(table, fields, name),
    remove: () => qi.removeIndex(table, name),
  });
  const userKey = (table, name, field) => ({
    what: `key ${name}`,
    add: () => kit.userKey(table, name, field),
    remove: () => run(`ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${name}\``),
  });
  const trigger = (name, timing, table, refusedWhen, message) => ({
    what: `trigger ${name}`,
    add: () => kit.trigger(name, timing, table, refusedWhen, message),
    remove: () => run(`DROP TRIGGER ${name}`),
  });
  // What belongs to the new table goes with it.
  const ofNewTable = (add) => ({ add, remove: async () => {} });

  return [
    // ---------- parents ----------
    column('parents', 'alternate_number', () => ({
      type: kit.DataTypes.STRING(16),
      allowNull: true,
    })),
    check(
      'parents',
      'chk_parents_alternate_number_format',
      ['alternate_number'],
      hasFormat('alternate_number', PHONE),
    ),
    // NULL on either side passes.
    check(
      'parents',
      'chk_parents_alternate_number_differs',
      ['alternate_number', 'mobile'],
      'alternate_number <> mobile',
    ),
    // Two people editing one parent (PAR-BR-20), and "Last updated by" (PAR-BR-21).
    column('parents', 'version', () => ({
      type: kit.DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
    })),
    column('parents', 'last_changed_at', () => kit.createdAt()),
    {
      what: 'last_changed_at of the existing parents',
      // Not the day of this migration. updated_at is named, so that it keeps its value.
      add: () => run('UPDATE parents SET last_changed_at = created_at, updated_at = updated_at'),
      remove: async () => {},
    },
    column('parents', 'last_changed_by_user_id', () => kit.ref(true)),
    index('parents', ['last_changed_by_user_id'], 'idx_parents_last_changed_by_user_id'),
    userKey('parents', 'fk_parents_last_changed_by', 'last_changed_by_user_id'),
    ...[
      ['insert', 'BEFORE INSERT'],
      ['update', 'BEFORE UPDATE'],
    ].map(([suffix, timing]) =>
      trigger(
        `trg_parents_changed_by_${suffix}`,
        timing,
        'parents',
        otherSchoolAccount('last_changed_by_user_id'),
        'the account must belong to the same school',
      ),
    ),

    // ---------- student_guardians ----------
    // The mark "No app access" (PAR-BR-33). A marked guardian is in no slot, so also not the primary
    // contact (PAR-BR-34).
    column('student_guardians', 'no_app_access', () => ({
      type: kit.DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    })),
    check(
      'student_guardians',
      'chk_student_guardians_no_app_access',
      ['no_app_access', 'app_access_slot'],
      'no_app_access = 0 OR app_access_slot IS NULL',
    ),
    column('student_guardians', 'may_pick_up', () => ({
      type: kit.DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    })),

    // ---------- guardian_unlinkings (PAR-BR-42) ----------
    {
      what: 'table guardian_unlinkings',
      add: () =>
        kit.createTable('guardian_unlinkings', {
          id: kit.id(),
          school_id: kit.ref(),
          student_id: kit.ref(),
          parent_id: kit.ref(),
          relationship: {
            type: kit.DataTypes.ENUM('mother', 'father', 'guardian', 'grandmother', 'grandfather'),
            allowNull: false,
          },
          had_no_app_access: { type: kit.DataTypes.BOOLEAN, allowNull: false },
          unlinked_at: kit.createdAt(),
          unlinked_by_user_id: kit.ref(true),
        }),
      remove: () => qi.dropTable('guardian_unlinkings'),
    },
    ofNewTable(() =>
      kit.index(
        'guardian_unlinkings',
        ['school_id', 'student_id'],
        'idx_guardian_unlinkings_school_id_student_id',
      ),
    ),
    ofNewTable(() =>
      kit.index(
        'guardian_unlinkings',
        ['school_id', 'parent_id'],
        'idx_guardian_unlinkings_school_id_parent_id',
      ),
    ),
    ofNewTable(() =>
      kit.index(
        'guardian_unlinkings',
        ['unlinked_by_user_id'],
        'idx_guardian_unlinkings_unlinked_by_user_id',
      ),
    ),
    ofNewTable(() =>
      kit.schoolKey(
        'guardian_unlinkings',
        'fk_guardian_unlinkings_student',
        'student_id',
        'students',
      ),
    ),
    ofNewTable(() =>
      kit.schoolKey('guardian_unlinkings', 'fk_guardian_unlinkings_parent', 'parent_id', 'parents'),
    ),
    ofNewTable(() =>
      kit.userKey(
        'guardian_unlinkings',
        'fk_guardian_unlinkings_unlinked_by',
        'unlinked_by_user_id',
      ),
    ),
    ofNewTable(() =>
      kit.trigger(
        'trg_guardian_unlinkings_by_insert',
        'BEFORE INSERT',
        'guardian_unlinkings',
        otherSchoolAccount('unlinked_by_user_id'),
        'the account must belong to the same school',
      ),
    ),
    // A foreign key action (the account is deleted: SET NULL) fires no trigger.
    ofNewTable(() =>
      kit.trigger(
        'trg_guardian_unlinkings_append_only',
        'BEFORE UPDATE',
        'guardian_unlinkings',
        'TRUE',
        'a recorded unlinking never changes',
      ),
    ),
  ];
}

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      const done = [];
      try {
        for (const step of stepsOf(queryInterface, kit)) {
          await step.add();
          done.push(step);
        }
      } catch (error) {
        // A failed clean-up step is reported but never hides the original error.
        for (const { what, remove } of done.reverse()) {
          try {
            await remove();
          } catch (undoError) {
            console.error(
              `extend-parents clean-up: could not remove ${what}: ${undoError.message}`,
            );
          }
        }
        throw error;
      }
    }),

  // Loses the marks, pick-up permissions, alternate numbers and recorded unlinkings: development only.
  down: async (queryInterface) => {
    for (const { remove } of stepsOf(queryInterface).reverse()) await remove();
  },
};
