// Integration tests of the students schema (migrations 20261203160000 to 20261203160600) against the
// *_test database: every CHECK, unique index, foreign key and trigger refuses a wrong value, by name,
// and accepts the right one. The last tests compare the lists below with information_schema, so a
// new constraint without a test fails. Every test runs in a transaction that is rolled back.
// Test cases: docs/execution/students/TEST-CASES.md.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { sequelize } from '../index.js';
import { errorOf, makeFixtures, nextMobile, sequelizeRun } from '../../test/studentsFixtures.js';

const TABLES = [
  'grades',
  'sections',
  'parents',
  'students',
  'student_guardians',
  'student_enrolments',
  'student_transfers',
  'student_drafts',
  'student_draft_guardians',
  'student_documents',
  'student_imports',
  'student_import_errors',
  'school_counters',
];

let t;
let q;
let f;
let x; // one school with one row of each kind
beforeEach(async () => {
  t = await sequelize.transaction();
  q = sequelizeRun(sequelize, t);
  f = makeFixtures(q);
  const school = await f.school();
  const gradeId = await f.grade(school);
  const sectionId = await f.section(school, gradeId, { capacity: 3 });
  const studentId = await f.student(school);
  const parentId = await f.parent(school);
  const draftId = await f.draft(school);
  x = {
    school,
    gradeId,
    sectionId,
    studentId,
    parentId,
    draftId,
    guardianId: await f.guardian(school, studentId, parentId, { app_access_slot: 1 }),
    enrolmentId: await f.enrolment(school, studentId, sectionId),
  };
});
afterEach(async () => {
  await t.rollback();
});
afterAll(async () => {
  await sequelize.close();
});

const set = (table, id, row) =>
  q(
    `UPDATE ${table} SET ${Object.keys(row)
      .map((c) => `${c} = ?`)
      .join(', ')} WHERE id = ?`,
    [...Object.values(row), id],
  );
const remove = (table, id) => q(`DELETE FROM ${table} WHERE id = ?`, [id]);
const MISSING = 4000000000;

// Runs one statement (or a few) and undoes it, so the cases of a test do not disturb each other.
const tryOut = async (action) => {
  await q('SAVEPOINT one_case');
  const error = await errorOf(action());
  await q('ROLLBACK TO SAVEPOINT one_case');
  return error;
};
const prove = async (cases) => {
  const found = [];
  const expected = [];
  for (const [name, { refuse, accept, refusedBy }] of Object.entries(cases)) {
    // A name without a wrong value proves nothing.
    expect([name, refuse.length > 0]).toEqual([name, true]);
    for (const [i, action] of refuse.entries()) {
      const error = await tryOut(action);
      const ok = (refusedBy ?? new RegExp(`\\b${name}\\b`)).test(error);
      found.push(`${name} refuse ${i}: ${ok ? 'refused by name' : error}`);
      expected.push(`${name} refuse ${i}: refused by name`);
    }
    for (const [i, action] of accept.entries()) {
      found.push(`${name} accept ${i}: ${await tryOut(action)}`);
      expected.push(`${name} accept ${i}: no error`);
    }
  }
  expect(found).toEqual(expected);
};
// [values it must refuse, values it must accept] for one column.
const values = (insert, column, bad, good) => ({
  refuse: bad.map((value) => () => insert({ [column]: value })),
  accept: good.map((value) => () => insert({ [column]: value })),
});

// Every character is compared with the shared functions in students.names.test.js.
const BAD_NAMES = ['', ' ', ' Asha Rao', 'Asha Rao ', 'Asha  Rao', 'Asha Rao\n', 'Asha\tRao'];
const GOOD_NAMES = ['A', 'Asha Rao', 'José D’Souza', 'आशा राव'];
const EMPTY_TEXTS = ['', '  ', '\n', ' \t\r\n', '\u00A0', '\u200B'];
const FILLED_TEXTS = ['A', 'Two\nlines', ' 12 Lake Road', null];
const BAD_KEYS = [
  '11111111-1111-4111-8111-11111111111A',
  '11111111-1111-4111-8111-11111111111\n',
  '11111111-1111-4111-8111-1111111111',
  '../../../../../../../../etc/passwdxx',
  '',
];
const BAD_MOBILES = [
  '9800000001',
  '+915800000001',
  '+9198000000011',
  '+91980000000',
  '+1980000001',
  '+919800000991\n',
];
const GOOD_MOBILES = ['+919800000991', '+916000000991', null];
const BAD_COUNTRIES = ['in', 'I1', 'I', 'I\n'];

const parent = (row) => f.parent(x.school, row);
const student = (row) => f.student(x.school, row);
const draft = (row) => f.draft(x.school, row);
const typed = (row) => f.draftGuardian(x.school, x.draftId, row);
const doc = (row) => f.document(x.school, row);
const job = (row) => f.import(x.school, row);
const transfer = (row) => f.transfer(x.school, x.studentId, row);
const section = (row) => f.section(x.school, x.gradeId, { name: 'Z', ...row });
const counter = (row) => f.counter(x.school, row);
const guardian = async (row) => f.guardian(x.school, x.studentId, await parent(), row);
const enrolment = async (row) => f.enrolment(x.school, await student(), x.sectionId, row);
const NOW = '2026-12-03 10:00:00';

