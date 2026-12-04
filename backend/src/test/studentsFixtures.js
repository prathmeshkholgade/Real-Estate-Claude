// Synthetic rows for the students database tests. Every function writes through
// run(sql, params) -> [result]: a mysql2 connection's query, or sequelizeRun(transaction).
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import mysql from 'mysql2/promise';
import guard from './testDbGuard.cjs';

const require = createRequire(import.meta.url);
const { deleteStudentsData } = require('../seeders/helpers/deleteStudentsData.cjs');

/** A real connection of its own to the *_test database, with the settings the protocol expects. */
export const connect = () =>
  mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: guard.assertTestDb(),
    timezone: 'Z',
    dateStrings: ['DATE'],
  });

let n = 0;
/** A number not used before in this test file. */
export const next = () => (n += 1);
const letters = (i) =>
  (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
export const nextMobile = () => `+9198${String(next()).padStart(8, '0')}`;

export function makeFixtures(run) {
  const insert = async (table, row) => {
    const columns = Object.keys(row);
    const [result] = await run(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      Object.values(row),
    );
    return typeof result === 'number' ? result : result.insertId;
  };

  const f = {
    insert,
    user: (schoolId, row = {}) =>
      insert('users', {
        school_id: schoolId,
        full_name: 'Test Account',
        email: `account-${next()}@students.example`,
        ...row,
      }),
    /** A school with the current and the next session and one staff account. */
    async school(row = {}) {
      const code = `ST${letters(next())}`;
      const id = await insert('schools', {
        slug: `stu-test-${code.toLowerCase()}`,
        code,
        name: `Students Test ${code}`,
        short_name: code,
        ...row,
      });
      const session = (name, startsOn, endsOn, isCurrent) =>
        insert('academic_sessions', {
          school_id: id,
          name,
          starts_on: startsOn,
          ends_on: endsOn,
          is_current: isCurrent,
        });
      return {
        id,
        code,
        userId: await f.user(id),
        sessionId: await session('2026–2027', '2026-04-01', '2027-03-31', 1),
        nextSessionId: await session('2027–2028', '2027-04-01', '2028-03-31', 0),
      };
    },
    grade: (school, level = 'grade_7') => insert('grades', { school_id: school.id, level }),
    section: async (school, gradeId, row = {}) =>
      insert('sections', {
        school_id: school.id,
        grade_id: gradeId,
        academic_session_id: school.sessionId,
        name: 'A',
        capacity: 40,
        ...row,
        class_teacher_user_id: row.class_teacher_user_id ?? (await f.user(school.id)),
      }),
    parent: (school, row = {}) =>
      insert('parents', {
        school_id: school.id,
        full_name: 'Test Parent',
        mobile: nextMobile(),
        ...row,
      }),
    student: (school, row = {}) =>
      insert('students', {
        school_id: school.id,
        admission_session_id: school.sessionId,
        // 9000 and above: far from the numbers the counter gives in a test.
        admission_number: `${school.code}-2026-${9000 + (next() % 1000)}`,
        full_name: 'Test Child',
        date_of_birth: '2014-03-14',
        gender: 'female',
        admission_date: '2026-04-01',
        ...row,
      }),
    guardian: (school, studentId, parentId, row = {}) =>
      insert('student_guardians', {
        school_id: school.id,
        student_id: studentId,
        parent_id: parentId,
        relationship: 'mother',
        ...row,
      }),
    unlinking: (school, studentId, parentId, row = {}) =>
      insert('guardian_unlinkings', {
        school_id: school.id,
        student_id: studentId,
        parent_id: parentId,
        relationship: 'mother',
        had_no_app_access: 0,
        ...row,
      }),
    enrolment: (school, studentId, sectionId, row = {}) =>
      insert('student_enrolments', {
        school_id: school.id,
        student_id: studentId,
        section_id: sectionId,
        roll_number: 1,
        starts_on: '2026-04-01',
        ...row,
      }),
    transfer: (school, studentId, row = {}) =>
      insert('student_transfers', {
        school_id: school.id,
        student_id: studentId,
        last_day: '2026-12-31',
        reason: 'other',
        ...row,
      }),
    draft: (school, row = {}) =>
      insert('student_drafts', { school_id: school.id, full_name: 'Test Draft', ...row }),
    draftGuardian: (school, draftId, row = {}) =>
      insert('student_draft_guardians', {
        school_id: school.id,
        draft_id: draftId,
        position: 1,
        ...row,
      }),
    document: (school, row = {}) =>
      insert('student_documents', {
        school_id: school.id,
        document_type: 'birth_certificate',
        storage_key: randomUUID(),
        file_name: 'birth-certificate.pdf',
        file_type: 'pdf',
        size_bytes: 1000,
        ...row,
      }),
    import: (school, row = {}) =>
      insert('student_imports', {
        school_id: school.id,
        academic_session_id: school.sessionId,
        file_name: 'students.csv',
        // Every status after "checking" has the time of the check, except perhaps "failed".
        checked_at: ['checked', 'importing', 'finished'].includes(row.status) ? new Date() : null,
        ...row,
      }),
    importError: (importId, row = {}) =>
      insert('student_import_errors', {
        import_id: importId,
        row_in_file: 2,
        column_name: 'parent_mobile',
        message: 'Enter a mobile number',
        ...row,
      }),
    counter: (school, row = {}) =>
      insert('school_counters', {
        school_id: school.id,
        counter: 'admission',
        year: 2026,
        last_number: 5,
        ...row,
      }),
  };
  return f;
}

/** run() over a Sequelize transaction that the test rolls back. */
export const sequelizeRun = (sequelize, transaction) => (sql, replacements) =>
  sequelize.query(sql, { replacements, transaction });

/** "<MySQL code> <message>" of a refused statement (mysql2 or Sequelize), or "no error". */
export const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    const cause = error.parent ?? error;
    return `${cause.code ?? error.name} ${cause.sqlMessage ?? cause.message}`;
  }
  return 'no error';
};

/** Removes the test schools that a test file committed, also those of an earlier run that crashed. */
export async function deleteTestSchools(run) {
  const [schools] = await run("SELECT id FROM schools WHERE slug LIKE 'stu-test-%'", []);
  const ids = schools.map((s) => s.id);
  if (ids.length === 0) return;
  await deleteStudentsData(run, ids);
  for (const table of ['users', 'academic_sessions']) {
    await run(`DELETE FROM ${table} WHERE school_id IN (?)`, [ids]);
  }
  await run('DELETE FROM schools WHERE id IN (?)', [ids]);
}
