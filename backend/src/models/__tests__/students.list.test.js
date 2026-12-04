// The student list query of docs/modules/students/db.md with 5,000 synthetic students in one school and
// 5,000 in a second one, measured with EXPLAIN ANALYZE. Set TEST_REPORT=1 to print the times, and
// TEST_REPORT=plan to print the plans too. The rows are committed (ANALYZE TABLE needs them), so the
// test schools are deleted before and after. Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { GRADE_LEVELS } from '@real-estate/shared';
import { studentListQuery } from '../../test/studentsProtocol.js';
import { connect, deleteTestSchools, makeFixtures } from '../../test/studentsFixtures.js';

const STUDENTS = 5000;
const PER_SECTION = 40;
const LEFT = 250; // students who left, in each school
const TODAY = '2026-12-03';
const TIMEOUT = 300_000;
const FIRST = [
  'Aarav',
  'Asha',
  'Diya',
  'Ishaan',
  'José',
  'Kabir',
  'Meera',
  'Nisha',
  'Ravi',
  'Zoya',
];
const LAST = ['Bose', 'Das', 'Fernandes', 'Gupta', 'Iyer', 'Khan', 'Menon', 'Nair', 'Rao', 'Singh'];

let conn;
let school;
let teacherId;
const run = (sql, params) => conn.query(sql, params);

// mysql2 writes [[...], [...]] as a multi-row VALUES list.
const bulk = async (table, columns, rows) => {
  for (let i = 0; i < rows.length; i += 1000) {
    await run(`INSERT INTO ${table} (${columns}) VALUES ?`, [rows.slice(i, i + 1000)]);
  }
};
const idsOf = async (table, schoolId) =>
  (await run(`SELECT id FROM ${table} WHERE school_id = ? ORDER BY id`, [schoolId]))[0].map(
    (r) => r.id,
  );

const fill = async (f) => {
  const s = await f.school();
  await bulk(
    'grades',
    'school_id, level',
    GRADE_LEVELS.map((level) => [s.id, level]),
  );
  const grades = await idsOf('grades', s.id);
  const sectionCount = STUDENTS / PER_SECTION;
  await bulk(
    'users',
    'school_id, full_name, email',
    Array.from({ length: sectionCount }, (_, i) => [s.id, 'List Teacher', `t${i}@list.example`]),
  );
  const teachers = (await idsOf('users', s.id)).slice(-sectionCount);
  await bulk(
    'sections',
    'school_id, grade_id, academic_session_id, name, capacity, class_teacher_user_id',
    teachers.map((teacher, i) => [
      s.id,
      grades[i % grades.length],
      s.sessionId,
      String.fromCharCode(65 + Math.floor(i / grades.length)),
      PER_SECTION,
      teacher,
    ]),
  );
  const sections = await idsOf('sections', s.id);
  const name = (i, offset) =>
    `${FIRST[(i * 7 + offset) % 10]} ${LAST[Math.floor(i / 10) % 10]} ${String.fromCharCode(65 + (i % 26))}`;
  const all = Array.from({ length: STUDENTS }, (_, i) => i);
  await bulk(
    'parents',
    'school_id, full_name, mobile',
    all.map((i) => [s.id, name(i, 3), `+9197${String(i).padStart(8, '0')}`]),
  );
  await bulk(
    'students',
    'school_id, admission_session_id, admission_number, full_name, date_of_birth, gender, admission_date',
    all.map((i) => [
      s.id,
      s.sessionId,
      `${s.code}-2026-${String(i + 1).padStart(4, '0')}`,
      name(i, 0),
      `20${String(8 + (i % 12)).padStart(2, '0')}-06-${String(1 + (i % 28)).padStart(2, '0')}`,
      'female',
      '2026-04-01',
    ]),
  );
  const students = await idsOf('students', s.id);
  const parents = await idsOf('parents', s.id);
  // A primary contact, and for half of them a second guardian.
  await bulk(
    'student_guardians',
    'school_id, student_id, parent_id, relationship, app_access_slot',
    all.flatMap((i) => [
      [s.id, students[i], parents[i], 'mother', 1],
      ...(i % 2 ? [[s.id, students[i], parents[(i + 1) % STUDENTS], 'guardian', 2]] : []),
    ]),
  );
  // Everybody changed class once this year, and some have a change waiting.
  await bulk(
    'student_enrolments',
    'school_id, student_id, section_id, roll_number, starts_on, ends_before, is_seat_held',
    all.flatMap((i) => {
      const roll = (i % PER_SECTION) + 1;
      const section = Math.floor(i / PER_SECTION);
      const before = sections[(section + 1) % sections.length];
      return [
        [s.id, students[i], before, roll, '2026-04-01', '2026-07-01', 0],
        [s.id, students[i], sections[section], roll, '2026-07-01', null, 1],
      ];
    }),
  );
  await bulk(
    'student_transfers',
    'school_id, student_id, last_day, reason',
    students.slice(0, LEFT).map((id) => [s.id, id, '2026-10-31', 'other']),
  );
  return s;
};