// ---------- CHECK constraints ----------
const CHECKS = {
  sections: {
    chk_sections_name: values(section, 'name', ['b', '1', '', '\n'], ['B', 'Y']),
    chk_sections_capacity: values(section, 'capacity', [0, 61], [1, 60]),
  },
  parents: {
    chk_parents_full_name: values(parent, 'full_name', BAD_NAMES, GOOD_NAMES),
    chk_parents_mobile_format: values(parent, 'mobile', BAD_MOBILES, GOOD_MOBILES),
    chk_parents_email_lower: values(parent, 'email', ['Asha@x.example'], ['asha@x.example', null]),
    chk_parents_email_ascii: values(parent, 'email', ['josé@x.example'], ['jose@x.example']),
    chk_parents_occupation: values(parent, 'occupation', EMPTY_TEXTS, FILLED_TEXTS),
    chk_parents_address: values(parent, 'address', EMPTY_TEXTS, FILLED_TEXTS),
    // Parents module: more cases in parents.schema.test.js.
    chk_parents_alternate_number_format: values(
      parent,
      'alternate_number',
      ['+910226123456'],
      ['+912226123456', null],
    ),
    chk_parents_alternate_number_differs: values(
      (row) => parent({ mobile: '+919800000991', ...row }),
      'alternate_number',
      ['+919800000991'],
      ['+919800000992'],
    ),
  },
  students: {
    chk_students_full_name: values(student, 'full_name', BAD_NAMES, GOOD_NAMES),
    chk_students_admission_number: values(
      student,
      'admission_number',
      [
        'gis-2026-0001',
        'GIS-2026-001',
        'GIS-26-0001',
        'G-2026-0001',
        'GIS-2026-00011',
        'GIS-2026-0001\n',
        '',
      ],
      ['GI-2026-0001', 'ABCDEFGHIJ-2026-9999'],
    ),
    chk_students_nationality: values(student, 'nationality', BAD_COUNTRIES, ['IN', null]),
    chk_students_previous_school: values(student, 'previous_school', EMPTY_TEXTS, FILLED_TEXTS),
    chk_students_medical_note: values(student, 'medical_note', EMPTY_TEXTS, FILLED_TEXTS),
    chk_students_admission_date: values(
      student,
      'admission_date',
      ['2014-03-14', '2014-03-13'],
      ['2014-03-15'],
    ),
  },
  student_guardians: {
    chk_student_guardians_app_access_slot: values(guardian, 'app_access_slot', [0, 3], [2, null]),
    // Parents module: more cases in parents.schema.test.js.
    chk_student_guardians_no_app_access: values(
      (row) => guardian({ no_app_access: 1, ...row }),
      'app_access_slot',
      [2],
      [null],
    ),
  },
  student_enrolments: {
    chk_student_enrolments_roll_number: {
      // Above 60 the capacity trigger (at most 60) answers first, so only an update without a
      // section change could reach this CHECK, and the placement trigger refuses that.
      refuse: [() => enrolment({ roll_number: 0 })],
      accept: [() => enrolment({ roll_number: 2 }), () => enrolment({ roll_number: 3 })],
    },
    chk_student_enrolments_dates: {
      refuse: [
        () => set('student_enrolments', x.enrolmentId, { ends_before: '2026-04-01' }),
        () => set('student_enrolments', x.enrolmentId, { ends_before: '2026-03-31' }),
        () => enrolment({ roll_number: 2, ends_before: '2026-04-01' }),
      ],
      accept: [() => set('student_enrolments', x.enrolmentId, { ends_before: '2026-04-02' })],
    },
  },
  student_transfers: {
    chk_student_transfers_tc_number: values(
      transfer,
      'tc_number',
      // The column ends at 12 characters, so nothing fits behind a complete number.
      ['tc-2026-0001', 'TC-2026-001', 'TC20260001', 'TC-2026-001\n'],
      ['TC-2026-0001', null],
    ),
    chk_student_transfers_new_school: values(transfer, 'new_school', EMPTY_TEXTS, FILLED_TEXTS),
    chk_student_transfers_tc_year: values(
      transfer,
      'tc_number',
      ['TC-2027-0001'],
      ['TC-2026-0002'],
    ),
  },
  student_drafts: {
    chk_student_drafts_full_name: values(draft, 'full_name', BAD_NAMES, GOOD_NAMES),
    chk_student_drafts_nationality: values(draft, 'nationality', BAD_COUNTRIES, ['IN', null]),
    chk_student_drafts_previous_school: values(draft, 'previous_school', EMPTY_TEXTS, FILLED_TEXTS),
    chk_student_drafts_section: {
      refuse: [() => draft({ section_id: x.sectionId })],
      accept: [
        () => draft({ grade_id: x.gradeId }),
        () => draft({ grade_id: x.gradeId, section_id: x.sectionId }),
      ],
    },
  },
  student_draft_guardians: {
    chk_student_draft_guardians_position: values(typed, 'position', [0], [1, 2]),
    chk_student_draft_guardians_full_name: values(typed, 'full_name', BAD_NAMES, [
      ...GOOD_NAMES,
      null,
    ]),
    chk_student_draft_guardians_mobile_format: values(typed, 'mobile', BAD_MOBILES, GOOD_MOBILES),
    chk_student_draft_guardians_email_lower: values(
      typed,
      'email',
      ['Asha@x.example'],
      ['asha@x.example', null],
    ),
    chk_student_draft_guardians_email_ascii: values(typed, 'email', ['josé@x.example'], [null]),
    chk_student_draft_guardians_occupation: values(typed, 'occupation', EMPTY_TEXTS, FILLED_TEXTS),
    chk_student_draft_guardians_address: values(typed, 'address', EMPTY_TEXTS, FILLED_TEXTS),
    chk_student_draft_guardians_existing: {
      refuse: [
        { full_name: 'Asha Rao' },
        { mobile: '+919800000992' },
        { email: 'asha@x.example' },
        { occupation: 'Teacher' },
      ].map((row) => () => typed({ parent_id: x.parentId, ...row })),
      // Only the relationship and a missing address belong to the draft (STU-BR-84).
      accept: [
        () => typed({ parent_id: x.parentId, relationship: 'father', address: '12 Lake Road' }),
      ],
    },
  },
  student_documents: {
    chk_student_documents_owner: {
      refuse: [() => doc({ student_id: x.studentId, draft_id: x.draftId })],
      accept: [
        () => doc(),
        () => doc({ student_id: x.studentId }),
        () => doc({ draft_id: x.draftId }),
      ],
    },
    chk_student_documents_report_card_year: {
      refuse: [
        () => doc({ document_type: 'report_card' }),
        () => doc({ document_type: 'birth_certificate', report_card_year: 2025 }),
      ],
      accept: [() => doc({ document_type: 'report_card', report_card_year: 2025 })],
    },
    chk_student_documents_report_card_year_range: values(
      (row) => doc({ document_type: 'report_card', ...row }),
      'report_card_year',
      [1989, 2101, 0],
      [1990, 2100],
    ),
    chk_student_documents_storage_key: values(doc, 'storage_key', BAD_KEYS, [randomUUID()]),
    chk_student_documents_photo_type: {
      refuse: [() => doc({ document_type: 'photo', file_type: 'pdf' })],
      accept: [
        () => doc({ document_type: 'photo', file_type: 'jpg' }),
        () => doc({ document_type: 'photo', file_type: 'png' }),
      ],
    },
    chk_student_documents_size: values(doc, 'size_bytes', [0, 5242881], [1, 5242880]),
    chk_student_documents_verified: {
      refuse: [
        () => doc({ verified_at: NOW }),
        () => doc({ draft_id: x.draftId, verified_at: NOW }),
      ],
      accept: [() => doc({ student_id: x.studentId, verified_at: NOW })],
    },
  },
  student_imports: {
    chk_student_imports_checked: {
      refuse: [
        () => job({ status: 'checked', checked_at: null }),
        () => job({ status: 'importing', checked_at: null }),
        () => job({ status: 'finished', finished_at: NOW, checked_at: null }),
      ],
      accept: [
        () => job({ status: 'checking' }),
        () => job({ status: 'failed', finished_at: NOW }), // failed before the check had ended
        () => job({ status: 'failed', finished_at: NOW, checked_at: NOW }),
        () => job({ status: 'checked', checked_at: NOW }),
      ],
    },
    chk_student_imports_storage_key: values(job, 'storage_key', BAD_KEYS, [randomUUID(), null]),
    chk_student_imports_finished: {
      refuse: [
        () => job({ status: 'finished' }),
        () => job({ status: 'failed' }),
        () => job({ status: 'importing', finished_at: NOW }),
      ],
      accept: [
        () => job({ status: 'finished', finished_at: NOW }),
        () => job({ status: 'failed', finished_at: NOW }),
        () => job(),
      ],
    },
    chk_student_imports_file_deleted: {
      refuse: ['finished', 'failed'].map(
        (status) => () => job({ status, finished_at: NOW, storage_key: randomUUID() }),
      ),
      accept: [() => job({ status: 'checked', storage_key: randomUUID() })],
    },
    chk_student_imports_rows: {
      refuse: [
        () => job({ total_rows: 2001 }),
        () => job({ total_rows: 10, processed_rows: 11 }),
        () => job({ total_rows: 10, processed_rows: 5, imported_rows: 6 }),
      ],
      accept: [
        () => job({ total_rows: 2000, processed_rows: 2000, imported_rows: 2000 }),
        () => job({ total_rows: null }),
      ],
    },
  },
  school_counters: {
    chk_school_counters_last_number: values(counter, 'last_number', [10000], [0, 1, 9999]),
  },
};

