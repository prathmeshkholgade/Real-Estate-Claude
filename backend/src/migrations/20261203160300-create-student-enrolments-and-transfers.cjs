'use strict';

// students module, 4 of 7: student_enrolments (placements, roll numbers, waiting class changes) and
// student_transfers (docs/modules/students/db.md, DEC-007).

const {
  buildSchema,
  changes,
  dropTables,
  filledIn,
  hasFormat,
  otherSchoolAccount,
} = require('./lib/schemaKit.cjs');

// Trigger condition: another placement of the student covers one of the same days.
const overlaps = (otherThan = '') => `EXISTS (
  SELECT 1 FROM student_enrolments o
  WHERE o.school_id = NEW.school_id AND o.student_id = NEW.student_id ${otherThan}
    AND (NEW.ends_before IS NULL OR o.starts_on < NEW.ends_before)
    AND (o.ends_before IS NULL OR o.ends_before > NEW.starts_on))`;

module.exports = {
  up: (queryInterface, Sequelize) =>
    buildSchema(queryInterface, Sequelize, async (kit) => {
      const { DataTypes } = kit;

      // ---------- student_enrolments ----------
      await kit.createTable('student_enrolments', {
        id: kit.id(),
        school_id: kit.ref(),
        student_id: kit.ref(),
        section_id: kit.ref(),
        roll_number: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
        starts_on: { type: DataTypes.DATEONLY, allowNull: false },
        // The first day this placement no longer counts; NULL = the last placement.
        ends_before: { type: DataTypes.DATEONLY, allowNull: true },
        // Only for the unique index: an index cannot know today's date. Never shown or counted.
        is_seat_held: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        placed_by_user_id: kit.ref(true),
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.generatedColumn(
        'student_enrolments',
        'held_roll_number TINYINT UNSIGNED GENERATED ALWAYS AS (IF(is_seat_held, roll_number, NULL)) VIRTUAL AFTER is_seat_held',
      );
      await kit.generatedColumn(
        'student_enrolments',
        'open_student_id INT UNSIGNED GENERATED ALWAYS AS (IF(ends_before IS NULL, student_id, NULL)) VIRTUAL AFTER held_roll_number',
      );
      // A seat is a roll number: held once per section, and never above the capacity (trigger).
      await kit.unique(
        'student_enrolments',
        ['school_id', 'section_id', 'held_roll_number'],
        'uq_student_enrolments_school_id_section_id_held_roll_number',
      );
      await kit.unique(
        'student_enrolments',
        ['school_id', 'student_id', 'starts_on'],
        'uq_student_enrolments_school_id_student_id_starts_on',
      );
      await kit.unique(
        'student_enrolments',
        ['open_student_id'],
        'uq_student_enrolments_open_student_id',
      );
      await kit.index(
        'student_enrolments',
        ['placed_by_user_id'],
        'idx_student_enrolments_placed_by_user_id',
      );
      await kit.schoolKey(
        'student_enrolments',
        'fk_student_enrolments_student',
        'student_id',
        'students',
      );
      await kit.schoolKey(
        'student_enrolments',
        'fk_student_enrolments_section',
        'section_id',
        'sections',
      );
      await kit.userKey(
        'student_enrolments',
        'fk_student_enrolments_placed_by',
        'placed_by_user_id',
      );
      await kit.check(
        'student_enrolments',
        'chk_student_enrolments_roll_number',
        ['roll_number'],
        'roll_number BETWEEN 1 AND 60',
      );
      await kit.check(
        'student_enrolments',
        'chk_student_enrolments_dates',
        ['starts_on', 'ends_before'],
        'ends_before > starts_on',
      );
      await kit.trigger(
        'trg_student_enrolments_capacity',
        'BEFORE INSERT',
        'student_enrolments',
        'NEW.roll_number > (SELECT s.capacity FROM sections s WHERE s.id = NEW.section_id)',
        'a roll number is never above the capacity of the section',
      );
      await kit.trigger(
        'trg_student_enrolments_placed_by_same_school',
        'BEFORE INSERT',
        'student_enrolments',
        otherSchoolAccount('placed_by_user_id'),
        'the account must belong to the same school',
      );
      // A student is in one class on each day. A trigger that reads its own table takes shared locks, so
      // it waits for another transaction that writes placements of the same student. It can still miss
      // one that starts in the same moment: every writer locks the student first.
      await kit.trigger(
        'trg_student_enrolments_no_overlap_insert',
        'BEFORE INSERT',
        'student_enrolments',
        overlaps(),
        'two placements of a student never overlap',
      );
      await kit.trigger(
        'trg_student_enrolments_no_overlap_update',
        'BEFORE UPDATE',
        'student_enrolments',
        `${changes('ends_before')} AND ${overlaps('AND o.id <> OLD.id')}`,
        'two placements of a student never overlap',
      );
      // Only the end date may change, and a held seat may be released. Never held again.
      await kit.trigger(
        'trg_student_enrolments_placement_immutable',
        'BEFORE UPDATE',
        'student_enrolments',
        `${changes('school_id', 'student_id', 'section_id', 'roll_number', 'starts_on', 'placed_by_user_id')}
           OR (OLD.is_seat_held = 0 AND NEW.is_seat_held <> 0)`,
        'a placement never changes, it only ends',
      );

      // ---------- student_transfers ----------
      await kit.createTable('student_transfers', {
        id: kit.id(),
        school_id: kit.ref(),
        student_id: kit.ref(),
        last_day: { type: DataTypes.DATEONLY, allowNull: false },
        reason: {
          type: DataTypes.ENUM('family_relocating', 'change_of_school', 'other'),
          allowNull: false,
        },
        new_school: { type: DataTypes.STRING(150), allowNull: true },
        tc_number: { type: DataTypes.STRING(12), allowNull: true },
        confirmed_by_user_id: kit.ref(true),
        cancelled_at: { type: DataTypes.DATE, allowNull: true },
        cancelled_by_user_id: kit.ref(true),
        created_at: kit.createdAt(),
        updated_at: kit.updatedAt(),
      });
      await kit.generatedColumn(
        'student_transfers',
        'open_student_id INT UNSIGNED GENERATED ALWAYS AS (IF(cancelled_at IS NULL, student_id, NULL)) VIRTUAL AFTER cancelled_by_user_id',
      );
      await kit.unique(
        'student_transfers',
        ['open_student_id'],
        'uq_student_transfers_open_student_id',
      );
      await kit.unique(
        'student_transfers',
        ['school_id', 'tc_number'],
        'uq_student_transfers_school_id_tc_number',
      );
      await kit.index(
        'student_transfers',
        ['school_id', 'student_id'],
        'idx_student_transfers_school_id_student_id',
      );
      for (const person of ['confirmed_by', 'cancelled_by']) {
        await kit.index(
          'student_transfers',
          [`${person}_user_id`],
          `idx_student_transfers_${person}_user_id`,
        );
        await kit.userKey(
          'student_transfers',
          `fk_student_transfers_${person}`,
          `${person}_user_id`,
        );
      }
      await kit.schoolKey(
        'student_transfers',
        'fk_student_transfers_student',
        'student_id',
        'students',
      );
      await kit.check(
        'student_transfers',
        'chk_student_transfers_tc_number',
        ['tc_number'],
        hasFormat('tc_number', 'TC-[0-9]{4}-[0-9]{4}'),
      );
      await kit.check(
        'student_transfers',
        'chk_student_transfers_tc_year',
        ['tc_number', 'last_day'],
        'CAST(SUBSTRING(tc_number, 4, 4) AS UNSIGNED) = YEAR(last_day)',
      );
      await kit.check(
        'student_transfers',
        'chk_student_transfers_new_school',
        ['new_school'],
        filledIn('new_school'),
      );
      // cancelled_by is ON DELETE SET NULL, so "only with cancelled_at" cannot be a CHECK.
      for (const [suffix, timing] of [
        ['insert', 'BEFORE INSERT'],
        ['update', 'BEFORE UPDATE'],
      ]) {
        await kit.trigger(
          `trg_student_transfers_people_${suffix}`,
          timing,
          'student_transfers',
          `${otherSchoolAccount('confirmed_by_user_id')}
             OR ${otherSchoolAccount('cancelled_by_user_id')}
             OR (NEW.cancelled_by_user_id IS NOT NULL AND NEW.cancelled_at IS NULL)`,
          'accounts of the same school, and cancelled by only when cancelled',
        );
      }
      await kit.trigger(
        'trg_student_transfers_only_cancel',
        'BEFORE UPDATE',
        'student_transfers',
        `${changes('school_id', 'student_id', 'last_day', 'reason', 'new_school', 'tc_number', 'confirmed_by_user_id')}
           OR (OLD.cancelled_at IS NOT NULL AND ${changes('cancelled_at', 'cancelled_by_user_id')})`,
        'a transfer can only be cancelled, once',
      );
    }),

  down: (queryInterface) => dropTables(queryInterface, ['student_transfers', 'student_enrolments']),
};
