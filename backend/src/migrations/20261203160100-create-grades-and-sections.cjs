'use strict';

// students module, 2 of 7: grades and sections (docs/modules/students/db.md, DEC-006). The Classes &
// sections module owns them later and changes them only through its own migrations.

const { buildSchema, changes, dropTables, hasFormat } = require('./lib/schemaKit.cjs');

// In school order: MySQL sorts an ENUM by position.
const GRADE_LEVELS = [
  'nursery',
  'kg1',
  'kg2',
  'grade_1',
  'grade_2',
  'grade_3',
  'grade_4',
  'grade_5',
  'grade_6',
  'grade_7',
  'grade_8',
  'grade_9',
  'grade_10',
  'grade_11',
  'grade_12',
];

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      const { DataTypes } = kit;

      // ---------- grades ----------
      await kit.createTable('grades', {
        id: kit.id(),
        school_id: kit.ref(),
        level: { type: DataTypes.ENUM(...GRADE_LEVELS), allowNull: false },
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique('grades', ['school_id', 'level'], 'uq_grades_school_id_level');
      await kit.unique('grades', ['school_id', 'id'], 'uq_grades_school_id_id');
      await kit.foreignKey(
        'grades',
        'fk_grades_school',
        ['school_id'],
        'schools',
        ['id'],
        'RESTRICT',
      );
      await kit.trigger(
        'trg_grades_identity_immutable',
        'BEFORE UPDATE',
        'grades',
        changes('school_id', 'level'),
        'a grade never changes school or level',
      );

      // ---------- sections ----------
      await kit.createTable('sections', {
        id: kit.id(),
        school_id: kit.ref(),
        grade_id: kit.ref(),
        academic_session_id: kit.ref(),
        name: { type: DataTypes.CHAR(1), allowNull: false },
        capacity: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 40 },
        class_teacher_user_id: kit.ref(),
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.unique(
        'sections',
        ['school_id', 'grade_id', 'academic_session_id', 'name'],
        'uq_sections_school_id_grade_id_session_id_name',
      );
      // A teacher is class teacher of at most one section per session (STU-BR-08).
      await kit.unique(
        'sections',
        ['school_id', 'academic_session_id', 'class_teacher_user_id'],
        'uq_sections_school_id_session_id_teacher',
      );
      await kit.index(
        'sections',
        ['school_id', 'class_teacher_user_id'],
        'idx_sections_school_id_class_teacher_user_id',
      );
      await kit.unique('sections', ['school_id', 'id'], 'uq_sections_school_id_id');
      // Target of the draft's key: proves that the section belongs to the grade.
      await kit.unique(
        'sections',
        ['school_id', 'grade_id', 'id'],
        'uq_sections_school_id_grade_id_id',
      );
      await kit.schoolKey('sections', 'fk_sections_grade', 'grade_id', 'grades');
      await kit.schoolKey(
        'sections',
        'fk_sections_academic_session',
        'academic_session_id',
        'academic_sessions',
      );
      await kit.schoolKey(
        'sections',
        'fk_sections_class_teacher',
        'class_teacher_user_id',
        'users',
      );
      await kit.check('sections', 'chk_sections_name', ['name'], hasFormat('name', '[A-Z]'));
      await kit.check(
        'sections',
        'chk_sections_capacity',
        ['capacity'],
        'capacity BETWEEN 1 AND 60',
      );
      // Students, drafts and numbers hang on it: another grade or session is another section.
      await kit.trigger(
        'trg_sections_identity_immutable',
        'BEFORE UPDATE',
        'sections',
        changes('school_id', 'grade_id', 'academic_session_id'),
        'a section never changes school, grade or session',
      );
    }),

  down: (queryInterface) => dropTables(queryInterface, ['sections', 'grades']),
};
