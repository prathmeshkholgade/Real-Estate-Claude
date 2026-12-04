'use strict';

// students module, 5 of 7: student_drafts and student_draft_guardians (docs/modules/students/db.md).

const {
  MOBILE,
  buildSchema,
  changes,
  cleanName,
  dropTables,
  filledIn,
  hasFormat,
  otherSchoolAccount,
} = require('./lib/schemaKit.cjs');

const MOTHER_TONGUES = [
  'assamese',
  'bengali',
  'bodo',
  'dogri',
  'gujarati',
  'hindi',
  'kannada',
  'kashmiri',
  'konkani',
  'maithili',
  'malayalam',
  'manipuri',
  'marathi',
  'nepali',
  'odia',
  'punjabi',
  'sanskrit',
  'santali',
  'sindhi',
  'tamil',
  'telugu',
  'urdu',
  'english',
  'other',
];

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      const { DataTypes } = kit;

      // ---------- student_drafts ----------
      await kit.createTable('student_drafts', {
        id: kit.id(),
        school_id: kit.ref(),
        academic_session_id: kit.ref(true),
        full_name: { type: DataTypes.STRING(100), allowNull: false },
        date_of_birth: { type: DataTypes.DATEONLY, allowNull: true },
        gender: { type: DataTypes.ENUM('male', 'female', 'other'), allowNull: true },
        blood_group: {
          type: DataTypes.ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'),
          allowNull: true,
        },
        nationality: { type: DataTypes.CHAR(2), allowNull: true },
        mother_tongue: { type: DataTypes.ENUM(...MOTHER_TONGUES), allowNull: true },
        previous_school: { type: DataTypes.STRING(150), allowNull: true },
        grade_id: kit.ref(true),
        section_id: kit.ref(true),
        originals_verified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
        last_changed_at: kit.createdAt(), // the 90 days count from here (STU-BR-21, 77)
        last_changed_by_user_id: kit.ref(true),
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique('student_drafts', ['school_id', 'id'], 'uq_student_drafts_school_id_id');
      await kit.index(
        'student_drafts',
        ['school_id', 'full_name'],
        'idx_student_drafts_school_id_full_name',
      );
      await kit.index(
        'student_drafts',
        ['school_id', 'date_of_birth', 'full_name'],
        'idx_student_drafts_school_id_date_of_birth_full_name',
      );
      await kit.index('student_drafts', ['last_changed_at'], 'idx_student_drafts_last_changed_at');
      await kit.index(
        'student_drafts',
        ['school_id', 'academic_session_id'],
        'idx_student_drafts_school_id_academic_session_id',
      );
      await kit.index(
        'student_drafts',
        ['school_id', 'grade_id', 'section_id'],
        'idx_student_drafts_school_id_grade_id_section_id',
      );
      await kit.index(
        'student_drafts',
        ['last_changed_by_user_id'],
        'idx_student_drafts_last_changed_by_user_id',
      );
      await kit.foreignKey(
        'student_drafts',
        'fk_student_drafts_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.schoolKey(
        'student_drafts',
        'fk_student_drafts_academic_session',
        'academic_session_id',
        'academic_sessions',
      );
      await kit.schoolKey('student_drafts', 'fk_student_drafts_grade', 'grade_id', 'grades');
      // The section belongs to the chosen grade. Not checked while section_id is NULL.
      await kit.foreignKey(
        'student_drafts',
        'fk_student_drafts_section',
        ['school_id', 'grade_id', 'section_id'],
        'sections',
        ['school_id', 'grade_id', 'id'],
        'RESTRICT',
      );
      await kit.userKey(
        'student_drafts',
        'fk_student_drafts_last_changed_by',
        'last_changed_by_user_id',
      );
      await kit.check(
        'student_drafts',
        'chk_student_drafts_full_name',
        ['full_name'],
        cleanName('full_name'),
      );
      await kit.check(
        'student_drafts',
        'chk_student_drafts_nationality',
        ['nationality'],
        hasFormat('nationality', '[A-Z]{2}'),
      );
      await kit.check(
        'student_drafts',
        'chk_student_drafts_previous_school',
        ['previous_school'],
        filledIn('previous_school'),
      );
      await kit.check(
        'student_drafts',
        'chk_student_drafts_section',
        ['section_id', 'grade_id'],
        'section_id IS NULL OR grade_id IS NOT NULL',
      );
      await kit.trigger(
        'trg_student_drafts_school_id_immutable',
        'BEFORE UPDATE',
        'student_drafts',
        changes('school_id'),
        'a draft cannot change school',
      );
      for (const [suffix, timing] of [
        ['insert', 'BEFORE INSERT'],
        ['update', 'BEFORE UPDATE'],
      ]) {
        await kit.trigger(
          `trg_student_drafts_changed_by_${suffix}`,
          timing,
          'student_drafts',
          otherSchoolAccount('last_changed_by_user_id'),
          'the account must belong to the same school',
        );
      }

      // ---------- student_draft_guardians ----------
      await kit.createTable('student_draft_guardians', {
        id: kit.id(),
        school_id: kit.ref(),
        draft_id: kit.ref(),
        position: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false }, // 1 = primary contact
        parent_id: kit.ref(true),
        relationship: {
          type: DataTypes.ENUM('mother', 'father', 'guardian', 'grandmother', 'grandfather'),
          allowNull: true,
        },
        full_name: { type: DataTypes.STRING(100), allowNull: true },
        mobile: { type: DataTypes.STRING(16), allowNull: true },
        email: { type: DataTypes.STRING(254), allowNull: true },
        occupation: { type: DataTypes.STRING(100), allowNull: true },
        address: { type: DataTypes.STRING(300), allowNull: true },
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique(
        'student_draft_guardians',
        ['school_id', 'draft_id', 'position'],
        'uq_student_draft_guardians_school_id_draft_id_position',
      );
      await kit.index(
        'student_draft_guardians',
        ['school_id', 'parent_id'],
        'idx_student_draft_guardians_school_id_parent_id',
      );
      await kit.schoolKey(
        'student_draft_guardians',
        'fk_student_draft_guardians_draft',
        'draft_id',
        'student_drafts',
        'CASCADE',
      );
      await kit.schoolKey(
        'student_draft_guardians',
        'fk_student_draft_guardians_parent',
        'parent_id',
        'parents',
      );
      await kit.check(
        'student_draft_guardians',
        'chk_student_draft_guardians_position',
        ['position'],
        'position >= 1',
      );
      await kit.check(
        'student_draft_guardians',
        'chk_student_draft_guardians_full_name',
        ['full_name'],
        cleanName('full_name'),
      );
      await kit.check(
        'student_draft_guardians',
        'chk_student_draft_guardians_mobile_format',
        ['mobile'],
        hasFormat('mobile', MOBILE),
      );
      await kit.check(
        'student_draft_guardians',
        'chk_student_draft_guardians_email_lower',
        ['email'],
        'email COLLATE utf8mb4_bin = LOWER(email) COLLATE utf8mb4_bin',
      );
      await kit.check(
        'student_draft_guardians',
        'chk_student_draft_guardians_email_ascii',
        ['email'],
        'CHAR_LENGTH(email) = LENGTH(email)',
      );
      for (const column of ['occupation', 'address']) {
        await kit.check(
          'student_draft_guardians',
          `chk_student_draft_guardians_${column}`,
          [column],
          filledIn(column),
        );
      }
      // A chosen parent is read from parents, never copied. Only an address may be added (STU-BR-84).
      await kit.check(
        'student_draft_guardians',
        'chk_student_draft_guardians_existing',
        ['parent_id', 'full_name', 'mobile', 'email', 'occupation'],
        `parent_id IS NULL
           OR (full_name IS NULL AND mobile IS NULL AND email IS NULL AND occupation IS NULL)`,
      );
    }),

  down: (queryInterface) =>
    dropTables(queryInterface, ['student_draft_guardians', 'student_drafts']),
};
