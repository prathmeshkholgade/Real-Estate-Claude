// The date rules of docs/modules/students/db.md ("How date rules take effect") around the school's
// midnight, in time zones that are not UTC. Nothing runs at midnight: only the clock changes between
// the steps. The rows are committed, so the test schools are deleted before and after.
// Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import {
  attachUpload,
  cancelTransfer,
  changeClass,
  confirmTransfer,
  dateInZone,
  editStudent,
  failOldImports,
  importRow,
  register,
  registerDraft,
  saveDraft,
  schoolToday,
  studentListQuery,
  undoClassChange,
} from '../../test/studentsProtocol.js';
import {
  connect,
  deleteTestSchools,
  makeFixtures,
  next,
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
  if (!conn) return;
  try {
    await conn.rollback();
    await deleteTestSchools(run);
  } finally {
    conn.destroy(); // also after a failure, or Jest never exits
  }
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
      student: { fullName: `Date Child ${next()}`, dateOfBirth: '2014-03-14' },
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
    const newcomer = await child(a, FIRST_SECOND_OF_11);
    expect(newcomer.roll).toBe(1);
    expect(await listed(school.id, FIRST_SECOND_OF_11)).toEqual([[newcomer.studentId, 'A']]);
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
        academicSessionId,
        sectionId,
        student: { fullName: `Session Child ${name}`, dateOfBirth: '2014-03-14' },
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

// India, and the sessions of the fixtures: 2026–2027 until 31 March 2027, then 2027–2028.
const LAST_SECOND_OF_SESSION = at('2027-03-31T18:29:59Z');
const FIRST_SECOND_AFTER_SESSION = at('2027-03-31T18:30:00Z');
const refusal = async (promise) => {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  return error?.name === 'Refused' ? error.code : (error?.message ?? 'done');
};

describe('students: the academic session of a registration, a class change and a transfer', () => {
  it('STU-TC-110 a student is registered into the current or the next session, never into another one or one that is over', async () => {
    const school = await f.school({ time_zone: 'Asia/Kolkata' });
    const gradeId = await f.grade(school);
    const aSession = (name, from, to) =>
      f.insert('academic_sessions', {
        school_id: school.id,
        name,
        starts_on: from,
        ends_on: to,
      });
    const past = await aSession('2025–2026', '2025-04-01', '2026-03-31');
    const later = await aSession('2028–2029', '2028-04-01', '2029-03-31');
    const other = await f.school();
    const sectionIn = (academicSessionId) =>
      f.section(school, gradeId, { academic_session_id: academicSessionId });
    const sections = {
      current: await sectionIn(school.sessionId),
      next: await sectionIn(school.nextSessionId),
      past: await sectionIn(past),
      later: await sectionIn(later),
    };
    const enter = (academicSessionId, sectionId, clock) =>
      refusal(
        register(conn, {
          schoolId: school.id,
          userId: school.userId,
          academicSessionId,
          sectionId,
          student: { fullName: `Session Child ${next()}`, dateOfBirth: '2014-03-14' },
          guardians: [{ fullName: 'Session Parent', mobile: nextMobile() }],
          clock,
        }),
      );
    const now = FIRST_SECOND_OF_10;
    // No session given: the current one. The section must be in the same session.
    expect(await enter(undefined, sections.current, now)).toBe('done');
    expect(await enter(undefined, sections.next, now)).toBe('choose_class_again');
    expect(await enter(school.sessionId, sections.current, now)).toBe('done');
    expect(await enter(school.sessionId, sections.next, now)).toBe('choose_class_again');
    expect(await enter(school.nextSessionId, sections.next, now)).toBe('done');
    expect(await enter(school.nextSessionId, sections.current, now)).toBe('choose_class_again');
    expect(await enter(past, sections.past, now)).toBe('session_not_open');
    expect(await enter(later, sections.later, now)).toBe('session_not_open');
    expect(await enter(other.sessionId, sections.current, now)).toBe('session_not_open');
    expect(await enter(undefined, 4000000000, now)).toBe('section_not_found');
    // STU-BR-88: over is over, although nobody has switched the current session yet.
    expect(await enter(undefined, sections.current, LAST_SECOND_OF_SESSION)).toBe('done');
    expect(await enter(undefined, sections.current, FIRST_SECOND_AFTER_SESSION)).toBe(
      'session_over',
    );
    expect(await enter(school.nextSessionId, sections.next, FIRST_SECOND_AFTER_SESSION)).toBe(
      'done',
    );
  });

  it('STU-TC-111 a draft whose section is not in its session must get a class again, and every field of it reaches the student and the parent', async () => {
    const school = await f.school({ time_zone: 'Asia/Kolkata' });
    const gradeId = await f.grade(school);
    const thisYear = await f.section(school, gradeId);
    const nextYear = await f.section(school, gradeId, {
      academic_session_id: school.nextSessionId,
    });
    const fields = {
      date_of_birth: '2014-03-14',
      gender: 'other',
      blood_group: 'AB-',
      nationality: 'NP',
      mother_tongue: 'marathi',
      previous_school: 'Old School',
    };
    const draft = async (sectionId, row = {}) => {
      const draftId = await f.draft(school, {
        ...fields,
        full_name: `Draft Child ${next()}`,
        grade_id: gradeId,
        section_id: sectionId,
        ...row,
      });
      await f.draftGuardian(school, draftId, {
        full_name: 'Typed Parent',
        relationship: 'grandfather',
        mobile: nextMobile(),
        email: 'typed@parents.example',
        occupation: 'Farmer',
        address: '12 Lake Road',
      });
      return draftId;
    };
    const send = (draftId) =>
      registerDraft(conn, {
        schoolId: school.id,
        userId: school.userId,
        draftId,
        clock: FIRST_SECOND_OF_10,
      });
    const { studentId } = await send(await draft(thisYear));
    const [student] = await rows('SELECT * FROM students WHERE id = ?', [studentId]);
    expect(student).toMatchObject(fields);
    const [parent] = await rows(
      `SELECT p.*, g.relationship, g.app_access_slot FROM parents p
       JOIN student_guardians g ON g.parent_id = p.id WHERE g.student_id = ?`,
      [studentId],
    );
    expect(parent).toMatchObject({
      full_name: 'Typed Parent',
      email: 'typed@parents.example',
      occupation: 'Farmer',
      address: '12 Lake Road',
      relationship: 'grandfather',
      app_access_slot: 1,
    });

    const chosen = await send(await draft(nextYear, { academic_session_id: school.nextSessionId }));
    expect(chosen.admissionNumber).toBe(`${school.code}-2027-0001`);
    expect(await refusal(send(await draft(nextYear)))).toBe('choose_class_again');
    // The school goes on to the next year: the section of an old draft is in a past session now.
    const old = await draft(thisYear);
    await run('UPDATE academic_sessions SET is_current = 0 WHERE id = ?', [school.sessionId]);
    await run('UPDATE academic_sessions SET is_current = 1 WHERE id = ?', [school.nextSessionId]);
    expect(await refusal(send(old))).toBe('choose_class_again');
    expect(await rows('SELECT id FROM student_drafts WHERE id = ?', [old])).toHaveLength(1);
  });

  it('STU-TC-112 a typed address is saved only on the first guardian, and only where there is none', async () => {
    const { school, b, who } = await setUp(FIRST_SECOND_OF_10);
    const without = () => f.parent(school, { address: null });
    const [first, second, known] = [
      await without(),
      await without(),
      await f.parent(school, { address: 'Old Road' }),
    ];
    const enter = (guardians) =>
      register(conn, {
        ...who,
        sectionId: b,
        student: { fullName: `Address Child ${next()}`, dateOfBirth: '2014-03-14' },
        guardians,
        clock: FIRST_SECOND_OF_10,
      });
    await enter([
      { parentId: first, address: 'New Road' },
      { parentId: second, address: 'Not For Here' },
    ]);
    await enter([{ parentId: known, address: 'New Road' }]);
    const addresses = await rows('SELECT address FROM parents WHERE id IN (?) ORDER BY id', [
      [first, second, known],
    ]);
    expect(addresses.map((p) => p.address)).toEqual(['New Road', null, 'Old Road']);
    // The first guardian needs a mobile (STU-BR-22).
    const silent = await f.parent(school, { mobile: null });
    expect(await refusal(enter([{ parentId: silent }]))).toBe('mobile_needed');
  });

  it('STU-TC-113 a class change is dated up to the last day of the session, and not possible once it is over', async () => {
    const { who, b, studentId } = await setUp(FIRST_SECOND_OF_10);
    const change = (startsOn, clock) =>
      refusal(changeClass(conn, { ...who, studentId, sectionId: b, startsOn, clock }));
    expect(await change('2027-04-01', FIRST_SECOND_OF_10)).toBe('after_session');
    expect(await change('2027-03-31', FIRST_SECOND_OF_10)).toBe('done');
    const late = await setUp(FIRST_SECOND_OF_10);
    const today = { ...late.who, studentId: late.studentId, sectionId: late.b };
    expect(await refusal(changeClass(conn, { ...today, clock: FIRST_SECOND_AFTER_SESSION }))).toBe(
      'after_session',
    );
    expect(await refusal(changeClass(conn, { ...today, clock: LAST_SECOND_OF_SESSION }))).toBe(
      'done',
    );
  });

  it('STU-TC-114 the last day of a transfer is in the session, or today when the session is over', async () => {
    const { who, studentId } = await setUp(FIRST_SECOND_OF_10);
    const leave = (lastDay, clock) =>
      refusal(confirmTransfer(conn, { ...who, studentId, lastDay, issueTc: true, clock }));
    expect(await leave('2027-04-01', FIRST_SECOND_OF_10)).toBe('after_session');
    expect(await leave('2027-03-31', FIRST_SECOND_OF_10)).toBe('done');
    await cancelTransfer(conn, { ...who, studentId, clock: FIRST_SECOND_OF_10 });
    expect(await leave('2027-03-31', FIRST_SECOND_AFTER_SESSION)).toBe('date_in_past');
    expect(await leave('2027-04-02', FIRST_SECOND_AFTER_SESSION)).toBe('after_session');
    expect(await leave('2027-04-01', FIRST_SECOND_AFTER_SESSION)).toBe('done');
    expect(
      await rows('SELECT tc_number FROM student_transfers WHERE student_id = ? ORDER BY id', [
        studentId,
      ]),
    ).toEqual([{ tc_number: 'TC-2027-0001' }, { tc_number: 'TC-2027-0002' }]);
  });

  it('STU-TC-115 a transfer whose last day ends while it waits for its number is refused, and takes no number', async () => {
    const { school, who, studentId } = await setUp(LAST_SECOND_OF_9);
    // The counter row exists: without it the whole request is repeated, and reads today again anyway.
    await f.counter(school, { counter: 'transfer_certificate', last_number: 0 });
    let asked = 0;
    // The first look at the clock is before midnight, every later one after it.
    const clock = () => {
      asked += 1;
      return asked === 1 ? LAST_SECOND_OF_10() : FIRST_SECOND_OF_11();
    };
    const transfer = { ...who, studentId, lastDay: '2026-12-10', issueTc: true };
    expect(await refusal(confirmTransfer(conn, { ...transfer, clock }))).toBe('date_in_past');
    expect(asked).toBe(2);
    expect(
      await rows('SELECT id FROM student_transfers WHERE student_id = ?', [studentId]),
    ).toEqual([]);
    const { tcNumber } = await confirmTransfer(conn, { ...transfer, clock: LAST_SECOND_OF_10 });
    expect(tcNumber).toBe('TC-2026-0001');
    expect(
      await rows(
        "SELECT last_number FROM school_counters WHERE school_id = ? AND counter = 'transfer_certificate'",
        [school.id],
      ),
    ).toEqual([{ last_number: 1 }]);
  });

  it('STU-TC-116 a promotion into the next session is never deleted or moved by a class change or its undo', async () => {
    const { school, a, b, who, studentId } = await setUp(FIRST_SECOND_OF_10);
    const [{ gradeId }] = await rows('SELECT grade_id AS gradeId FROM sections WHERE id = ?', [a]);
    const nextYear = await f.section(school, gradeId, {
      academic_session_id: school.nextSessionId,
    });
    // As the promotion of a later module will write it: today's placement ends, the next one waits.
    await run("UPDATE student_enrolments SET ends_before = '2027-04-01' WHERE student_id = ?", [
      studentId,
    ]);
    await f.enrolment(school, studentId, nextYear, { roll_number: 7, starts_on: '2027-04-01' });
    const line = async () =>
      (await placements(studentId)).map((p) => [p.section_id, p.starts_on, p.ends_before]);
    const promotion = [nextYear, '2027-04-01', null];
    const request = { ...who, studentId, clock: LAST_SECOND_OF_10 };

    expect(await refusal(undoClassChange(conn, request))).toBe('nothing_to_undo');
    await changeClass(conn, { ...request, sectionId: b, startsOn: '2027-01-15' });
    expect(await line()).toEqual([
      [a, '2026-12-10', '2027-01-15'],
      [b, '2027-01-15', '2027-04-01'],
      promotion,
    ]);
    // Another date replaces the waiting change, not the promotion.
    await changeClass(conn, { ...request, sectionId: b, startsOn: '2027-02-01' });
    expect(await line()).toEqual([
      [a, '2026-12-10', '2027-02-01'],
      [b, '2027-02-01', '2027-04-01'],
      promotion,
    ]);
    await undoClassChange(conn, request);
    expect(await line()).toEqual([[a, '2026-12-10', '2027-04-01'], promotion]);
    // Today, and the day after: the placement of today is replaced or ended, the promotion stays.
    await changeClass(conn, { ...request, sectionId: b, clock: FIRST_SECOND_OF_11 });
    expect(await line()).toEqual([
      [a, '2026-12-10', '2026-12-11'],
      [b, '2026-12-11', '2027-04-01'],
      promotion,
    ]);
    expect(await refusal(changeClass(conn, { ...request, sectionId: nextYear }))).toBe(
      'other_session',
    );
    // In the new year the student is in the new class, and can change class there.
    expect(await listed(school.id, FIRST_SECOND_AFTER_SESSION)).toEqual([[studentId, 'A']]);
    const other = await f.section(school, gradeId, {
      name: 'C',
      academic_session_id: school.nextSessionId,
    });
    await changeClass(conn, { ...request, sectionId: other, clock: FIRST_SECOND_AFTER_SESSION });
    expect((await line()).at(-1)).toEqual([other, '2027-04-01', null]);
  });

  it('STU-TC-117 a class teacher sees the own section of the current session only, also around the change of the year', async () => {
    const { school, a, who, studentId } = await setUp(FIRST_SECOND_OF_10);
    const teacherOf = async (sectionId) =>
      (await rows('SELECT class_teacher_user_id AS id FROM sections WHERE id = ?', [sectionId]))[0]
        .id;
    const [{ gradeId }] = await rows('SELECT grade_id AS gradeId FROM sections WHERE id = ?', [a]);
    const nextYear = await f.section(school, gradeId, {
      academic_session_id: school.nextSessionId,
    });
    // Registered for next year: on the list of the office from the registration day on.
    const early = await register(conn, {
      ...who,
      academicSessionId: school.nextSessionId,
      sectionId: nextYear,
      student: { fullName: 'Early Child', dateOfBirth: '2014-03-14' },
      guardians: [{ fullName: 'Early Parent', mobile: nextMobile() }],
      clock: FIRST_SECOND_OF_10,
    });
    const seen = async (teacherId) => {
      const { sql, params } = studentListQuery({
        schoolId: school.id,
        today: '2026-12-10',
        teacherId,
      });
      return (await rows(sql, params)).map((r) => r.id);
    };
    expect((await seen(undefined)).sort((x, y) => x - y)).toEqual([studentId, early.studentId]);
    expect(await seen(await teacherOf(a))).toEqual([studentId]);
    expect(await seen(await teacherOf(nextYear))).toEqual([]);
    expect(await seen(school.userId)).toEqual([]); // a teacher without a section
    await run('UPDATE academic_sessions SET is_current = 0 WHERE id = ?', [school.sessionId]);
    await run('UPDATE academic_sessions SET is_current = 1 WHERE id = ?', [school.nextSessionId]);
    expect(await seen(await teacherOf(a))).toEqual([]);
    expect(await seen(await teacherOf(nextYear))).toEqual([early.studentId]);
  });

  it('STU-TC-118 a file can be attached to a student until the end of the last day, not after it', async () => {
    const { school, who, studentId } = await setUp(LAST_SECOND_OF_9);
    await confirmTransfer(conn, {
      ...who,
      studentId,
      lastDay: '2026-12-10',
      clock: LAST_SECOND_OF_9,
    });
    const attach = async (clock) => {
      const documentId = await f.document(school, { uploaded_by_user_id: school.userId });
      return refusal(attachUpload(conn, { ...who, documentId, studentId, clock }));
    };
    expect(await attach(FIRST_SECOND_OF_11)).toBe('student_left');
    expect(await attach(LAST_SECOND_OF_10)).toBe('done');
  });
});

describe('students: names and imports in the protocol', () => {
  const imported = { dateOfBirth: '2014-03-14' };

  it('STU-TC-119 a name is stored clean, whatever white space was typed, and a name that cannot be is refused', async () => {
    const { b, who } = await setUp(FIRST_SECOND_OF_10);
    const enter = (fullName, parentName = 'A Parent') =>
      register(conn, {
        ...who,
        sectionId: b,
        student: { fullName, dateOfBirth: '2014-03-14' },
        guardians: [{ fullName: parentName, mobile: nextMobile() }],
        clock: FIRST_SECOND_OF_10,
      });
    const { studentId } = await enter('\tTyped\u00A0\r\nName\u200B ', 'A\tParent\uFEFF');
    const [saved] = await rows(
      `SELECT s.full_name AS child, p.full_name AS parent FROM students s
       JOIN student_guardians g ON g.student_id = s.id JOIN parents p ON p.id = g.parent_id
       WHERE s.id = ?`,
      [studentId],
    );
    expect(saved).toEqual({ child: 'Typed Name', parent: 'A Parent' });
    expect(await refusal(enter('Typed\u2003Name'))).toBe('possible_duplicate');
    expect(await refusal(enter('Bell\u0007'))).toBe('name_not_valid');
    expect(await refusal(enter('\u202EeltiT'))).toBe('name_not_valid');
    expect(await refusal(enter(' \u200B\n'))).toBe('name_not_valid');
  });

  it('STU-TC-120 an error of an import names the line of the file, and a missing section, a full one or a bad name is an error of that row only', async () => {
    const { school, a, b, who } = await setUp(FIRST_SECOND_OF_10);
    const [{ gradeId }] = await rows('SELECT grade_id AS gradeId FROM sections WHERE id = ?', [a]);
    const nextYear = await f.section(school, gradeId, {
      academic_session_id: school.nextSessionId,
    });
    const importId = await f.import(school, {
      status: 'importing',
      total_rows: 6,
      created_by_user_id: who.userId,
    });
    const row = (rowNumber, sectionId, fullName, guardian = {}) =>
      importRow(conn, {
        importId,
        rowNumber,
        sectionId,
        student: { ...imported, fullName },
        guardian: { fullName: 'Import Parent', mobile: nextMobile(), ...guardian },
        clock: FIRST_SECOND_OF_10,
      });
    expect((await row(1, b, ' Good\tChild ')).roll).toBe(1); // line 2, under the headers
    expect(await row(2, 4000000000, 'No Section')).toEqual({ error: 'section_not_found' });
    expect(await row(3, a, 'Full Section')).toEqual({ error: 'section_full' });
    expect(await row(4, nextYear, 'Other Year')).toEqual({ error: 'choose_class_again' });
    expect(await row(5, b, 'Good Name', { fullName: 'Bad\u0000' })).toEqual({
      error: 'name_not_valid',
    });
    expect((await row(6, b, 'Last Child')).roll).toBe(2);
    expect(
      await rows(
        `SELECT row_in_file AS line, column_name AS col FROM student_import_errors
         WHERE import_id = ? ORDER BY row_in_file`,
        [importId],
      ),
    ).toEqual([
      { line: 3, col: 'section' },
      { line: 4, col: 'section' },
      { line: 5, col: 'section' },
      { line: 6, col: 'parent_name' },
    ]);
    const [job] = await rows(
      'SELECT processed_rows AS done, imported_rows AS imported FROM student_imports WHERE id = ?',
      [importId],
    );
    expect(job).toEqual({ done: 6, imported: 2 });
    // Of the refused rows not even the parent is left.
    const [{ n }] = await rows(
      "SELECT COUNT(*) AS n FROM parents WHERE school_id = ? AND full_name = 'Import Parent'",
      [school.id],
    );
    expect(Number(n)).toBe(2);
  });

  it('STU-TC-121 24 hours after the upload an import is over: no row more, also before the clean-up, and then it counts as failed', async () => {
    const { school, b, who } = await setUp(FIRST_SECOND_OF_10);
    const [[{ young, old }]] = await run(
      `SELECT UTC_TIMESTAMP() - INTERVAL 1439 MINUTE AS young,
              UTC_TIMESTAMP() - INTERVAL 1441 MINUTE AS old`,
    );
    const job = (status, createdAt, row = {}) =>
      f.import(school, {
        status,
        total_rows: 5,
        created_by_user_id: who.userId,
        created_at: createdAt,
        ...row,
      });
    const keyOf = (digit) => `${String(digit).repeat(8)}-1111-4111-8111-111111111111`;
    const open = {
      importing: await job('importing', old, {
        storage_key: keyOf(1),
        processed_rows: 1,
        imported_rows: 1,
        claimed_until: young,
      }),
      checked: await job('checked', old, { storage_key: keyOf(2) }),
      checking: await job('checking', old, { storage_key: keyOf(3) }),
    };
    const inTime = await job('importing', young, { storage_key: keyOf(4) });
    // Checked a moment ago, but uploaded a day ago: the upload counts.
    const finished = await job('finished', old, { finished_at: old });
    const send = (importId, rowNumber) =>
      importRow(conn, {
        importId,
        rowNumber,
        sectionId: b,
        student: { ...imported, fullName: `Late Child ${next()}` },
        guardian: { fullName: 'Late Parent', mobile: nextMobile() },
        clock: FIRST_SECOND_OF_10,
      });
    expect(await refusal(send(open.importing, 2))).toBe('import_over');
    expect((await send(inTime, 1)).roll).toBe(1);

    const keys = await failOldImports(conn);
    expect(keys).toEqual(expect.arrayContaining([keyOf(1), keyOf(2), keyOf(3)]));
    expect(keys).not.toContain(keyOf(4));
    const states = async () =>
      rows(
        `SELECT id, status, storage_key IS NULL AS noFile, claimed_until,
                finished_at = created_at + INTERVAL 24 HOUR AS dayAfterUpload
         FROM student_imports WHERE school_id = ? ORDER BY id`,
        [school.id],
      );
    const failed = { status: 'failed', noFile: 1, claimed_until: null, dayAfterUpload: 1 };
    const after = await states();
    expect(after.filter((j) => Object.values(open).includes(j.id))).toEqual(
      Object.values(open).map((id) => ({ id, ...failed })),
    );
    expect(after.find((j) => j.id === inTime).status).toBe('importing');
    expect(after.find((j) => j.id === finished).status).toBe('finished');
    // The students already imported stay, the counts too, and a second run changes nothing.
    const [counts] = await rows(
      'SELECT processed_rows AS done, imported_rows AS imported FROM student_imports WHERE id = ?',
      [open.importing],
    );
    expect(counts).toEqual({ done: 1, imported: 1 });
    expect(await failOldImports(conn)).toEqual([]);
    expect(await states()).toEqual(after);
    expect(await refusal(send(open.importing, 2))).toBe('import_not_found');
  });
});
