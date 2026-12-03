// The date rules of docs/modules/students/db.md ("How date rules take effect") around the school's
// midnight, in time zones that are not UTC. Nothing runs at midnight: only the clock changes between
// the steps. The rows are committed, so the test schools are deleted before and after.
// Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import {
  cancelTransfer,
  changeClass,
  confirmTransfer,
  dateInZone,
  editStudent,
  register,
  saveDraft,
  schoolToday,
  studentListQuery,
  undoClassChange,
} from '../../test/studentsProtocol.js';
import {
  connect,
  deleteTestSchools,
  makeFixtures,
  nextMobile,
} from '../../test/studentsFixtures.js';

let conn;
let f;
const run = (sql, params) => conn.query(sql, params);
beforeAll(async () => {
  conn = await connect();
  await deleteTestSchools(run);
  f = makeFixtures(run);
});
afterAll(async () => {
  await deleteTestSchools(run);
  await conn.end();
});

const at = (iso) => () => new Date(iso);
const rows = async (sql, params) => (await conn.query(sql, params))[0];
const placements = (studentId) =>
  rows(
    `SELECT section_id, roll_number, starts_on, ends_before, is_seat_held AS held
     FROM student_enrolments WHERE student_id = ? ORDER BY starts_on`,
    [studentId],
  );
const listed = async (schoolId, clock) => {
  const { sql, params } = studentListQuery({
    schoolId,
    today: await schoolToday(conn, schoolId, clock),
  });
  return (await rows(sql, params)).map((r) => [r.id, r.section_name]);
};

// A school in India with sections A (one seat) and B, and one student registered into A.
const setUp = async (clock, timeZone = 'Asia/Kolkata') => {
  const school = await f.school({ time_zone: timeZone });
  const gradeId = await f.grade(school);
  const a = await f.section(school, gradeId, { name: 'A', capacity: 1 });
  const b = await f.section(school, gradeId, { name: 'B', capacity: 2 });
  const who = { schoolId: school.id, userId: school.userId };
  const child = (sectionId, when = clock) =>
    register(conn, {
      ...who,
      sectionId,
      student: { fullName: 'Date Child', dateOfBirth: '2014-03-14' },
      guardians: [{ fullName: 'Date Parent', mobile: nextMobile() }],
      clock: when,
    });
  const { studentId } = await child(a);
  return { school, a, b, who, child, studentId };
};

// India is 5:30 ahead of UTC: 10 December starts at 18:30 UTC on the 9th.
const LAST_SECOND_OF_9 = at('2026-12-09T18:29:59Z');
const FIRST_SECOND_OF_10 = at('2026-12-09T18:30:00Z');
const LAST_SECOND_OF_10 = at('2026-12-10T18:29:59Z');
const FIRST_SECOND_OF_11 = at('2026-12-10T18:30:00Z');