// Runs work(place) with a copy of student_enrolments: same columns, CHECKs and indexes, no triggers.
// The copy is TEMPORARY, so it hides the table for this connection only, and only inside `work`.
const withoutTriggers = async (work) => {
  await q('CREATE TEMPORARY TABLE placements_copy LIKE student_enrolments');
  try {
    await work(async (...placements) => {
      for (const row of placements) {
        await f.insert('placements_copy', {
          school_id: x.school.id,
          student_id: x.studentId,
          section_id: x.sectionId,
          roll_number: 1,
          starts_on: '2026-04-01',
          ...row,
        });
      }
    });
  } finally {
    await q('DROP TEMPORARY TABLE placements_copy');
  }
};

// ---------- unique indexes ----------
const UNIQUES = {
  grades: {
    uq_grades_school_id_level: {
      refuse: [() => f.grade(x.school, 'grade_7')],
      accept: [
        () => f.grade(x.school, 'grade_8'),
        async () => f.grade(await f.school(), 'grade_7'),
      ],
    },
  },
  sections: {
    uq_sections_school_id_grade_id_session_id_name: {
      refuse: [() => section({ name: 'A' })],
      accept: [
        () => section({ name: 'B' }),
        () => section({ name: 'A', academic_session_id: x.school.nextSessionId }),
        async () => f.section(x.school, await f.grade(x.school, 'kg1'), { name: 'A' }),
      ],
    },
    uq_sections_school_id_session_id_teacher: {
      refuse: [
        async () => {
          const teacher = await f.user(x.school.id);
          await section({ name: 'B', class_teacher_user_id: teacher });
          await section({ name: 'C', class_teacher_user_id: teacher });
        },
      ],
      accept: [
        async () => {
          const teacher = await f.user(x.school.id);
          await section({ name: 'B', class_teacher_user_id: teacher });
          await section({
            name: 'B',
            class_teacher_user_id: teacher,
            academic_session_id: x.school.nextSessionId,
          });
        },
      ],
    },
  },
  parents: {
    uq_parents_school_id_mobile: {
      refuse: [
        async () => {
          const mobile = nextMobile();
          await parent({ mobile });
          await parent({ mobile });
        },
      ],
      accept: [
        async () => {
          await parent({ mobile: null });
          await parent({ mobile: null });
        },
        async () => {
          const mobile = nextMobile();
          await parent({ mobile });
          await f.parent(await f.school(), { mobile });
        },
      ],
    },
  },
  students: {
    uq_students_school_id_admission_number: {
      refuse: [
        async () => {
          await student({ admission_number: 'GIS-2026-0001' });
          await student({ admission_number: 'GIS-2026-0001' });
        },
      ],
      accept: [
        async () => {
          await student({ admission_number: 'GIS-2026-0001' });
          await student({ admission_number: 'GIS-2026-0002' });
          await f.student(await f.school(), { admission_number: 'GIS-2026-0001' });
        },
      ],
    },
  },
  student_guardians: {
    uq_student_guardians_school_id_student_id_parent_id: {
      refuse: [() => f.guardian(x.school, x.studentId, x.parentId, { relationship: 'father' })],
      accept: [async () => f.guardian(x.school, await student(), x.parentId)], // a sibling
    },
    uq_student_guardians_student_id_app_access_slot: {
      refuse: [
        () => guardian({ app_access_slot: 1 }), // a second primary contact
        async () => {
          await guardian({ app_access_slot: 2 });
          await guardian({ app_access_slot: 2 }); // a third guardian with app access
        },
      ],
      accept: [
        async () => {
          await guardian({ app_access_slot: 2 });
          await guardian();
          await guardian();
        },
      ],
    },
  },
  student_enrolments: {
    uq_student_enrolments_school_id_section_id_held_roll_number: {
      refuse: [() => enrolment({ roll_number: 1 })],
      accept: [
        () => enrolment({ roll_number: 2 }),
        async () => {
          await set('student_enrolments', x.enrolmentId, { is_seat_held: 0 });
          await enrolment({ roll_number: 1 }); // a released number can be given again
        },
      ],
    },
    // The overlap trigger answers before these two indexes. Here they are proved in a copy of the table,
    // which has its indexes but no triggers. They decide when two people write at the same moment.
    uq_student_enrolments_school_id_student_id_starts_on: {
      refuse: [
        () =>
          withoutTriggers((place) =>
            place({ ends_before: '2026-12-01' }, { roll_number: 2, ends_before: '2026-12-02' }),
          ),
      ],
      accept: [
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          await f.enrolment(x.school, x.studentId, x.sectionId, {
            roll_number: 2,
            starts_on: '2026-12-01',
          });
        },
      ],
    },
    uq_student_enrolments_open_student_id: {
      refuse: [
        () => withoutTriggers((place) => place({}, { roll_number: 2, starts_on: '2026-12-01' })),
      ],
      accept: [
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          await f.enrolment(x.school, x.studentId, x.sectionId, {
            roll_number: 2,
            starts_on: '2026-12-01',
          });
        },
      ],
    },
  },
  student_transfers: {
    uq_student_transfers_open_student_id: {
      refuse: [
        async () => {
          await transfer();
          await transfer({ last_day: '2027-01-31' });
        },
      ],
      accept: [
        async () => {
          await transfer({ cancelled_at: NOW });
          await transfer({ cancelled_at: NOW });
          await transfer();
        },
      ],
    },
    uq_student_transfers_school_id_tc_number: {
      refuse: [
        async () => {
          await transfer({ tc_number: 'TC-2026-0001', cancelled_at: NOW });
          await transfer({ tc_number: 'TC-2026-0001' }); // also not after a cancellation
        },
      ],
      accept: [
        async () => {
          await transfer({ tc_number: null, cancelled_at: NOW });
          await transfer({ tc_number: null });
        },
        async () => {
          await transfer({ tc_number: 'TC-2026-0001' });
          const other = await f.school();
          await f.transfer(other, await f.student(other), { tc_number: 'TC-2026-0001' });
        },
      ],
    },
  },
  student_draft_guardians: {
    uq_student_draft_guardians_school_id_draft_id_position: {
      refuse: [
        async () => {
          await typed({ position: 1 });
          await typed({ position: 1 });
        },
      ],
      accept: [
        async () => {
          const mobile = nextMobile();
          await typed({ position: 1, mobile });
          await typed({ position: 2, mobile }); // the same mobile twice is a Joi rule, not an index
          await f.draftGuardian(x.school, await draft(), { position: 1 });
        },
      ],
    },
  },
  student_documents: {
    uq_student_documents_storage_key: {
      refuse: [
        async () => {
          const key = randomUUID();
          await doc({ storage_key: key });
          await doc({ storage_key: key });
        },
      ],
      accept: [() => doc()],
    },
    uq_student_documents_school_id_student_id_type_report_card_key: {
      refuse: [
        async () => {
          await doc({ student_id: x.studentId });
          await doc({ student_id: x.studentId });
        },
        async () => {
          const card = { student_id: x.studentId, document_type: 'report_card' };
          await doc({ ...card, report_card_year: 2025 });
          await doc({ ...card, report_card_year: 2025 });
        },
      ],
      accept: [
        async () => {
          const card = { student_id: x.studentId, document_type: 'report_card' };
          await doc({ ...card, report_card_year: 2025 });
          await doc({ ...card, report_card_year: 2024 });
          await doc({ student_id: x.studentId });
        },
        async () => {
          await doc();
          await doc(); // temporary uploads are not limited
        },
      ],
    },
    uq_student_documents_school_id_draft_id_type_report_card_key: {
      refuse: [
        async () => {
          await doc({ draft_id: x.draftId });
          await doc({ draft_id: x.draftId });
        },
      ],
      accept: [
        async () => {
          await doc({ draft_id: x.draftId });
          await doc({ draft_id: x.draftId, document_type: 'photo', file_type: 'jpg' });
          await doc({ draft_id: await draft() });
        },
      ],
    },
  },
  student_imports: {
    uq_student_imports_storage_key: {
      refuse: [
        async () => {
          const key = randomUUID();
          await job({ storage_key: key });
          await job({ storage_key: key });
        },
      ],
      accept: [
        async () => {
          await job({ storage_key: null });
          await job({ storage_key: null });
        },
      ],
    },
  },
};
// These contain the primary key, so they can never refuse a row that PRIMARY accepts. They exist
// only as the target of the composite foreign keys, whose tests prove them.
const KEY_TARGETS = [
  'uq_grades_school_id_id',
  'uq_parents_school_id_id',
  'uq_sections_school_id_grade_id_id',
  'uq_sections_school_id_id',
  'uq_student_drafts_school_id_id',
  'uq_students_school_id_id',
];

