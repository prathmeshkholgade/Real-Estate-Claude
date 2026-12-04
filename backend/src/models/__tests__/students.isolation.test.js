// School isolation of the students schema (STU-BR-02): with two complete schools, every link between
// two rows and every "who did it" column refuses a row or account of the other school, in both
// directions, on insert and on update. The list is compared with information_schema, so a new link
// without a test fails. Every test is rolled back. Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { sequelize } from '../index.js';
import { errorOf, makeFixtures, sequelizeRun } from '../../test/studentsFixtures.js';

const NOW = '2026-12-03 10:00:00';
let t;
let q;
let f;
let a;
let b;

const completeSchool = async () => {
  const school = await f.school();
  const gradeId = await f.grade(school);
  const sectionId = await f.section(school, gradeId);
  const studentId = await f.student(school);
  const parentId = await f.parent(school);
  const draftId = await f.draft(school);
  return {
    school,
    sessionId: school.sessionId,
    userId: school.userId,
    gradeId,
    sectionId,
    studentId,
    parentId,
    draftId,
  };
};

beforeEach(async () => {
  t = await sequelize.transaction();
  q = sequelizeRun(sequelize, t);
  f = makeFixtures(q);
  a = await completeSchool();
  b = await completeSchool();
});
afterEach(async () => {
  await t.rollback();
});
afterAll(async () => {
  await sequelize.close();
});

const attempt = async (action) => {
  await q('SAVEPOINT one_case');
  const error = await errorOf(action());
  await q('ROLLBACK TO SAVEPOINT one_case');
  return error;
};

// name: [table, column, the target's key in a complete school, insert(s, row), trigger that answers
// an update before the foreign key does]. insert() makes a valid row of school s with `row` on top.
const anyStudent = (s) => f.student(s.school);
const section = (s, row) =>
  f.insert('sections', {
    school_id: s.school.id,
    grade_id: s.gradeId,
    academic_session_id: s.school.nextSessionId,
    name: 'Z',
    class_teacher_user_id: s.userId,
    ...row,
  });
const student = (s, row) => f.student(s.school, row);
const guardian = async (s, row) =>
  f.guardian(s.school, row?.student_id ?? (await anyStudent(s)), row?.parent_id ?? s.parentId, row);
const enrolment = async (s, row) =>
  f.enrolment(s.school, row?.student_id ?? (await anyStudent(s)), s.sectionId, row);
const transfer = (s, row) => f.transfer(s.school, s.studentId, row);
const draft = (s, row) => f.draft(s.school, row);
const typed = (s, row) => f.draftGuardian(s.school, s.draftId, row);
const doc = (s, row) => f.document(s.school, row);
const job = (s, row) => f.import(s.school, row);

const LINKS = {
  fk_sections_grade: [
    'sections',
    'grade_id',
    'gradeId',
    section,
    'trg_sections_identity_immutable',
  ],
  fk_sections_academic_session: [
    'sections',
    'academic_session_id',
    'sessionId',
    section,
    'trg_sections_identity_immutable',
  ],
  fk_sections_class_teacher: ['sections', 'class_teacher_user_id', 'userId', section],
  fk_students_admission_session: [
    'students',
    'admission_session_id',
    'sessionId',
    student,
    'trg_students_identity_immutable',
  ],
  fk_student_guardians_student: [
    'student_guardians',
    'student_id',
    'studentId',
    guardian,
    'trg_student_guardians_link_immutable',
  ],
  fk_student_guardians_parent: [
    'student_guardians',
    'parent_id',
    'parentId',
    guardian,
    'trg_student_guardians_link_immutable',
  ],
  fk_student_enrolments_student: [
    'student_enrolments',
    'student_id',
    'studentId',
    enrolment,
    'trg_student_enrolments_placement_immutable',
  ],
  fk_student_enrolments_section: [
    'student_enrolments',
    'section_id',
    'sectionId',
    enrolment,
    'trg_student_enrolments_placement_immutable',
  ],
  fk_student_transfers_student: [
    'student_transfers',
    'student_id',
    'studentId',
    transfer,
    'trg_student_transfers_only_cancel',
  ],
  fk_student_drafts_academic_session: ['student_drafts', 'academic_session_id', 'sessionId', draft],
  fk_student_drafts_grade: ['student_drafts', 'grade_id', 'gradeId', draft],
  fk_student_drafts_section: [
    'student_drafts',
    'section_id',
    'sectionId',
    (s, row) => f.draft(s.school, { grade_id: s.gradeId, ...row }),
  ],
  fk_student_draft_guardians_draft: ['student_draft_guardians', 'draft_id', 'draftId', typed],
  fk_student_draft_guardians_parent: ['student_draft_guardians', 'parent_id', 'parentId', typed],
  fk_student_documents_student: ['student_documents', 'student_id', 'studentId', doc],
  fk_student_documents_draft: ['student_documents', 'draft_id', 'draftId', doc],
  fk_student_imports_academic_session: [
    'student_imports',
    'academic_session_id',
    'sessionId',
    job,
    'trg_student_imports_owner_immutable',
  ],
};

