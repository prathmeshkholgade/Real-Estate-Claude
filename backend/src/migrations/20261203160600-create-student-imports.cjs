'use strict';

// students module, 7 of 7: student_imports and student_import_errors (docs/modules/students/db.md).

const {
  UUID,
  asciiChar,
  buildSchema,
  changes,
  dropTables,
  hasFormat,
  otherSchoolAccount,
} = require('./lib/schemaKit.cjs');

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      const { DataTypes } = kit;

      // ---------- student_imports ----------
      await kit.createTable('student_imports', {
        id: kit.id(),
        school_id: kit.ref(),
        academic_session_id: kit.ref(),
        created_by_user_id: kit.ref(true),
        file_name: { type: DataTypes.STRING(255), allowNull: false },
        storage_key: { type: asciiChar(36), allowNull: true }, // NULL = the CSV was deleted
        status: {
          type: DataTypes.ENUM('checking', 'checked', 'importing', 'finished', 'failed'),
          allowNull: false,
          defaultValue: 'checking',
        },
        total_rows: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
        processed_rows: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false, defaultValue: 0 },
        imported_rows: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false, defaultValue: 0 },
        claimed_until: { type: DataTypes.DATE, allowNull: true },
        checked_at: { type: DataTypes.DATE, allowNull: true },
        finished_at: { type: DataTypes.DATE, allowNull: true },
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique('student_imports', ['storage_key'], 'uq_student_imports_storage_key');
      await kit.index(
        'student_imports',
        ['status', 'claimed_until'],
        'idx_student_imports_status_claimed_until',
      );
      await kit.index(
        'student_imports',
        ['school_id', 'academic_session_id'],
        'idx_student_imports_school_id_academic_session_id',
      );
      await kit.index(
        'student_imports',
        ['created_by_user_id'],
        'idx_student_imports_created_by_user_id',
      );
      await kit.foreignKey(
        'student_imports',
        'fk_student_imports_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.schoolKey(
        'student_imports',
        'fk_student_imports_academic_session',
        'academic_session_id',
        'academic_sessions',
      );
      await kit.userKey('student_imports', 'fk_student_imports_created_by', 'created_by_user_id');
      await kit.check(
        'student_imports',
        'chk_student_imports_finished',
        ['status', 'finished_at'],
        "(status IN ('finished', 'failed')) = (finished_at IS NOT NULL)",
      );
      // An import can fail before the check has ended.
      await kit.check(
        'student_imports',
        'chk_student_imports_checked',
        ['status', 'checked_at'],
        "status IN ('checking', 'failed') OR checked_at IS NOT NULL",
      );
      await kit.check(
        'student_imports',
        'chk_student_imports_storage_key',
        ['storage_key'],
        hasFormat('storage_key', UUID),
      );
      await kit.check(
        'student_imports',
        'chk_student_imports_file_deleted',
        ['status', 'storage_key'],
        "status NOT IN ('finished', 'failed') OR storage_key IS NULL",
      );
      await kit.check(
        'student_imports',
        'chk_student_imports_rows',
        ['total_rows', 'processed_rows', 'imported_rows'],
        'total_rows <= 2000 AND processed_rows <= total_rows AND imported_rows <= processed_rows',
      );
      await kit.trigger(
        'trg_student_imports_creator_same_school',
        'BEFORE INSERT',
        'student_imports',
        otherSchoolAccount('created_by_user_id'),
        'the account must belong to the same school',
      );
      await kit.trigger(
        'trg_student_imports_owner_immutable',
        'BEFORE UPDATE',
        'student_imports',
        changes('school_id', 'academic_session_id', 'created_by_user_id'),
        'an import never changes school, session or creator',
      );

      // ---------- student_import_errors ----------
      await kit.createTable('student_import_errors', {
        id: kit.id(),
        import_id: kit.ref(),
        row_in_file: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false },
        student_name: { type: DataTypes.STRING(210), allowNull: true },
        column_name: { type: DataTypes.STRING(30), allowNull: false },
        value_in_file: { type: DataTypes.STRING(255), allowNull: true },
        message: { type: DataTypes.STRING(500), allowNull: false },
        created_at: kit.createdAt(),
      });
      await kit.index(
        'student_import_errors',
        ['import_id', 'row_in_file'],
        'idx_student_import_errors_import_id_row_in_file',
      );
      await kit.foreignKey(
        'student_import_errors',
        'fk_student_import_errors_import',
        ['import_id'],
        'student_imports',
        ['id'],
        'CASCADE',
      );
    }),

  down: (queryInterface) =>
    dropTables(queryInterface, ['student_import_errors', 'student_imports']),
};