// ---------- foreign keys: [columns, referenced table, ON DELETE] and a proof ----------
// refuse: a missing target, and deleting a target that is still used (RESTRICT).
const restrict = (missing, createAndDelete) => ({
  refuse: [missing, createAndDelete].filter(Boolean),
  accept: [],
});
// A school with nothing else in it, so that only the key under test can refuse its deletion.
const deleteSchoolWith = (insertChild) => async () => {
  const id = await f.insert('schools', {
    slug: 'stu-test-bare',
    code: 'STBARE',
    name: 'Bare',
    short_name: 'Bare',
  });
  await insertChild({ id, code: 'STBARE' });
  await remove('schools', id);
};
const newSession = () =>
  f.insert('academic_sessions', {
    school_id: x.school.id,
    name: '2030–2031',
    starts_on: '2030-04-01',
    ends_on: '2031-03-31',
  });

const FOREIGN_KEYS = {
  grades: {
    fk_grades_school: restrict(
      () => f.grade({ id: MISSING }),
      deleteSchoolWith((s) => f.grade(s)),
    ),
  },
  sections: {
    fk_sections_grade: restrict(
      () => f.section(x.school, MISSING),
      async () => {
        const id = await f.grade(x.school, 'kg1');
        await f.section(x.school, id);
        await remove('grades', id);
      },
    ),
    fk_sections_academic_session: restrict(
      () => section({ academic_session_id: MISSING }),
      async () => {
        const id = await newSession();
        await section({ academic_session_id: id });
        await remove('academic_sessions', id);
      },
    ),
    fk_sections_class_teacher: restrict(
      () => section({ class_teacher_user_id: MISSING }),
      async () => {
        const id = await f.user(x.school.id);
        await section({ class_teacher_user_id: id });
        await remove('users', id);
      },
    ),
  },
  parents: {
    fk_parents_school: restrict(
      () => f.parent({ id: MISSING }),
      deleteSchoolWith((s) => f.parent(s)),
    ),
  },
  students: {
    // A student also has a session of the same school, whose key answers first.
    fk_students_school: {
      ...restrict(() => f.student({ id: MISSING, code: 'GIS', sessionId: x.school.sessionId })),
      refusedBy: /\b(fk_students_school|fk_students_admission_session)\b/,
    },
    fk_students_admission_session: restrict(
      () => student({ admission_session_id: MISSING }),
      async () => {
        const id = await newSession();
        await student({ admission_session_id: id });
        await remove('academic_sessions', id);
      },
    ),
  },
  student_guardians: {
    fk_student_guardians_student: restrict(
      () => f.guardian(x.school, MISSING, x.parentId),
      async () => {
        const id = await student();
        await f.guardian(x.school, id, x.parentId);
        await remove('students', id);
      },
    ),
    fk_student_guardians_parent: restrict(
      () => f.guardian(x.school, x.studentId, MISSING),
      async () => {
        const id = await parent();
        await f.guardian(x.school, x.studentId, id);
        await remove('parents', id);
      },
    ),
  },
  student_enrolments: {
    fk_student_enrolments_student: restrict(
      () => f.enrolment(x.school, MISSING, x.sectionId, { roll_number: 2 }),
      async () => {
        const id = await student();
        await f.enrolment(x.school, id, x.sectionId, { roll_number: 2 });
        await remove('students', id);
      },
    ),
    fk_student_enrolments_section: restrict(
      async () => f.enrolment(x.school, await student(), MISSING),
      async () => {
        const id = await section();
        await f.enrolment(x.school, await student(), id);
        await remove('sections', id);
      },
    ),
  },
  student_transfers: {
    fk_student_transfers_student: restrict(
      () => f.transfer(x.school, MISSING),
      async () => {
        const id = await student();
        await f.transfer(x.school, id);
        await remove('students', id);
      },
    ),
  },
  student_drafts: {
    fk_student_drafts_school: restrict(
      () => f.draft({ id: MISSING }),
      deleteSchoolWith((s) => f.draft(s)),
    ),
    fk_student_drafts_academic_session: restrict(
      () => draft({ academic_session_id: MISSING }),
      async () => {
        const id = await newSession();
        await draft({ academic_session_id: id });
        await remove('academic_sessions', id);
      },
    ),
    fk_student_drafts_grade: restrict(
      () => draft({ grade_id: MISSING }),
      async () => {
        const id = await f.grade(x.school, 'kg1');
        await draft({ grade_id: id });
        await remove('grades', id);
      },
    ),
    fk_student_drafts_section: {
      refuse: [
        () => draft({ grade_id: x.gradeId, section_id: MISSING }),
        // A section of another grade of the same school.
        async () => draft({ grade_id: await f.grade(x.school, 'kg1'), section_id: x.sectionId }),
        async () => {
          const id = await section();
          await draft({ grade_id: x.gradeId, section_id: id });
          await remove('sections', id);
        },
      ],
      accept: [() => draft({ grade_id: x.gradeId, section_id: x.sectionId })],
    },
  },
  student_draft_guardians: {
    fk_student_draft_guardians_draft: {
      refuse: [() => f.draftGuardian(x.school, MISSING)],
      accept: [
        async () => {
          await typed();
          await remove('student_drafts', x.draftId); // CASCADE
        },
      ],
    },
    fk_student_draft_guardians_parent: restrict(
      () => typed({ parent_id: MISSING }),
      async () => {
        const id = await parent();
        await typed({ parent_id: id });
        await remove('parents', id);
      },
    ),
  },
  student_documents: {
    fk_student_documents_school: restrict(
      () => f.document({ id: MISSING }),
      deleteSchoolWith((s) => f.document(s)),
    ),
    fk_student_documents_student: restrict(
      () => doc({ student_id: MISSING }),
      async () => {
        const id = await student();
        await doc({ student_id: id });
        await remove('students', id);
      },
    ),
    fk_student_documents_draft: restrict(
      () => doc({ draft_id: MISSING }),
      async () => {
        await doc({ draft_id: x.draftId });
        await remove('student_drafts', x.draftId);
      },
    ),
  },
  student_imports: {
    // An import also has a session of the same school, whose key answers first.
    fk_student_imports_school: {
      ...restrict(() => f.import({ id: MISSING, sessionId: x.school.sessionId })),
      refusedBy: /\b(fk_student_imports_school|fk_student_imports_academic_session)\b/,
    },
    fk_student_imports_academic_session: restrict(
      () => job({ academic_session_id: MISSING }),
      async () => {
        const id = await newSession();
        await job({ academic_session_id: id });
        await remove('academic_sessions', id);
      },
    ),
  },
  student_import_errors: {
    fk_student_import_errors_import: {
      refuse: [() => f.importError(MISSING)],
      accept: [
        async () => {
          const id = await job();
          await f.importError(id);
          await remove('student_imports', id); // CASCADE
        },
      ],
    },
  },
  school_counters: {
    fk_school_counters_school: restrict(
      () => f.counter({ id: MISSING }),
      deleteSchoolWith((s) => f.counter(s)),
    ),
  },
};