beforeAll(async () => {
  conn = await connect();
  await deleteTestSchools(run);
  const f = makeFixtures(run);
  await conn.beginTransaction();
  school = await fill(f);
  await fill(f);
  await conn.commit();
  [[{ teacherId }]] = await run(
    'SELECT class_teacher_user_id AS teacherId FROM sections WHERE school_id = ? ORDER BY id DESC LIMIT 1',
    [school.id],
  );
  await run(
    'ANALYZE TABLE students, student_enrolments, student_guardians, student_transfers, parents, sections, grades',
  );
}, TIMEOUT);
afterAll(async () => {
  if (!conn) return;
  try {
    await conn.rollback(); // of a set-up that failed half-way
    await conn.beginTransaction();
    await deleteTestSchools(run);
    await conn.commit();
  } finally {
    conn.destroy(); // also after a failure, or Jest never exits
  }
}, TIMEOUT);

// Server time of a statement in ms: the end of the outermost step, the best of 3 warm runs.
const measure = async ({ sql, params }) => {
  let best = Infinity;
  let plan;
  for (let i = 0; i < 4; i += 1) {
    const [[row]] = await run(`EXPLAIN ANALYZE ${sql}`, params);
    plan = Object.values(row)[0];
    const ms = Number(/actual time=[\d.e+-]+\.\.([\d.e+-]+)/.exec(plan)[1]);
    if (i > 0) best = Math.min(best, ms);
  }
  return { ms: best, plan };
};

describe('student list with 5,000 students in one school', () => {
  const QUERIES = {
    'sorted by student, page 1': { sort: 'student' },
    'sorted by student, last page': { sort: 'student', page: 190 },
    'sorted by class, page 1': { sort: 'class' },
    'sorted by guardian, page 1': { sort: 'guardian' },
    'name search "meera r", sorted by student': { search: 'meera r' },
    'name search with no match': { search: 'zzz' },
    'admission number search "0347"': { search: '0347' },
    'own section of a class teacher': { teacherId: () => teacherId },
    'count of all': { count: true },
    'count of the name search "meera r"': { count: true, search: 'meera r' },
  };

  it(
    'STU-TC-090 every sort, the searches and the count answer in under one second',
    async () => {
      for (const [what, options] of Object.entries(QUERIES)) {
        const query = studentListQuery({
          schoolId: school.id,
          today: TODAY,
          ...options,
          teacherId: options.teacherId?.(),
        });
        const { ms, plan } = await measure(query);
        if (process.env.TEST_REPORT) process.stdout.write(`[report] list, ${what}: ${ms} ms\n`);
        if (process.env.TEST_REPORT === 'plan') process.stdout.write(`${plan}\n`);
        expect([what, ms < 1000]).toEqual([what, true]);
      }
    },
    TIMEOUT,
  );

  it(
    'STU-TC-091 the list holds each enrolled student of this school once, with the class of today',
    async () => {
      const list = async (options) => {
        const { sql, params } = studentListQuery({ schoolId: school.id, today: TODAY, ...options });
        return (await run(sql, params))[0];
      };
      expect(Number((await list({ count: true }))[0].total)).toBe(STUDENTS - LEFT);
      const seen = new Set();
      for (const sort of ['student', 'class', 'guardian']) {
        seen.clear();
        for (let page = 1; page <= (STUDENTS - LEFT) / 25; page += 1) {
          for (const row of await list({ sort, page })) seen.add(row.id);
        }
        expect([sort, seen.size]).toEqual([sort, STUDENTS - LEFT]);
      }
      const [own] = await run(
        'SELECT COUNT(*) AS n FROM students WHERE school_id = ? AND id IN (?)',
        [school.id, [...seen]],
      );
      expect(Number(own[0].n)).toBe(seen.size);
      // "jose" finds "José"; % and _ are letters, not wildcards.
      const jose = await list({ search: 'jose' });
      expect(jose).toHaveLength(25);
      expect(jose.every((r) => r.full_name.startsWith('José'))).toBe(true);
      // A class teacher sees the own section, all of it and nothing else.
      const own40 = await list({ teacherId, page: 1 });
      const own15 = await list({ teacherId, page: 2 });
      expect(new Set([...own40, ...own15].map((r) => r.id)).size).toBe(PER_SECTION);
      expect(new Set([...own40, ...own15].map((r) => `${r.level} ${r.section_name}`)).size).toBe(1);
      expect(await list({ search: '%' })).toEqual([]);
      expect(await list({ search: '_' })).toEqual([]);
    },
    TIMEOUT,
  );
});