describe('students: dates around the midnight of the school', () => {
  it('STU-TC-074 today is the date in the time zone of the school, also with daylight saving and a leap day', async () => {
    const cases = [
      ['2026-12-09T18:29:59Z', 'Asia/Kolkata', '2026-12-09'],
      ['2026-12-09T18:30:00Z', 'Asia/Kolkata', '2026-12-10'],
      ['2026-12-31T18:30:00Z', 'Asia/Kolkata', '2027-01-01'],
      ['2026-12-10T04:59:59Z', 'America/New_York', '2026-12-09'],
      ['2026-12-10T05:00:00Z', 'America/New_York', '2026-12-10'],
      ['2026-07-10T03:59:59Z', 'America/New_York', '2026-07-09'],
      ['2026-07-10T04:00:00Z', 'America/New_York', '2026-07-10'],
      ['2028-02-28T18:30:00Z', 'Asia/Kolkata', '2028-02-29'],
      ['2026-12-09T10:00:00Z', 'Pacific/Kiritimati', '2026-12-10'],
      ['2026-12-10T00:00:00Z', 'UTC', '2026-12-10'],
    ];
    for (const [instant, zone, date] of cases) {
      expect([instant, zone, dateInZone(new Date(instant), zone)]).toEqual([instant, zone, date]);
    }
    // Without a test clock the instant comes from the database, as UTC.
    const school = await f.school({ time_zone: 'Asia/Kolkata' });
    const [[{ now }]] = await conn.query('SELECT UTC_TIMESTAMP() AS now');
    expect(Math.abs(now.getTime() - Date.now())).toBeLessThan(5 * 60_000);
    expect(await schoolToday(conn, school.id)).toBe(dateInZone(now, 'Asia/Kolkata'));
  });

  it('STU-TC-075 a seat is free from the day after the last day, with nothing running at midnight', async () => {
    const { school, a, who, child, studentId } = await setUp(LAST_SECOND_OF_9);
    await confirmTransfer(conn, {
      ...who,
      studentId,
      lastDay: '2026-12-10',
      clock: LAST_SECOND_OF_9,
    });
    // The whole last day: still listed, still holding the seat.
    expect(await listed(school.id, LAST_SECOND_OF_10)).toEqual([[studentId, 'A']]);
    await expect(child(a, LAST_SECOND_OF_10)).rejects.toThrow('section_full');
    // One second later: gone from the list, and the seat and roll number are given again.
    expect(await listed(school.id, FIRST_SECOND_OF_11)).toEqual([]);
    const next = await child(a, FIRST_SECOND_OF_11);
    expect(next.roll).toBe(1);
    expect(await listed(school.id, FIRST_SECOND_OF_11)).toEqual([[next.studentId, 'A']]);
    expect((await placements(studentId))[0].held).toBe(0);
  });

  it('STU-TC-076 a transfer can be cancelled up to the last second of the last day, and nothing can change after it', async () => {
    const first = await setUp(LAST_SECOND_OF_9);
    const transfer = { studentId: first.studentId, lastDay: '2026-12-10', clock: LAST_SECOND_OF_9 };
    await confirmTransfer(conn, { ...first.who, ...transfer });
    await cancelTransfer(conn, {
      ...first.who,
      studentId: first.studentId,
      clock: LAST_SECOND_OF_10,
    });
    expect(await listed(first.school.id, FIRST_SECOND_OF_11)).toEqual([[first.studentId, 'A']]);

    const { who, studentId, b } = await setUp(LAST_SECOND_OF_9);
    await confirmTransfer(conn, {
      ...who,
      studentId,
      lastDay: '2026-12-10',
      clock: LAST_SECOND_OF_9,
    });
    const left = { ...who, studentId, clock: FIRST_SECOND_OF_11 };
    await expect(cancelTransfer(conn, left)).rejects.toThrow('student_left');
    await expect(changeClass(conn, { ...left, sectionId: b })).rejects.toThrow('student_left');
    await expect(editStudent(conn, { ...left, version: 1, fullName: 'X' })).rejects.toThrow(
      'student_left',
    );
  });

  it('STU-TC-077 a class change takes effect at midnight: old class until then, both seats held, undo until then', async () => {
    const { school, a, b, who, child, studentId } = await setUp(LAST_SECOND_OF_9);
    const change = { ...who, studentId, sectionId: b, startsOn: '2026-12-11' };
    await changeClass(conn, { ...change, clock: LAST_SECOND_OF_9 });
    await undoClassChange(conn, { ...who, studentId, clock: LAST_SECOND_OF_10 });
    expect(await placements(studentId)).toEqual([
      { section_id: a, roll_number: 1, starts_on: '2026-12-09', ends_before: null, held: 1 },
    ]);
    await changeClass(conn, { ...change, clock: LAST_SECOND_OF_10 });
    // The last second before: class A on the list, the seats in A and B both held.
    expect(await listed(school.id, LAST_SECOND_OF_10)).toEqual([[studentId, 'A']]);
    await expect(child(a, LAST_SECOND_OF_10)).rejects.toThrow('section_full');
    expect((await child(b, LAST_SECOND_OF_10)).roll).toBe(2);
    await expect(child(b, LAST_SECOND_OF_10)).rejects.toThrow('section_full');
    // The first second of the day: class B, the seat in A is free, and undo is too late.
    expect(await listed(school.id, FIRST_SECOND_OF_11)).toContainEqual([studentId, 'B']);
    await expect(
      undoClassChange(conn, { ...who, studentId, clock: FIRST_SECOND_OF_11 }),
    ).rejects.toThrow('nothing_to_undo');
    expect((await child(a, FIRST_SECOND_OF_11)).roll).toBe(1);
    expect((await placements(studentId)).map((p) => [p.section_id, p.ends_before, p.held])).toEqual(
      [
        [a, '2026-12-11', 0],
        [b, null, 1],
      ],
    );
  });

  it('STU-TC-078 "today" in a form is judged by the date of the school, not by the UTC date', async () => {
    const { who, b, studentId } = await setUp(FIRST_SECOND_OF_10);
    const request = { ...who, studentId, clock: FIRST_SECOND_OF_10 };
    // 18:30 UTC on the 9th is the 10th in the school: the 9th is in the past.
    await expect(
      changeClass(conn, { ...request, sectionId: b, startsOn: '2026-12-09' }),
    ).rejects.toThrow('date_in_past');
    await expect(confirmTransfer(conn, { ...request, lastDay: '2026-12-09' })).rejects.toThrow(
      'date_in_past',
    );
    // Registered today and moved today: only the new placement is kept.
    await changeClass(conn, { ...request, sectionId: b });
    expect((await placements(studentId)).map((p) => [p.section_id, p.starts_on])).toEqual([
      [b, '2026-12-10'],
    ]);
    // In New York the same instant is still the 9th.
    const newYork = await setUp(FIRST_SECOND_OF_10, 'America/New_York');
    expect((await placements(newYork.studentId))[0].starts_on).toBe('2026-12-09');
  });

  it('STU-TC-079 a draft is gone 90 days after its last change, also before the clean-up has run', async () => {
    const school = await f.school();
    const [[{ young, old }]] = await conn.query(
      `SELECT UTC_TIMESTAMP() - INTERVAL 89 DAY AS young, UTC_TIMESTAMP() - INTERVAL 90 DAY AS old`,
    );
    const save = async (lastChangedAt) =>
      saveDraft(conn, {
        schoolId: school.id,
        userId: school.userId,
        draftId: await f.draft(school, { last_changed_at: lastChangedAt }),
        version: 1,
        fullName: 'Saved Again',
      });
    expect(await save(young)).toBe(2);
    await expect(save(old)).rejects.toThrow('not_found');
  });

  it('STU-TC-080 a student of the next session has the admission date of its first day, and the number of its year', async () => {
    const school = await f.school({ time_zone: 'Asia/Kolkata' });
    const gradeId = await f.grade(school);
    const admit = async (academicSessionId, name) => {
      const sectionId = await f.section(school, gradeId, {
        name,
        academic_session_id: academicSessionId,
      });
      const { studentId } = await register(conn, {
        schoolId: school.id,
        userId: school.userId,
        sectionId,
        student: { fullName: 'Session Child', dateOfBirth: '2014-03-14' },
        guardians: [{ fullName: 'Session Parent', mobile: nextMobile() }],
        clock: FIRST_SECOND_OF_10,
      });
      const [student] = await rows(
        `SELECT s.admission_date, s.admission_number, e.starts_on FROM students s
         JOIN student_enrolments e ON e.student_id = s.id WHERE s.id = ?`,
        [studentId],
      );
      return [student.admission_date, student.admission_number, student.starts_on];
    };
    expect(await admit(school.sessionId, 'A')).toEqual([
      '2026-12-10',
      `${school.code}-2026-0001`,
      '2026-12-10',
    ]);
    expect(await admit(school.nextSessionId, 'B')).toEqual([
      '2027-04-01',
      `${school.code}-2027-0001`,
      '2026-12-10', // the seat is held from the registration day
    ]);
  });
});