// "Who did it" keys. A missing account is refused by the same-school trigger, which answers first;
// the key itself is proved by SET NULL. [table, insert(userId) -> id]
const WHO = {
  fk_parents_last_changed_by: [
    'parents',
    'last_changed_by_user_id',
    (u) => parent({ last_changed_by_user_id: u }),
  ],
  fk_students_last_changed_by: [
    'students',
    'last_changed_by_user_id',
    (u) => student({ last_changed_by_user_id: u }),
  ],
  fk_student_guardians_last_changed_by: [
    'student_guardians',
    'last_changed_by_user_id',
    (u) => guardian({ last_changed_by_user_id: u }),
  ],
  fk_student_enrolments_placed_by: [
    'student_enrolments',
    'placed_by_user_id',
    (u) => enrolment({ roll_number: 2, placed_by_user_id: u }),
  ],
  fk_student_transfers_confirmed_by: [
    'student_transfers',
    'confirmed_by_user_id',
    (u) => transfer({ confirmed_by_user_id: u }),
  ],
  fk_student_transfers_cancelled_by: [
    'student_transfers',
    'cancelled_by_user_id',
    (u) => transfer({ cancelled_at: NOW, cancelled_by_user_id: u }),
  ],
  fk_student_drafts_last_changed_by: [
    'student_drafts',
    'last_changed_by_user_id',
    (u) => draft({ last_changed_by_user_id: u }),
  ],
  fk_student_documents_uploaded_by: [
    'student_documents',
    'uploaded_by_user_id',
    (u) => doc({ uploaded_by_user_id: u }),
  ],
  fk_student_documents_verified_by: [
    'student_documents',
    'verified_by_user_id',
    (u) => doc({ student_id: x.studentId, verified_at: NOW, verified_by_user_id: u }),
  ],
  fk_student_imports_created_by: [
    'student_imports',
    'created_by_user_id',
    (u) => job({ created_by_user_id: u }),
  ],
};

// ---------- triggers ----------
const otherUser = async () => f.user((await f.school()).id);
const sameUser = () => f.user(x.school.id);
// "Who did it" on insert and update: an account of another school is refused.
const whoTrigger = (column, insert, table) => ({
  insert: {
    refuse: [async () => insert({ [column]: await otherUser() })],
    accept: [async () => insert({ [column]: await sameUser() }), () => insert({ [column]: null })],
  },
  update: {
    refuse: [async () => set(table, await insert(), { [column]: await otherUser() })],
    accept: [async () => set(table, await insert(), { [column]: await sameUser() })],
  },
});
const parentWho = whoTrigger('last_changed_by_user_id', (row) => parent(row), 'parents');
const studentWho = whoTrigger('last_changed_by_user_id', (row) => student(row), 'students');
const guardianWho = whoTrigger(
  'last_changed_by_user_id',
  (row) => guardian(row),
  'student_guardians',
);
const draftWho = whoTrigger('last_changed_by_user_id', (row) => draft(row), 'student_drafts');
const moveSchool = (table, id) => ({
  refuse: [async () => set(table, id(), { school_id: (await f.school()).id })],
  accept: [() => set(table, id(), { school_id: x.school.id })],
});
// Every column of `row` alone is refused.
const eachChange = (id, table, row) =>
  Object.entries(row).map(
    ([column, value]) =>
      async () =>
        set(table, await id(), { [column]: value }),
  );
// Another placement of the student who already has one from 2026-04-01 without an end.
const line = (row) => f.enrolment(x.school, x.studentId, x.sectionId, { roll_number: 2, ...row });
const cancelledBySame = async () => ({
  cancelled_at: NOW,
  cancelled_by_user_id: await sameUser(),
});