// name: [table, column, insert(s, row), trigger on insert, trigger on update, columns it needs]
const WHO = {
  fk_parents_last_changed_by: [
    'parents',
    'last_changed_by_user_id',
    (s, row) => f.parent(s.school, row),
    'trg_parents_changed_by_insert',
    'trg_parents_changed_by_update',
  ],
  fk_students_last_changed_by: [
    'students',
    'last_changed_by_user_id',
    student,
    'trg_students_changed_by_insert',
    'trg_students_changed_by_update',
  ],
  fk_student_guardians_last_changed_by: [
    'student_guardians',
    'last_changed_by_user_id',
    guardian,
    'trg_student_guardians_changed_by_insert',
    'trg_student_guardians_changed_by_update',
  ],
  fk_student_enrolments_placed_by: [
    'student_enrolments',
    'placed_by_user_id',
    enrolment,
    'trg_student_enrolments_placed_by_same_school',
    'trg_student_enrolments_placement_immutable',
  ],
  fk_student_transfers_confirmed_by: [
    'student_transfers',
    'confirmed_by_user_id',
    transfer,
    'trg_student_transfers_people_insert',
    'trg_student_transfers_people_update',
  ],
  fk_student_transfers_cancelled_by: [
    'student_transfers',
    'cancelled_by_user_id',
    transfer,
    'trg_student_transfers_people_insert',
    'trg_student_transfers_people_update',
    { cancelled_at: NOW },
  ],
  fk_student_drafts_last_changed_by: [
    'student_drafts',
    'last_changed_by_user_id',
    draft,
    'trg_student_drafts_changed_by_insert',
    'trg_student_drafts_changed_by_update',
  ],
  fk_student_documents_uploaded_by: [
    'student_documents',
    'uploaded_by_user_id',
    doc,
    'trg_student_documents_people_insert',
    'trg_student_documents_people_update',
  ],
  fk_student_documents_verified_by: [
    'student_documents',
    'verified_by_user_id',
    (s, row) => f.document(s.school, { student_id: s.studentId, ...row }),
    'trg_student_documents_people_insert',
    'trg_student_documents_people_update',
    { verified_at: NOW },
  ],
  fk_student_imports_created_by: [
    'student_imports',
    'created_by_user_id',
    job,
    'trg_student_imports_creator_same_school',
    'trg_student_imports_owner_immutable',
  ],
};

const update = (table, id, row) =>
  q(
    `UPDATE ${table} SET ${Object.keys(row)
      .map((c) => `${c} = ?`)
      .join(', ')} WHERE id = ?`,
    [...Object.values(row), id],
  );
const directions = () => [
  ['A links to B', a, b],
  ['B links to A', b, a],
];

describe('students schema: two schools never mix', () => {
  it('STU-TC-053 every link between two rows refuses a row of the other school, both ways, on insert and update', async () => {
    const wrong = [];
    for (const [name, [table, column, key, insert, trigger]] of Object.entries(LINKS)) {
      for (const [way, own, other] of directions()) {
        const where = `${name} (${way})`;
        // The same statement with the own school's row works, so only the school is refused.
        expect([where, await attempt(() => insert(own, { [column]: own[key] }))]).toEqual([
          where,
          'no error',
        ]);
        const onInsert = await attempt(() => insert(own, { [column]: other[key] }));
        if (!onInsert.includes(name)) wrong.push([where, 'insert', onInsert]);
        const onUpdate = await attempt(async () =>
          update(table, await insert(own), { [column]: other[key] }),
        );
        if (!onUpdate.includes(trigger ?? name)) wrong.push([where, 'update', onUpdate]);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('STU-TC-054 every "who did it" column refuses an account of the other school, both ways, on insert and update', async () => {
    const wrong = [];
    for (const [name, definition] of Object.entries(WHO)) {
      const [table, column, insert, onInsertBy, onUpdateBy, needs = {}] = definition;
      for (const [way, own, other] of directions()) {
        const where = `${name} (${way})`;
        expect([
          where,
          await attempt(() => insert(own, { ...needs, [column]: own.userId })),
        ]).toEqual([where, 'no error']);
        const onInsert = await attempt(() => insert(own, { ...needs, [column]: other.userId }));
        if (!onInsert.includes(onInsertBy)) wrong.push([where, 'insert', onInsert]);
        const onUpdate = await attempt(async () =>
          update(table, await insert(own), { ...needs, [column]: other.userId }),
        );
        if (!onUpdate.includes(onUpdateBy)) wrong.push([where, 'update', onUpdate]);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('STU-TC-055 a platform account (super admin, no school) is never "who did it" in a school', async () => {
    const platform = await f.user(null, { mobile: '+919800009999' });
    for (const [table, column, insert, onInsertBy, , needs = {}] of Object.values(WHO)) {
      const error = await attempt(() => insert(a, { ...needs, [column]: platform }));
      expect([`${table}.${column}`, error]).toEqual([
        `${table}.${column}`,
        expect.stringContaining(onInsertBy),
      ]);
    }
  });

  it('STU-TC-056 the two lists above hold every foreign key of the module except the keys to schools', async () => {
    const [rows] = await q(
      `SELECT CONSTRAINT_NAME AS name, REFERENCED_TABLE_NAME AS target,
              GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION) AS cols
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL
         AND CONSTRAINT_NAME REGEXP
           '^fk_(grades|sections|parents|students|student_[a-z_]+|school_counters)_'
       GROUP BY CONSTRAINT_NAME, REFERENCED_TABLE_NAME`,
    );
    const links = rows.filter((r) => r.target !== 'schools');
    // An import error has no school of its own: it is only read through its import.
    expect(links.map((r) => r.name).sort()).toEqual(
      [...Object.keys(LINKS), ...Object.keys(WHO), 'fk_student_import_errors_import'].sort(),
    );
    // Every link between two rows starts with the school.
    for (const { name, cols } of links.filter((r) => r.name in LINKS)) {
      expect([name, cols.startsWith('school_id,')]).toEqual([name, true]);
    }
  });
});
