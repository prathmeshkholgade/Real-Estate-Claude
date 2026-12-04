'use strict';

// students module, 3 of 7: parents, students, student_guardians and school_counters
// (docs/modules/students/db.md, DEC-006, DEC-007).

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
const RELIGIONS = ['hindu', 'muslim', 'christian', 'sikh', 'buddhist', 'jain', 'other'];
const INSERT_AND_UPDATE = [
  ['insert', 'BEFORE INSERT'],
  ['update', 'BEFORE UPDATE'],
];

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      const { DataTypes } = kit;

      // ---------- parents ----------
      await kit.createTable('parents', {
        id: kit.id(),
        school_id: kit.ref(),
        full_name: { type: DataTypes.STRING(100), allowNull: false },
        mobile: { type: DataTypes.STRING(16), allowNull: true },
        email: { type: DataTypes.STRING(254), allowNull: true },
        occupation: { type: DataTypes.STRING(100), allowNull: true },
        address: { type: DataTypes.STRING(300), allowNull: true },
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique('parents', ['school_id', 'mobile'], 'uq_parents_school_id_mobile');
      await kit.unique('parents', ['school_id', 'id'], 'uq_parents_school_id_id');
      await kit.index('parents', ['school_id', 'full_name'], 'idx_parents_school_id_full_name');
      await kit.foreignKey(
        'parents',
        'fk_parents_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.check('parents', 'chk_parents_full_name', ['full_name'], cleanName('full_name'));
      await kit.check(
        'parents',
        'chk_parents_mobile_format',
        ['mobile'],
        hasFormat('mobile', MOBILE),
      );
      await kit.check(
        'parents',
        'chk_parents_email_lower',
        ['email'],
        'email COLLATE utf8mb4_bin = LOWER(email) COLLATE utf8mb4_bin',
      );
      await kit.check(
        'parents',
        'chk_parents_email_ascii',
        ['email'],
        'CHAR_LENGTH(email) = LENGTH(email)',
      );
      for (const column of ['occupation', 'address']) {
        await kit.check('parents', `chk_parents_${column}`, [column], filledIn(column));
      }
      await kit.trigger(
        'trg_parents_school_id_immutable',
        'BEFORE UPDATE',
        'parents',
        changes('school_id'),
        'a parent cannot change school',
      );

      // ---------- students ----------
      await kit.createTable('students', {
        id: kit.id(),
        school_id: kit.ref(),
        admission_session_id: kit.ref(),
        admission_number: { type: DataTypes.STRING(20), allowNull: false },
        full_name: { type: DataTypes.STRING(100), allowNull: false },
        date_of_birth: { type: DataTypes.DATEONLY, allowNull: false },
        gender: { type: DataTypes.ENUM('male', 'female', 'other'), allowNull: false },
        blood_group: {
          type: DataTypes.ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'),
          allowNull: true,
        },
        nationality: { type: DataTypes.CHAR(2), allowNull: true },
        mother_tongue: { type: DataTypes.ENUM(...MOTHER_TONGUES), allowNull: true },
        religion: { type: DataTypes.ENUM(...RELIGIONS), allowNull: true },
        previous_school: { type: DataTypes.STRING(150), allowNull: true },
        medical_note: { type: DataTypes.STRING(1000), allowNull: true },
        admission_date: { type: DataTypes.DATEONLY, allowNull: false },
        // Optimistic locking (STU-BR-72 to 77): details and guardian links separately.
        version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
        guardians_version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
        last_changed_at: kit.createdAt(),
        last_changed_by_user_id: kit.ref(true),
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique(
        'students',
        ['school_id', 'admission_number'],
        'uq_students_school_id_admission_number',
      );
      await kit.unique('students', ['school_id', 'id'], 'uq_students_school_id_id');
      await kit.index('students', ['school_id', 'full_name'], 'idx_students_school_id_full_name');
      await kit.index(
        'students',
        ['school_id', 'date_of_birth', 'full_name'],
        'idx_students_school_id_date_of_birth_full_name',
      );
      await kit.index(
        'students',
        ['school_id', 'admission_session_id'],
        'idx_students_school_id_admission_session_id',
      );
      await kit.index(
        'students',
        ['last_changed_by_user_id'],
        'idx_students_last_changed_by_user_id',
      );
      await kit.foreignKey(
        'students',
        'fk_students_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.schoolKey(
        'students',
        'fk_students_admission_session',
        'admission_session_id',
        'academic_sessions',
      );
      await kit.userKey('students', 'fk_students_last_changed_by', 'last_changed_by_user_id');
      await kit.check('students', 'chk_students_full_name', ['full_name'], cleanName('full_name'));
      await kit.check(
        'students',
        'chk_students_admission_number',
        ['admission_number'],
        hasFormat('admission_number', '[A-Z]{2,10}-[0-9]{4}-[0-9]{4}'),
      );
      await kit.check(
        'students',
        'chk_students_nationality',
        ['nationality'],
        hasFormat('nationality', '[A-Z]{2}'),
      );
      await kit.check(
        'students',
        'chk_students_admission_date',
        ['admission_date', 'date_of_birth'],
        'admission_date > date_of_birth',
      );
      for (const column of ['previous_school', 'medical_note']) {
        await kit.check('students', `chk_students_${column}`, [column], filledIn(column));
      }
      await kit.trigger(
        'trg_students_identity_immutable',
        'BEFORE UPDATE',
        'students',
        changes('school_id', 'admission_number', 'admission_session_id'),
        'school, admission number and admission session never change',
      );
      for (const [suffix, timing] of INSERT_AND_UPDATE) {
        await kit.trigger(
          `trg_students_changed_by_${suffix}`,
          timing,
          'students',
          otherSchoolAccount('last_changed_by_user_id'),
          'the account must belong to the same school',
        );
      }

      // ---------- student_guardians ----------
      await kit.createTable('student_guardians', {
        id: kit.id(), // also the order of linking (STU-BR-26)
        school_id: kit.ref(),
        student_id: kit.ref(),
        parent_id: kit.ref(),
        relationship: {
          type: DataTypes.ENUM('mother', 'father', 'guardian', 'grandmother', 'grandfather'),
          allowNull: false,
        },
        // 1 = primary contact (always has app access), 2 = the other guardian with app access,
        // NULL = no app access. The unique index proves the limits (STU-BR-24, 25).
        app_access_slot: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
        last_changed_at: kit.createdAt(),
        last_changed_by_user_id: kit.ref(true),
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique(
        'student_guardians',
        ['school_id', 'student_id', 'parent_id'],
        'uq_student_guardians_school_id_student_id_parent_id',
      );
      await kit.unique(
        'student_guardians',
        ['student_id', 'app_access_slot'],
        'uq_student_guardians_student_id_app_access_slot',
      );
      await kit.index(
        'student_guardians',
        ['school_id', 'parent_id'],
        'idx_student_guardians_school_id_parent_id',
      );
      await kit.index(
        'student_guardians',
        ['last_changed_by_user_id'],
        'idx_student_guardians_last_changed_by_user_id',
      );
      await kit.schoolKey(
        'student_guardians',
        'fk_student_guardians_student',
        'student_id',
        'students',
      );
      await kit.schoolKey(
        'student_guardians',
        'fk_student_guardians_parent',
        'parent_id',
        'parents',
      );
      await kit.userKey(
        'student_guardians',
        'fk_student_guardians_last_changed_by',
        'last_changed_by_user_id',
      );
      await kit.check(
        'student_guardians',
        'chk_student_guardians_app_access_slot',
        ['app_access_slot'],
        'app_access_slot IN (1, 2)',
      );
      for (const [suffix, timing] of INSERT_AND_UPDATE) {
        await kit.trigger(
          `trg_student_guardians_mobile_${suffix}`,
          timing,
          'student_guardians',
          `NEW.app_access_slot IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM parents p WHERE p.id = NEW.parent_id AND p.mobile IS NOT NULL)`,
          'app access needs a mobile number',
        );
        await kit.trigger(
          `trg_student_guardians_changed_by_${suffix}`,
          timing,
          'student_guardians',
          otherSchoolAccount('last_changed_by_user_id'),
          'the account must belong to the same school',
        );
      }
      await kit.trigger(
        'trg_student_guardians_link_immutable',
        'BEFORE UPDATE',
        'student_guardians',
        changes('school_id', 'student_id', 'parent_id'),
        'a guardian link never changes student or parent',
      );
      // The other half of "app access needs a mobile" (reads student_guardians).
      await kit.trigger(
        'trg_parents_mobile_in_use',
        'BEFORE UPDATE',
        'parents',
        `NEW.mobile IS NULL AND OLD.mobile IS NOT NULL AND EXISTS (
           SELECT 1 FROM student_guardians g
           WHERE g.school_id = OLD.school_id AND g.parent_id = OLD.id
             AND g.app_access_slot IS NOT NULL)`,
        'a parent with app access needs a mobile number',
      );

      // ---------- school_counters ----------
      await kit.createTable('school_counters', {
        school_id: { ...kit.ref(), primaryKey: true },
        counter: {
          type: DataTypes.ENUM('admission', 'transfer_certificate'),
          allowNull: false,
          primaryKey: true,
        },
        year: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false, primaryKey: true },
        // 0 = the row is there, but no number was given yet. It is made before the transaction that
        // takes the first number, so that nobody waits for an insert that may be rolled back.
        last_number: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false },
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.foreignKey(
        'school_counters',
        'fk_school_counters_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.check(
        'school_counters',
        'chk_school_counters_last_number',
        ['last_number'],
        'last_number BETWEEN 0 AND 9999',
      );
      await kit.trigger(
        'trg_school_counters_never_back',
        'BEFORE UPDATE',
        'school_counters',
        `NEW.last_number < OLD.last_number OR ${changes('school_id', 'counter', 'year')}`,
        'a counter never goes back',
      );
    }),

  down: (queryInterface) =>
    dropTables(queryInterface, ['school_counters', 'student_guardians', 'students', 'parents']),
};