const TRIGGERS = {
  grades: {
    trg_grades_identity_immutable: {
      refuse: [
        async () => set('grades', x.gradeId, { school_id: (await f.school()).id }),
        () => set('grades', x.gradeId, { level: 'grade_8' }),
      ],
      accept: [() => set('grades', x.gradeId, { school_id: x.school.id, level: 'grade_7' })],
    },
  },
  sections: {
    trg_sections_identity_immutable: {
      refuse: [
        async () => set('sections', x.sectionId, { school_id: (await f.school()).id }),
        async () => set('sections', x.sectionId, { grade_id: await f.grade(x.school, 'kg1') }),
        () => set('sections', x.sectionId, { academic_session_id: x.school.nextSessionId }),
        // Also when nothing hangs on it yet.
        async () => set('sections', await section(), { grade_id: await f.grade(x.school, 'kg1') }),
      ],
      accept: [
        async () =>
          set('sections', x.sectionId, {
            name: 'Q',
            capacity: 10,
            class_teacher_user_id: await sameUser(),
          }),
      ],
    },
  },
  parents: {
    trg_parents_school_id_immutable: moveSchool('parents', () => x.parentId),
    trg_parents_mobile_in_use: {
      refuse: [() => set('parents', x.parentId, { mobile: null })],
      accept: [
        async () => set('parents', await parent(), { mobile: null }),
        // Linked to a student, but without app access.
        async () => {
          const id = await parent();
          await f.guardian(x.school, x.studentId, id);
          await set('parents', id, { mobile: null });
        },
        () => set('parents', x.parentId, { mobile: '+919800000993' }),
      ],
    },
    trg_parents_changed_by_insert: parentWho.insert,
    trg_parents_changed_by_update: parentWho.update,
  },
  students: {
    trg_students_identity_immutable: {
      refuse: [
        async () => set('students', x.studentId, { school_id: (await f.school()).id }),
        () => set('students', x.studentId, { admission_number: 'GIS-2026-0009' }),
        () => set('students', x.studentId, { admission_session_id: x.school.nextSessionId }),
      ],
      accept: [
        () =>
          set('students', x.studentId, {
            full_name: 'New Name',
            admission_date: '2026-06-01',
            version: 2,
          }),
      ],
    },
    trg_students_changed_by_insert: studentWho.insert,
    trg_students_changed_by_update: studentWho.update,
  },
  student_guardians: {
    trg_student_guardians_mobile_insert: {
      refuse: [
        async () =>
          f.guardian(x.school, x.studentId, await parent({ mobile: null }), { app_access_slot: 2 }),
      ],
      accept: [
        async () => f.guardian(x.school, x.studentId, await parent({ mobile: null })),
        () => guardian({ app_access_slot: 2 }),
      ],
    },
    trg_student_guardians_mobile_update: {
      refuse: [
        async () => {
          const id = await f.guardian(x.school, x.studentId, await parent({ mobile: null }));
          await set('student_guardians', id, { app_access_slot: 2 });
        },
      ],
      accept: [
        async () => set('student_guardians', await guardian(), { app_access_slot: 2 }),
        async () => {
          const id = await f.guardian(x.school, x.studentId, await parent({ mobile: null }));
          await set('student_guardians', id, { relationship: 'grandmother' });
        },
      ],
    },
    trg_student_guardians_changed_by_insert: guardianWho.insert,
    trg_student_guardians_changed_by_update: guardianWho.update,
    trg_student_guardians_link_immutable: {
      refuse: [
        async () => set('student_guardians', x.guardianId, { parent_id: await parent() }),
        async () => set('student_guardians', x.guardianId, { student_id: await student() }),
        async () => set('student_guardians', x.guardianId, { school_id: (await f.school()).id }),
      ],
      accept: [() => set('student_guardians', x.guardianId, { relationship: 'father' })],
    },
  },
  student_enrolments: {
    trg_student_enrolments_capacity: {
      refuse: [() => enrolment({ roll_number: 4 }), () => enrolment({ roll_number: 61 })],
      accept: [() => enrolment({ roll_number: 3 })],
    },
    trg_student_enrolments_no_overlap_insert: {
      refuse: [
        () => line({ starts_on: '2026-12-01' }), // the existing one has no end
        () => line({ starts_on: '2026-03-01', ends_before: '2026-04-02' }), // one day too long
        () => line({ starts_on: '2026-03-01' }),
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          await line({ starts_on: '2026-11-30', ends_before: '2027-01-01' });
        },
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          await line({ starts_on: '2026-06-01', ends_before: '2026-07-01' }); // inside it
        },
      ],
      accept: [
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          await line({ starts_on: '2026-12-01' });
        },
        () => line({ starts_on: '2026-03-01', ends_before: '2026-04-01' }),
        () => enrolment({ roll_number: 2 }), // another student on the same days
      ],
    },
    trg_student_enrolments_no_overlap_update: {
      refuse: [null, '2026-12-02', '2027-02-01'].map((endsBefore) => async () => {
        await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
        await line({ starts_on: '2026-12-01' });
        await set('student_enrolments', x.enrolmentId, { ends_before: endsBefore });
      }),
      accept: [
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          const id = await line({ starts_on: '2026-12-01' });
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-11-01' });
          await set('student_enrolments', x.enrolmentId, { is_seat_held: 0 });
          await remove('student_enrolments', id); // undo: first the waiting one, then the date
          await set('student_enrolments', x.enrolmentId, { ends_before: null });
        },
      ],
    },
    trg_student_enrolments_placed_by_same_school: {
      refuse: [async () => enrolment({ roll_number: 2, placed_by_user_id: await otherUser() })],
      accept: [async () => enrolment({ roll_number: 2, placed_by_user_id: await sameUser() })],
    },
    trg_student_enrolments_placement_immutable: {
      refuse: [
        async () => set('student_enrolments', x.enrolmentId, { school_id: (await f.school()).id }),
        async () => set('student_enrolments', x.enrolmentId, { student_id: await student() }),
        async () => set('student_enrolments', x.enrolmentId, { section_id: await section() }),
        () => set('student_enrolments', x.enrolmentId, { roll_number: 2 }),
        () => set('student_enrolments', x.enrolmentId, { starts_on: '2026-04-02' }),
        async () =>
          set('student_enrolments', x.enrolmentId, { placed_by_user_id: await sameUser() }),
        async () => {
          await set('student_enrolments', x.enrolmentId, { is_seat_held: 0 });
          await set('student_enrolments', x.enrolmentId, { is_seat_held: 1 });
        },
      ],
      accept: [
        async () => {
          await set('student_enrolments', x.enrolmentId, { ends_before: '2026-12-01' });
          await set('student_enrolments', x.enrolmentId, { ends_before: null }); // undo
        },
        () => set('student_enrolments', x.enrolmentId, { is_seat_held: 0 }),
      ],
    },
  },
  student_transfers: {
    trg_student_transfers_people_insert: {
      refuse: [
        async () => transfer({ confirmed_by_user_id: await otherUser() }),
        async () => transfer({ cancelled_at: NOW, cancelled_by_user_id: await otherUser() }),
        async () => transfer({ cancelled_by_user_id: await sameUser() }), // not cancelled
      ],
      accept: [
        async () =>
          transfer({ confirmed_by_user_id: await sameUser(), ...(await cancelledBySame()) }),
      ],
    },
    trg_student_transfers_people_update: {
      refuse: [
        async () =>
          set('student_transfers', await transfer(), {
            cancelled_at: NOW,
            cancelled_by_user_id: await otherUser(),
          }),
        async () =>
          set('student_transfers', await transfer(), { cancelled_by_user_id: await sameUser() }),
      ],
      accept: [async () => set('student_transfers', await transfer(), await cancelledBySame())],
    },
    trg_student_transfers_only_cancel: {
      refuse: [
        ...eachChange(() => transfer({ tc_number: 'TC-2026-0001' }), 'student_transfers', {
          last_day: '2026-12-30',
          reason: 'change_of_school',
          new_school: 'Another School',
          tc_number: null,
        }),
        async () => set('student_transfers', await transfer(), { student_id: await student() }),
        async () =>
          set('student_transfers', await transfer(), { school_id: (await f.school()).id }),
        async () =>
          set('student_transfers', await transfer(), { confirmed_by_user_id: await sameUser() }),
        // A cancellation is final: not undone, not given to another person.
        async () =>
          set('student_transfers', await transfer({ cancelled_at: NOW }), { cancelled_at: null }),
        async () =>
          set('student_transfers', await transfer(await cancelledBySame()), {
            cancelled_by_user_id: await sameUser(),
          }),
      ],
      accept: [async () => set('student_transfers', await transfer(), await cancelledBySame())],
    },
  },
  student_drafts: {
    trg_student_drafts_school_id_immutable: moveSchool('student_drafts', () => x.draftId),
    trg_student_drafts_changed_by_insert: draftWho.insert,
    trg_student_drafts_changed_by_update: draftWho.update,
  },
  student_documents: {
    trg_student_documents_people_insert: {
      refuse: [
        async () => doc({ uploaded_by_user_id: await otherUser() }),
        async () =>
          doc({
            student_id: x.studentId,
            verified_at: NOW,
            verified_by_user_id: await otherUser(),
          }),
        async () => doc({ student_id: x.studentId, verified_by_user_id: await sameUser() }),
      ],
      accept: [
        async () =>
          doc({
            student_id: x.studentId,
            uploaded_by_user_id: await sameUser(),
            verified_at: NOW,
            verified_by_user_id: await sameUser(),
          }),
      ],
    },
    trg_student_documents_people_update: {
      refuse: [
        async () =>
          set('student_documents', await doc({ student_id: x.studentId }), {
            verified_at: NOW,
            verified_by_user_id: await otherUser(),
          }),
        async () =>
          set('student_documents', await doc({ student_id: x.studentId }), {
            verified_by_user_id: await sameUser(),
          }),
      ],
      accept: [
        async () =>
          set('student_documents', await doc({ student_id: x.studentId }), {
            verified_at: NOW,
            verified_by_user_id: await sameUser(),
          }),
      ],
    },
    trg_student_documents_file_immutable: {
      refuse: [
        ...eachChange(() => doc(), 'student_documents', {
          document_type: 'transfer_certificate',
          report_card_year: 2025,
          storage_key: randomUUID(),
          file_name: 'other.pdf',
          file_type: 'png',
          size_bytes: 5,
          created_at: '2020-01-01 00:00:00',
        }),
        async () => set('student_documents', await doc(), { school_id: (await f.school()).id }),
        async () =>
          set('student_documents', await doc(), { uploaded_by_user_id: await sameUser() }),
        // A student's document stays with the student.
        async () =>
          set('student_documents', await doc({ student_id: x.studentId }), {
            student_id: await student(),
          }),
        async () =>
          set('student_documents', await doc({ student_id: x.studentId }), {
            student_id: null,
            draft_id: x.draftId,
          }),
        // A draft's document goes to a student, never to another draft or back to nobody.
        async () =>
          set('student_documents', await doc({ draft_id: x.draftId }), { draft_id: await draft() }),
        async () =>
          set('student_documents', await doc({ draft_id: x.draftId }), { draft_id: null }),
        // Verified once.
        async () =>
          set('student_documents', await doc({ student_id: x.studentId, verified_at: NOW }), {
            verified_at: null,
          }),
        async () =>
          set(
            'student_documents',
            await doc({
              student_id: x.studentId,
              verified_at: NOW,
              verified_by_user_id: await sameUser(),
            }),
            { verified_by_user_id: await sameUser() },
          ),
      ],
      accept: [
        async () => set('student_documents', await doc(), { draft_id: x.draftId }),
        async () => set('student_documents', await doc(), { student_id: x.studentId }),
        async () =>
          set('student_documents', await doc({ draft_id: x.draftId }), {
            draft_id: null,
            student_id: x.studentId,
            verified_at: NOW,
          }),
      ],
    },
  },
  student_imports: {
    trg_student_imports_creator_same_school: {
      refuse: [async () => job({ created_by_user_id: await otherUser() })],
      accept: [async () => job({ created_by_user_id: await sameUser() })],
    },
    trg_student_imports_owner_immutable: {
      refuse: [
        async () => set('student_imports', await job(), { school_id: (await f.school()).id }),
        async () =>
          set('student_imports', await job(), { academic_session_id: x.school.nextSessionId }),
        async () => set('student_imports', await job(), { created_by_user_id: await sameUser() }),
      ],
      accept: [
        async () =>
          set('student_imports', await job(), {
            status: 'checked',
            checked_at: NOW,
            total_rows: 10,
          }),
      ],
    },
  },
  school_counters: {
    trg_school_counters_never_back: {
      refuse: [
        ...['last_number = 4', 'year = 2027', "counter = 'transfer_certificate'"].map(
          (change) => async () => {
            await counter();
            await q(`UPDATE school_counters SET ${change} WHERE school_id = ?`, [x.school.id]);
          },
        ),
        async () => {
          await counter();
          await q('UPDATE school_counters SET school_id = ? WHERE school_id = ?', [
            (await f.school()).id,
            x.school.id,
          ]);
        },
      ],
      accept: [
        async () => {
          await counter();
          await q('UPDATE school_counters SET last_number = 6 WHERE school_id = ?', [x.school.id]);
        },
      ],
    },
  },
};

