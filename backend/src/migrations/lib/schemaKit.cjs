'use strict';

/**
 * Helpers for the migrations of the students module (docs/modules/students/db.md), in the style of
 * the auth baseline: standard QueryInterface calls, and one marked helper each for generated columns
 * and triggers, which have no QueryInterface method. sequelize-cli does not read sub-folders, so
 * this file is never run as a migration.
 *
 * Migrations are frozen history: never change what these helpers produce once a migration that uses
 * them has run on a shared database. Add a new helper instead.
 */

const TABLE_OPTIONS = { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' };

// Random UUIDs: ASCII, compared exactly.
const asciiChar = (length) => `CHAR(${length}) CHARACTER SET ascii COLLATE ascii_bin`;

// STU-BR-05: never empty, no space at the ends, no double space (NULL passes a CHECK).
const cleanName = (column) =>
  `CHAR_LENGTH(${column}) > 0 AND CHAR_LENGTH(${column}) = CHAR_LENGTH(TRIM(${column})) ` +
  `AND ${column} COLLATE utf8mb4_bin NOT LIKE '%  %'`;

// Trigger condition: the account in `column` is not of the row's school. "Who did it" columns are
// ON DELETE SET NULL, so a composite key is impossible (it would clear school_id too).
const otherSchoolAccount = (column) =>
  `(NEW.${column} IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM users u WHERE u.id = NEW.${column} AND u.school_id = NEW.school_id))`;

// Trigger condition: one of the columns changes (NULL-safe).
const changes = (...columns) =>
  `(${columns.map((column) => `NOT (OLD.${column} <=> NEW.${column})`).join(' OR ')})`;

/**
 * Runs build(kit). MySQL cannot roll back DDL, so every table and index is recorded, and if a later
 * step fails exactly those are removed again, newest first. A failed run can simply be repeated.
 */
async function buildSchema(queryInterface, Sequelize, build) {
  const { DataTypes } = Sequelize;
  const qi = queryInterface;
  const undo = [];

  const foreignKey = (table, name, fields, refTable, refFields, onDelete) =>
    qi.addConstraint(table, {
      type: 'foreign key',
      name,
      fields,
      references: { table: refTable, fields: refFields },
      onDelete,
      onUpdate: 'RESTRICT',
    });

  const kit = {
    DataTypes,
    // qi.createTable is CREATE TABLE IF NOT EXISTS: refuse an existing table, so the clean-up never
    // drops a table that this run did not create.
    async createTable(table, attributes) {
      if (await qi.tableExists(table)) {
        throw new Error(
          `students schema: table ${table} already exists; nothing was changed in it`,
        );
      }
      await qi.createTable(table, attributes, TABLE_OPTIONS);
      undo.push([`table ${table}`, () => qi.dropTable(table)]);
    },
    id: () => ({
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      autoIncrement: true,
      primaryKey: true,
    }),
    // Foreign key column (the constraint itself is added with schoolKey, userKey or foreignKey).
    ref: (allowNull = false) => ({ type: DataTypes.INTEGER.UNSIGNED, allowNull }),
    createdAt: () => ({
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    }),
    updatedAt: () => ({
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
    }),
    unique: (table, fields, name) => qi.addIndex(table, fields, { unique: true, name }),
    index: (table, fields, name) => qi.addIndex(table, fields, { name }),
    // An index on a table of another module: undone by itself, because the table stays.
    async uniqueOnExistingTable(table, fields, name) {
      await qi.addIndex(table, fields, { unique: true, name });
      undo.push([`index ${name}`, () => qi.removeIndex(table, name)]);
    },
    foreignKey,
    // A link inside one school: (school_id, column) -> refTable (school_id, id).
    schoolKey: (table, name, column, refTable, onDelete = 'RESTRICT') =>
      foreignKey(table, name, ['school_id', column], refTable, ['school_id', 'id'], onDelete),
    // "Who did it": the account may be deleted later, the row stays without a name.
    userKey: (table, name, column) =>
      foreignKey(table, name, [column], 'users', ['id'], 'SET NULL'),
    // `fields` lists the columns the condition covers (Sequelize requires it).
    check: (table, name, fields, condition) =>
      qi.addConstraint(table, { type: 'check', name, fields, where: Sequelize.literal(condition) }),
    // No QueryInterface method exists for generated columns. VIRTUAL: a STORED one refuses CASCADE
    // and SET NULL keys on its base columns.
    generatedColumn: (table, definition) =>
      qi.sequelize.query(`ALTER TABLE \`${table}\` ADD COLUMN ${definition}`),
    // No QueryInterface method exists for triggers. The message starts with the trigger name, so
    // services and tests can recognise it (as in auth).
    trigger: (name, timing, table, refusedWhen, message) =>
      qi.sequelize.query(`
        CREATE TRIGGER ${name} ${timing} ON ${table}
        FOR EACH ROW
        BEGIN
          IF ${refusedWhen} THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${name}: ${message}';
          END IF;
        END
      `),
  };

  try {
    await build(kit);
  } catch (error) {
    // A failed clean-up step is reported but never hides the original error.
    for (const [what, remove] of undo.reverse()) {
      try {
        await remove();
      } catch (undoError) {
        console.error(`students schema clean-up: could not remove ${what}: ${undoError.message}`);
      }
    }
    throw error;
  }
}

// The caller gives the tables children first. A table's triggers go with it.
async function dropTables(queryInterface, tables) {
  for (const table of tables) await queryInterface.dropTable(table);
}

module.exports = { asciiChar, buildSchema, changes, cleanName, dropTables, otherSchoolAccount };
