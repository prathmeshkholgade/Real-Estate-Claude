'use strict';

// students module, 6 of 7: student_documents (docs/modules/students/db.md). A row belongs to a
// student, to a draft, or to nobody yet (temporary upload, STU-BR-71).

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

      await kit.createTable('student_documents', {
        id: kit.id(),
        school_id: kit.ref(),
        student_id: kit.ref(true),
        draft_id: kit.ref(true),
        document_type: {
          type: DataTypes.ENUM(
            'birth_certificate',
            'transfer_certificate',
            'photo',
            'report_card',
            'medical_fitness_certificate',
          ),
          allowNull: false,
        },
        report_card_year: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
        storage_key: { type: asciiChar(36), allowNull: false },
        file_name: { type: DataTypes.STRING(255), allowNull: false },
        file_type: { type: DataTypes.ENUM('pdf', 'jpg', 'png'), allowNull: false },
        size_bytes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
        uploaded_by_user_id: kit.ref(true),
        verified_at: { type: DataTypes.DATE, allowNull: true },
        verified_by_user_id: kit.ref(true),
        created_at: kit.createdAt(), // the upload time
        updated_at: kit.updatedAt(),
      });
      // A unique index treats every NULL as different, so types without a year need a 0.
      await kit.generatedColumn(
        'student_documents',
        'report_card_key SMALLINT UNSIGNED GENERATED ALWAYS AS (IFNULL(report_card_year, 0)) VIRTUAL AFTER report_card_year',
      );
      await kit.unique('student_documents', ['storage_key'], 'uq_student_documents_storage_key');
      // These two also serve the keys to the student and the draft.
      await kit.unique(
        'student_documents',
        ['school_id', 'student_id', 'document_type', 'report_card_key'],
        'uq_student_documents_school_id_student_id_type_report_card_key',
      );
      await kit.unique(
        'student_documents',
        ['school_id', 'draft_id', 'document_type', 'report_card_key'],
        'uq_student_documents_school_id_draft_id_type_report_card_key',
      );
      await kit.index(
        'student_documents',
        ['student_id', 'draft_id', 'created_at'],
        'idx_student_documents_student_id_draft_id_created_at',
      );
      for (const person of ['uploaded_by', 'verified_by']) {
        await kit.index(
          'student_documents',
          [`${person}_user_id`],
          `idx_student_documents_${person}_user_id`,
        );
        await kit.userKey(
          'student_documents',
          `fk_student_documents_${person}`,
          `${person}_user_id`,
        );
      }
      await kit.foreignKey(
        'student_documents',
        'fk_student_documents_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.schoolKey(
        'student_documents',
        'fk_student_documents_student',
        'student_id',
        'students',
      );
      // RESTRICT, not CASCADE: a cascade would remove the row and forget the file on disk.
      await kit.schoolKey(
        'student_documents',
        'fk_student_documents_draft',
        'draft_id',
        'student_drafts',
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_owner',
        ['student_id', 'draft_id'],
        'student_id IS NULL OR draft_id IS NULL',
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_report_card_year',
        ['document_type', 'report_card_year'],
        "(document_type = 'report_card') = (report_card_year IS NOT NULL)",
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_report_card_year_range',
        ['report_card_year'],
        'report_card_year BETWEEN 1990 AND 2100',
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_storage_key',
        ['storage_key'],
        hasFormat('storage_key', UUID),
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_photo_type',
        ['document_type', 'file_type'],
        "document_type <> 'photo' OR file_type <> 'pdf'",
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_size',
        ['size_bytes'],
        'size_bytes BETWEEN 1 AND 5242880',
      );
      await kit.check(
        'student_documents',
        'chk_student_documents_verified',
        ['verified_at', 'student_id'],
        'verified_at IS NULL OR student_id IS NOT NULL',
      );
      // verified_by is ON DELETE SET NULL, so "only with verified_at" cannot be a CHECK.
      for (const [suffix, timing] of [
        ['insert', 'BEFORE INSERT'],
        ['update', 'BEFORE UPDATE'],
      ]) {
        await kit.trigger(
          `trg_student_documents_people_${suffix}`,
          timing,
          'student_documents',
          `${otherSchoolAccount('uploaded_by_user_id')}
             OR ${otherSchoolAccount('verified_by_user_id')}
             OR (NEW.verified_by_user_id IS NOT NULL AND NEW.verified_at IS NULL)`,
          'accounts of the same school, and verified by only when verified',
        );
      }
      // A replaced file is a new row. A temporary upload may go to a draft or a student, a draft
      // document only to a student, and a student document stays. A verification is given once.
      await kit.trigger(
        'trg_student_documents_file_immutable',
        'BEFORE UPDATE',
        'student_documents',
        `${changes('school_id', 'document_type', 'report_card_year', 'storage_key', 'file_name', 'file_type', 'size_bytes', 'uploaded_by_user_id', 'created_at')}
           OR (OLD.student_id IS NOT NULL AND ${changes('student_id')})
           OR (OLD.draft_id IS NOT NULL AND ${changes('draft_id')} AND NEW.student_id IS NULL)
           OR (OLD.verified_at IS NOT NULL AND ${changes('verified_at', 'verified_by_user_id')})`,
        'a stored file never changes; it can only be attached and verified once',
      );
    }),

  down: (queryInterface) => dropTables(queryInterface, ['student_documents']),
};