const proofs = (lists, firstId, what) =>
  Object.entries(lists).map(([table, cases], i) => [
    `STU-TC-${String(firstId + i).padStart(3, '0')} ${table}: ${what} (${Object.keys(cases).length})`,
    cases,
  ]);

describe('students schema: CHECK constraints', () => {
  it.each(proofs(CHECKS, 1, 'every CHECK refuses wrong and accepts right values'))(
    '%s',
    async (title, cases) => prove(cases),
  );
});

describe('students schema: unique indexes', () => {
  it.each(proofs(UNIQUES, 12, 'every unique index refuses a second row'))(
    '%s',
    async (title, cases) => prove(cases),
  );
});

describe('students schema: foreign keys', () => {
  it.each(proofs(FOREIGN_KEYS, 22, 'every foreign key refuses a missing or used row'))(
    '%s',
    async (title, cases) => prove(cases),
  );

  it('STU-TC-035 deleting an account empties every "who did it" column and keeps the row (SET NULL)', async () => {
    const found = [];
    for (const [name, [table, column, insert]] of Object.entries(WHO)) {
      await q('SAVEPOINT one_case');
      const userId = await sameUser();
      const id = await insert(userId);
      const read = async () => (await q(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
      const before = await read();
      await remove('users', userId);
      const after = await read();
      found.push([name, before[column] === userId, after]);
      expect(after).toEqual({ ...before, [column]: null });
      await q('ROLLBACK TO SAVEPOINT one_case');
    }
    expect(found).toHaveLength(10);
    expect(found.every(([, wasSet]) => wasSet)).toBe(true);
  });

  it('STU-TC-036 CASCADE removes only the guardians of a draft and the errors of an import', async () => {
    const other = await draft();
    await typed();
    await typed({ position: 2, parent_id: x.parentId });
    await f.draftGuardian(x.school, other);
    const importId = await job();
    const otherImport = await job();
    await f.importError(importId);
    await f.importError(otherImport);
    await remove('student_drafts', x.draftId);
    await remove('student_imports', importId);
    const [drafts] = await q('SELECT draft_id FROM student_draft_guardians WHERE school_id = ?', [
      x.school.id,
    ]);
    expect(drafts).toEqual([{ draft_id: other }]);
    const [errors] = await q('SELECT import_id FROM student_import_errors WHERE import_id IN (?)', [
      [importId, otherImport],
    ]);
    expect(errors).toEqual([{ import_id: otherImport }]);
    const [[kept]] = await q('SELECT COUNT(*) AS n FROM parents WHERE id = ?', [x.parentId]);
    expect(Number(kept.n)).toBe(1);
  });

  it('STU-TC-037 every key has the designed ON DELETE rule, and ON UPDATE RESTRICT', async () => {
    const [rows] = await q(
      `SELECT CONSTRAINT_NAME AS name, DELETE_RULE AS onDelete, UPDATE_RULE AS onUpdate
       FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
      [TABLES],
    );
    const cascade = ['fk_student_draft_guardians_draft', 'fk_student_import_errors_import'];
    const designed = (name) => {
      if (cascade.includes(name)) return 'CASCADE';
      return name in WHO ? 'SET NULL' : 'RESTRICT';
    };
    // MySQL reports RESTRICT as RESTRICT or NO ACTION, which are the same in InnoDB.
    const same = (rule) => (rule === 'NO ACTION' ? 'RESTRICT' : rule);
    for (const { name, onDelete, onUpdate } of rows) {
      expect([name, same(onDelete), same(onUpdate)]).toEqual([name, designed(name), 'RESTRICT']);
    }
  });
});

describe('students schema: triggers', () => {
  it.each(proofs(TRIGGERS, 38, 'every trigger refuses the wrong write and allows the right one'))(
    '%s',
    async (title, cases) => prove(cases),
  );
});

describe('students schema: completeness', () => {
  const namesIn = (lists) =>
    Object.entries(lists).flatMap(([table, cases]) =>
      Object.keys(cases).map((name) => `${table}.${name}`),
    );

  it('STU-TC-049 the migrations create the 13 tables, all InnoDB with utf8mb4_0900_ai_ci', async () => {
    const [rows] = await q(
      `SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
      [TABLES],
    );
    expect(rows.map((r) => r.name).sort()).toEqual([...TABLES].sort());
    for (const r of rows) expect([r.engine, r.collation]).toEqual(['InnoDB', 'utf8mb4_0900_ai_ci']);
  });

  it('STU-TC-050 no CHECK, unique index or foreign key of the 13 tables is without a proof above', async () => {
    const [rows] = await q(
      `SELECT CONCAT(TABLE_NAME, '.', CONSTRAINT_NAME) AS name, CONSTRAINT_TYPE AS type,
              CONSTRAINT_NAME AS bare
       FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
      [TABLES],
    );
    const inDb = (type) =>
      rows
        .filter((r) => r.type === type && !KEY_TARGETS.includes(r.bare))
        .map((r) => r.name)
        .sort();
    expect(inDb('CHECK')).toEqual(namesIn(CHECKS).sort());
    expect(inDb('UNIQUE')).toEqual(namesIn(UNIQUES).sort());
    const who = Object.entries(WHO).map(([name, [table]]) => `${table}.${name}`);
    expect(inDb('FOREIGN KEY')).toEqual([...namesIn(FOREIGN_KEYS), ...who].sort());
    const targets = rows.filter((r) => KEY_TARGETS.includes(r.bare)).map((r) => r.bare);
    expect(targets.sort()).toEqual(KEY_TARGETS);
    // Every CHECK is enforced (MySQL also knows NOT ENFORCED).
    const [off] = await q(
      `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND ENFORCED <> 'YES'`,
    );
    expect(off).toEqual([]);
  });

  it('STU-TC-051 no trigger of the 13 tables is without a proof above', async () => {
    const [rows] = await q(
      `SELECT CONCAT(EVENT_OBJECT_TABLE, '.', TRIGGER_NAME) AS name
       FROM information_schema.TRIGGERS
       WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE IN (?)`,
      [TABLES],
    );
    expect(rows.map((r) => r.name).sort()).toEqual(namesIn(TRIGGERS).sort());
  });

  it('STU-TC-052 every required column refuses NULL', async () => {
    const [columns] = await q(
      `SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?) AND IS_NULLABLE = 'NO'
         AND EXTRA NOT LIKE '%auto_increment%'`,
      [TABLES],
    );
    const rowIn = {
      grades: () => x.gradeId,
      sections: () => x.sectionId,
      parents: () => x.parentId,
      students: () => x.studentId,
      student_guardians: () => x.guardianId,
      student_enrolments: () => x.enrolmentId,
      student_transfers: () => transfer(),
      student_drafts: () => x.draftId,
      student_draft_guardians: () => typed(),
      student_documents: () => doc(),
      student_imports: () => job(),
      student_import_errors: async () => f.importError(await job()),
      school_counters: () => counter(),
    };
    expect(columns.length).toBeGreaterThan(60);
    for (const { tbl, col } of columns) {
      const error = await tryOut(async () => {
        const id = await rowIn[tbl]();
        // A trigger against changes may answer before MySQL's own NOT NULL check.
        const key = tbl === 'school_counters' ? 'school_id' : 'id';
        const value = tbl === 'school_counters' ? x.school.id : id;
        await q(`UPDATE ${tbl} SET ${col} = NULL WHERE ${key} = ?`, [value]);
      });
      expect([`${tbl}.${col}`, error]).toEqual([
        `${tbl}.${col}`,
        expect.stringMatching(/ER_BAD_NULL_ERROR|ER_SIGNAL_EXCEPTION/),
      ]);
    }
  });
});
