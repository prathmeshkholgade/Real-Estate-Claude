// Requests at the same moment, on real separate MySQL connections that are started together. They run
// the documented protocol (docs/modules/students/db.md, in test/studentsProtocol.js), and once no
// protocol at all, to show what the database refuses by itself. Every race is repeated, because one
// run can miss the timing. Set TEST_REPORT=1 to print the numbers. The rows are committed, so the test
// schools are deleted before and after. Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import {
  attachUpload,
  cancelTransfer,
  changeClass,
  confirmTransfer,
  editStudent,
  giveNumber,
  importRow,
  inTransaction,
  makePrimaryContact,
  Refused,
  register,
  registerDraft,
  retryStats,
  saveDraft,
  undoClassChange,
} from '../../test/studentsProtocol.js';
import {
  connect,
  deleteTestSchools,
  makeFixtures,
  nextMobile,
} from '../../test/studentsFixtures.js';

const PEOPLE = 10;
const ROUNDS = 20;
const TIMEOUT = 300_000;

let admin;
let f;
let people;
beforeAll(async () => {
  admin = await connect();
  await deleteTestSchools((sql, params) => admin.query(sql, params));
  await admin.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
  await admin.query('SET autocommit = 0');
  f = makeFixtures((sql, params) => admin.query(sql, params));
  people = await Promise.all(Array.from({ length: PEOPLE }, connect));
  // Ten connections of the server, not one shared ten times.
  const ids = await Promise.all(
    people.map(async (c) => (await c.query('SELECT CONNECTION_ID() id'))[0][0].id),
  );
  expect(new Set(ids).size).toBe(PEOPLE);
}, TIMEOUT);
afterAll(async () => {
  await deleteTestSchools((sql, params) => admin.query(sql, params));
  await commitSetUp();
  await Promise.all([admin, ...people].map((c) => c.end()));
}, TIMEOUT);

// The set-up is written in one open transaction (much faster) and committed before a race starts.
const commitSetUp = () => admin.commit();

const rows = async (sql, params) => (await admin.query(sql, params))[0];
const report = (text) => {
  if (process.env.TEST_REPORT) process.stdout.write(`[report] ${text}\n`);
};

// Starts every action in the same tick, each on its own connection, and waits for all of them.
// A refusal is a result. Anything else (a deadlock after the retry, a raw MySQL error) fails the test.
const together = async (actions) => {
  await commitSetUp();
  return Promise.all(
    actions.map(async (action, i) => {
      try {
        return { ok: await action(people[i]) };
      } catch (error) {
        if (error instanceof Refused) return { refused: error.code, details: error.details };
        throw error;
      }
    }),
  );
};
const succeeded = (results) => results.filter((r) => !r.refused);
const refusals = (results) => results.flatMap((r) => (r.refused ? [r.refused] : [])).sort();

const aSchool = async (row) => {
  const school = await f.school(row);
  return { ...school, gradeId: await f.grade(school) };
};
const section = (school, name, capacity) => f.section(school, school.gradeId, { name, capacity });
// A complete registered student, written directly.
const enrolled = async (school, sectionId, roll, row) => {
  const studentId = await f.student(school);
  const guardianId = await f.guardian(school, studentId, await f.parent(school), {
    app_access_slot: 1,
  });
  await f.enrolment(school, studentId, sectionId, { roll_number: roll, ...row });
  return { studentId, guardianId };
};
const newChild = (i, mobile = nextMobile()) => ({
  student: { fullName: `Race Child ${i}`, dateOfBirth: '2014-03-14' },
  guardians: [{ fullName: `Race Parent ${i}`, mobile, address: '12 Lake Road' }],
});
const count = async (table, school) =>
  Number((await rows(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id = ?`, [school.id]))[0].n);
const counts = async (school) => ({
  students: await count('students', school),
  parents: await count('parents', school),
  guardians: await count('student_guardians', school),
  placements: await count('student_enrolments', school),
});

// What must be true in a school whatever happened before.
const expectSound = async (school) => {
  const overfilled = await rows(
    `SELECT s.id FROM sections s JOIN student_enrolments e
       ON e.section_id = s.id AND e.is_seat_held = 1
     WHERE s.school_id = ? GROUP BY s.id, s.capacity HAVING COUNT(*) > s.capacity`,
    [school.id],
  );
  expect(overfilled).toEqual([]);
  const placements = await rows(
    `SELECT student_id, starts_on, ends_before FROM student_enrolments
     WHERE school_id = ? ORDER BY student_id, starts_on`,
    [school.id],
  );
  const byStudent = Map.groupBy
    ? Map.groupBy(placements, (p) => p.student_id)
    : placements.reduce(
        (map, p) => map.set(p.student_id, [...(map.get(p.student_id) ?? []), p]),
        new Map(),
      );
  expect(byStudent.size).toBe(await count('students', school));
  for (const line of byStudent.values()) {
    // One unbroken line: each placement ends where the next one starts, and the last one is open.
    expect(line.map((p) => p.ends_before)).toEqual([
      ...line.slice(1).map((p) => p.starts_on),
      null,
    ]);
  }
};

describe('students: ten people register into a section with 3 free seats', () => {
  // Capacity 5 with roll numbers 2 and 4 taken: the lowest free numbers are 1, 3 and 5.
  const nearlyFull = async () => {
    const school = await aSchool();
    const sectionId = await section(school, 'A', 5);
    await enrolled(school, sectionId, 2);
    await enrolled(school, sectionId, 4);
    return { school, sectionId };
  };

  it(
    `STU-TC-057 with the documented protocol: 3 students, 7 clean refusals, nothing left behind (${ROUNDS} rounds)`,
    async () => {
      retryStats.retries = 0;
      const started = Date.now();
      for (let round = 0; round < ROUNDS; round += 1) {
        const { school, sectionId } = await nearlyFull();
        const results = await together(
          people.map(
            (_, i) => (conn) =>
              register(conn, {
                schoolId: school.id,
                userId: school.userId,
                sectionId,
                ...newChild(i),
              }),
          ),
        );
        expect(refusals(results)).toEqual(Array(7).fill('section_full'));
        const made = succeeded(results).map((r) => r.ok);
        expect(made.map((m) => m.roll).sort()).toEqual([1, 3, 5]);
        expect(made.map((m) => m.admissionNumber).sort()).toEqual(
          ['0001', '0002', '0003'].map((n) => `${school.code}-2026-${n}`),
        );
        // 2 students were there before. Of the 7 refused ones no student, parent, guardian, placement
        // or number is left.
        expect(await counts(school)).toEqual({
          students: 5,
          parents: 5,
          guardians: 5,
          placements: 5,
        });
        expect(
          await rows('SELECT counter, year, last_number FROM school_counters WHERE school_id = ?', [
            school.id,
          ]),
        ).toEqual([{ counter: 'admission', year: 2026, last_number: 3 }]);
        await expectSound(school);
      }
      report(
        `10 people, 3 seats, with protocol: ${ROUNDS} rounds, each 3 registered (rolls 1, 3, 5) and ` +
          `7 refused; transactions repeated ${retryStats.retries}; ${Date.now() - started} ms`,
      );
    },
    TIMEOUT,
  );

  // No lock, no transaction, no check: only what MySQL itself refuses.
  const bareInserts = async (school, sectionId, rollsOf) => {
    const students = [];
    for (let i = 0; i < PEOPLE; i += 1) students.push(await f.student(school));
    const errors = [];
    await commitSetUp();
    await Promise.all(
      people.map(async (conn, i) => {
        for (const roll of rollsOf(i)) {
          try {
            await conn.query(
              `INSERT INTO student_enrolments (school_id, student_id, section_id, roll_number, starts_on)
               VALUES (?, ?, ?, ?, '2026-12-03')`,
              [school.id, students[i], sectionId, roll],
            );
            return;
          } catch (error) {
            errors.push(error.sqlMessage);
          }
        }
      }),
    );
    const held = await rows(
      `SELECT roll_number AS roll FROM student_enrolments
       WHERE section_id = ? AND is_seat_held = 1 ORDER BY roll_number`,
      [sectionId],
    );
    return { held: held.map((r) => r.roll), errors };
  };
  const refusedByDb = /held_roll_number|trg_student_enrolments_capacity|Deadlock found/;

  it(
    `STU-TC-058 without any lock or check, each with a roll number of their own: never more than 3 (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { school, sectionId } = await nearlyFull();
        const { held, errors } = await bareInserts(school, sectionId, (i) => [i + 1]);
        expect(held).toEqual([1, 2, 3, 4, 5]);
        expect(errors).toHaveLength(7);
        for (const message of errors) expect(message).toMatch(refusedByDb);
      }
      report(
        `10 people, 3 seats, no lock, own roll numbers: ${ROUNDS} rounds, always 3 seats given`,
      );
    },
    TIMEOUT,
  );

  it(
    `STU-TC-059 without any lock or check, all with the same roll number: exactly one (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { school, sectionId } = await nearlyFull();
        const { held, errors } = await bareInserts(school, sectionId, () => [3]);
        expect(held).toEqual([2, 3, 4]);
        expect(errors).toHaveLength(9);
        for (const message of errors) expect(message).toMatch(refusedByDb);
      }
      report(
        `10 people, 3 seats, no lock, same roll number: ${ROUNDS} rounds, always 1 seat given`,
      );
    },
    TIMEOUT,
  );

  it(
    `STU-TC-060 without any lock or check, each trying every number from 1 to 70 until one works: never more than 3 (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { school, sectionId } = await nearlyFull();
        const everyNumber = Array.from({ length: 70 }, (_, i) => i + 1);
        const { held } = await bareInserts(school, sectionId, () => everyNumber);
        expect(held.length).toBeLessThanOrEqual(5);
        expect(held.every((roll) => roll <= 5)).toBe(true);
      }
      report(
        `10 people, 3 seats, no lock, trying 1 to 70: ${ROUNDS} rounds, never more than 3 given`,
      );
    },
    TIMEOUT,
  );
});

describe('students: two people, one record', () => {
  it(
    `STU-TC-061 two people register the same draft: one student (${ROUNDS} rounds)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      for (let round = 1; round <= ROUNDS; round += 1) {
        const draftId = await f.draft(school, {
          date_of_birth: '2014-03-14',
          gender: 'male',
          nationality: 'IN',
          grade_id: school.gradeId,
          section_id: sectionId,
          originals_verified: 1,
        });
        await f.draftGuardian(school, draftId, {
          full_name: 'Draft Parent',
          relationship: 'mother',
          mobile: nextMobile(),
        });
        await f.document(school, { draft_id: draftId });
        const request = { schoolId: school.id, userId: school.userId, draftId, version: 1 };
        const results = await together([
          (conn) => registerDraft(conn, request),
          (conn) => registerDraft(conn, request),
        ]);
        expect(refusals(results)).toEqual(['not_found']);
        const { studentId } = succeeded(results)[0].ok;
        expect((await counts(school)).students).toBe(round);
        expect(await count('parents', school)).toBe(round);
        expect(await count('student_drafts', school)).toBe(0);
        // The tick of step 4 verified the document, and the person is recorded (STU-BR-53, 85).
        expect(
          await rows(
            `SELECT draft_id, verified_at IS NOT NULL AS verified, verified_by_user_id AS who
             FROM student_documents WHERE student_id = ?`,
            [studentId],
          ),
        ).toEqual([{ draft_id: null, verified: 1, who: school.userId }]);
      }
      await expectSound(school);
    },
    TIMEOUT,
  );

  it(
    `STU-TC-062 a draft is registered while someone saves or deletes it: one of them wins (${ROUNDS} rounds)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      const won = { save: 0, register: 0 };
      for (let round = 0; round < ROUNDS; round += 1) {
        const draftId = await f.draft(school, {
          date_of_birth: '2014-03-14',
          gender: 'male',
          grade_id: school.gradeId,
          section_id: sectionId,
        });
        await f.draftGuardian(school, draftId, { full_name: 'A Parent', mobile: nextMobile() });
        const request = { schoolId: school.id, userId: school.userId, draftId, version: 1 };
        const before = await count('students', school);
        // One of them starts a moment later, in turn, so that each gets there first sometimes.
        const pause = (who) =>
          new Promise((resolve) => setTimeout(resolve, round % 2 === who ? 3 : 0));
        const [saved, registered] = await together([
          async (conn) => {
            await pause(0);
            return saveDraft(conn, { ...request, fullName: 'Corrected Name' });
          },
          async (conn) => {
            await pause(1);
            return registerDraft(conn, request);
          },
        ]);
        const after = await count('students', school);
        if (registered.refused) {
          expect([saved.refused, registered.refused, after]).toEqual([
            undefined,
            'record_changed',
            before,
          ]);
          won.save += 1;
        } else {
          expect([saved.refused, after]).toEqual(['not_found', before + 1]);
          won.register += 1;
        }
      }
      report(
        `save against register of one draft: save won ${won.save}, register won ${won.register}`,
      );
    },
    TIMEOUT,
  );

  it(
    `STU-TC-063 ten saves with the same version: one wins, for a draft, a student and the guardians (${ROUNDS} rounds)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      for (let round = 1; round <= ROUNDS; round += 1) {
        const who = { schoolId: school.id, userId: school.userId };
        const draftId = await f.draft(school);
        const { studentId } = await enrolled(school, sectionId, round);
        const others = [];
        for (let i = 0; i < PEOPLE; i += 1) {
          others.push(await f.guardian(school, studentId, await f.parent(school)));
        }
        const races = {
          draft: (conn, i) =>
            saveDraft(conn, { ...who, draftId, version: 1, fullName: `Name by ${i}` }),
          student: (conn, i) =>
            editStudent(conn, { ...who, studentId, version: 1, fullName: `Name by ${i}` }),
          guardians: (conn, i) =>
            makePrimaryContact(conn, {
              ...who,
              studentId,
              guardiansVersion: 1,
              guardianId: others[i],
            }),
        };
        const winners = {};
        for (const [what, save] of Object.entries(races)) {
          const results = await together(people.map((_, i) => (conn) => save(conn, i)));
          expect(refusals(results)).toEqual(Array(PEOPLE - 1).fill('record_changed'));
          winners[what] = results.findIndex((r) => !r.refused);
        }
        const [draft] = await rows('SELECT * FROM student_drafts WHERE id = ?', [draftId]);
        expect([draft.full_name, draft.version]).toEqual([`Name by ${winners.draft}`, 2]);
        const [student] = await rows('SELECT * FROM students WHERE id = ?', [studentId]);
        // The two numbers are separate: an edit and a guardian change never refuse each other.
        expect([student.full_name, student.version, student.guardians_version]).toEqual([
          `Name by ${winners.student}`,
          2,
          2,
        ]);
        const slots = await rows(
          `SELECT id, app_access_slot AS slot, last_changed_by_user_id AS who FROM student_guardians
           WHERE student_id = ? AND app_access_slot IS NOT NULL ORDER BY app_access_slot`,
          [studentId],
        );
        expect(slots.map((s) => [s.slot, s.who])).toEqual([
          [1, school.userId],
          [2, school.userId],
        ]);
        expect(slots[0].id).toBe(others[winners.guardians]);
      }
    },
    TIMEOUT,
  );

  it('STU-TC-064 the primary contact changes as in STU-BR-27, and the same version cannot be used again', async () => {
    const school = await aSchool();
    const { studentId, guardianId: first } = await enrolled(
      school,
      await section(school, 'A', 5),
      1,
    );
    const second = await f.guardian(school, studentId, await f.parent(school), {
      app_access_slot: 2,
    });
    const third = await f.guardian(school, studentId, await f.parent(school));
    const change = (guardianId, guardiansVersion) =>
      makePrimaryContact(people[0], {
        schoolId: school.id,
        userId: school.userId,
        studentId,
        guardianId,
        guardiansVersion,
      });
    const slots = async () =>
      Object.fromEntries(
        (
          await rows(
            'SELECT id, app_access_slot AS s FROM student_guardians WHERE student_id = ?',
            [studentId],
          )
        ).map((r) => [r.id, r.s]),
      );
    await commitSetUp();
    await change(third, 1); // the previous one keeps app access, the other one loses it
    expect(await slots()).toEqual({ [first]: 2, [second]: null, [third]: 1 });
    await expect(change(second, 1)).rejects.toThrow('record_changed');
    await change(first, 2); // the two with app access swap
    expect(await slots()).toEqual({ [first]: 1, [second]: null, [third]: 2 });
  });

  it(
    `STU-TC-065 ten registrations with the same new parent mobile: one student, 9 times the parent's name (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const school = await aSchool();
        const sectionId = await section(school, 'A', 40);
        const mobile = nextMobile();
        const results = await together(
          people.map(
            (_, i) => (conn) =>
              register(conn, {
                schoolId: school.id,
                userId: school.userId,
                sectionId,
                ...newChild(i, mobile),
              }),
          ),
        );
        expect(refusals(results)).toEqual(Array(9).fill('mobile_in_use'));
        const [parent] = await rows('SELECT full_name FROM parents WHERE school_id = ?', [
          school.id,
        ]);
        for (const r of results.filter((one) => one.refused)) {
          expect(r.details).toEqual({ parentName: parent.full_name });
        }
        expect(await counts(school)).toEqual({
          students: 1,
          parents: 1,
          guardians: 1,
          placements: 1,
        });
      }
    },
    TIMEOUT,
  );
});

describe('students: class changes and transfers at the same moment', () => {
  it(
    `STU-TC-066 two class changes of one student, today or later: one line of placements, one new seat (${ROUNDS} rounds each)`,
    async () => {
      for (const startsOn of [undefined, '2030-01-15']) {
        for (let round = 0; round < ROUNDS; round += 1) {
          const school = await aSchool();
          const from = await section(school, 'A', 5);
          const targets = [await section(school, 'B', 5), await section(school, 'C', 5)];
          const { studentId } = await enrolled(school, from, 1);
          const results = await together(
            targets.map(
              (sectionId) => (conn) =>
                changeClass(conn, {
                  schoolId: school.id,
                  userId: school.userId,
                  studentId,
                  sectionId,
                  startsOn,
                }),
            ),
          );
          expect(refusals(results)).toEqual([]); // the later one replaces the earlier one
          const placements = await rows(
            `SELECT section_id, placed_by_user_id AS who FROM student_enrolments
             WHERE student_id = ? ORDER BY starts_on`,
            [studentId],
          );
          expect(placements).toHaveLength(2);
          expect(placements[0].section_id).toBe(from);
          expect(targets).toContain(placements[1].section_id);
          expect(placements[1].who).toBe(school.userId);
          await expectSound(school);
        }
      }
    },
    TIMEOUT,
  );

  it(
    `STU-TC-067 students change between two sections in both directions at once: no deadlock is left (${ROUNDS} rounds)`,
    async () => {
      retryStats.retries = 0;
      for (let round = 0; round < ROUNDS; round += 1) {
        const school = await aSchool();
        const sections = [await section(school, 'A', 20), await section(school, 'B', 20)];
        const moves = [];
        for (let i = 0; i < PEOPLE; i += 1) {
          const { studentId } = await enrolled(school, sections[i % 2], i + 1);
          moves.push((conn) =>
            changeClass(conn, {
              schoolId: school.id,
              userId: school.userId,
              studentId,
              sectionId: sections[(i + 1) % 2],
              startsOn: '2030-01-15',
            }),
          );
        }
        expect(refusals(await together(moves))).toEqual([]);
        await expectSound(school);
      }
      report(`class changes in both directions: ${ROUNDS} rounds, repeated ${retryStats.retries}`);
    },
    TIMEOUT,
  );

  it(
    'STU-TC-068 a transfer is cancelled, or a class change undone, while someone takes the seat at midnight: never both (60 rounds each)',
    async () => {
      const outcomes = {};
      for (const kind of ['transfer', 'class change']) {
        for (let round = 0; round < 60; round += 1) {
          const school = await aSchool({ time_zone: 'Asia/Kolkata' });
          const full = await section(school, 'A', 1);
          const other = await section(school, 'B', 5);
          const { studentId } = await enrolled(school, full, 1);
          const who = { schoolId: school.id, userId: school.userId, studentId };
          // 10 Dec 23:59:59 in India, and one second later. Both requests read the same clock.
          await commitSetUp();
          let now = new Date('2026-12-10T18:29:59Z');
          const clock = () => now;
          if (kind === 'transfer')
            await confirmTransfer(people[0], { ...who, lastDay: '2026-12-10', clock });
          else {
            await changeClass(people[0], {
              ...who,
              sectionId: other,
              startsOn: '2026-12-11',
              clock,
            });
          }
          const midnight = new Promise((resolve) => {
            setTimeout(() => {
              now = new Date('2026-12-10T18:30:00Z');
              resolve();
            }, round % 12);
          });
          const [kept, taken] = await together([
            (conn) =>
              kind === 'transfer'
                ? cancelTransfer(conn, { ...who, clock })
                : undoClassChange(conn, { ...who, clock }),
            (conn) =>
              register(conn, {
                schoolId: school.id,
                userId: school.userId,
                sectionId: full,
                ...newChild(round),
                clock,
              }),
          ]);
          await midnight;
          expect(Boolean(kept.refused) || Boolean(taken.refused)).toBe(true);
          const [{ held }] = await rows(
            'SELECT is_seat_held AS held FROM student_enrolments WHERE student_id = ? AND section_id = ?',
            [studentId, full],
          );
          // Who could stay still holds the seat. Who lost it lost it to the new student only.
          expect(held).toBe(taken.refused ? 1 : 0);
          if (taken.refused) expect(taken.refused).toBe('section_full');
          await expectSound(school);
          let outcome = `${kind}: both refused`;
          if (!kept.refused) outcome = `${kind}: kept the seat`;
          else if (!taken.refused) outcome = `${kind}: seat given to the new student`;
          outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
        }
      }
      report(`cancel or undo at midnight against a registration: ${JSON.stringify(outcomes)}`);
    },
    TIMEOUT,
  );
});

describe('students: numbers, uploads and imports at the same moment', () => {
  it('STU-TC-069 the counter from ten connections: no number twice, no gap, also when some are rolled back', async () => {
    const school = await aSchool();
    const given = [];
    await commitSetUp();
    await Promise.all(
      people.map(async (conn, i) => {
        for (let round = 0; round < 30; round += 1) {
          const number = await inTransaction(conn, async () => {
            const n = await giveNumber(conn, school.id, 'admission', 2026);
            if ((i + round) % 3 === 0) throw new Refused('stopped');
            return n;
          }).catch((error) => {
            if (!(error instanceof Refused)) throw error;
            return null;
          });
          if (number) given.push(Number(number));
        }
      }),
    );
    expect(given).toHaveLength(200);
    expect(given.sort((a, b) => a - b)).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
    report(
      `counter: 10 connections, 300 transactions, 100 rolled back, numbers 1 to ${given.length}`,
    );
  });

  it('STU-TC-070 the number of a cancelled transfer is never given again; a transfer without a TC takes none', async () => {
    const school = await aSchool();
    const sectionId = await section(school, 'A', 40);
    const students = [];
    for (let i = 0; i < PEOPLE; i += 1) {
      students.push((await enrolled(school, sectionId, i + 1)).studentId);
    }
    const who = { schoolId: school.id, userId: school.userId };
    const confirm = (issueTc) =>
      together(
        students.map(
          (studentId) => (conn) =>
            confirmTransfer(conn, { ...who, studentId, lastDay: '2030-05-31', issueTc }),
        ),
      );
    const numbers = (results) => results.map((r) => r.ok.tcNumber).sort();
    const expected = (from) =>
      Array.from({ length: 10 }, (_, i) => `TC-2030-${String(from + i).padStart(4, '0')}`);
    expect(numbers(await confirm(true))).toEqual(expected(1));
    expect(refusals(await confirm(true))).toEqual(Array(10).fill('transfer_exists'));
    const cancel = (studentId) => (conn) => cancelTransfer(conn, { ...who, studentId });
    await together(students.map(cancel));
    expect(numbers(await confirm(true))).toEqual(expected(11));
    await together(students.map(cancel));
    expect(numbers(await confirm(false))).toEqual(Array(10).fill(null));
    const kept = await rows(
      `SELECT COUNT(*) AS n, COUNT(tc_number) AS numbered, COUNT(cancelled_at) AS cancelled,
              COUNT(confirmed_by_user_id) AS confirmedBy, COUNT(cancelled_by_user_id) AS cancelledBy
       FROM student_transfers WHERE school_id = ?`,
      [school.id],
    );
    expect(kept).toEqual([
      { n: 30, numbered: 20, cancelled: 20, confirmedBy: 30, cancelledBy: 20 },
    ]);
  });

  it(`STU-TC-071 one temporary upload is attached once, only by its uploader and within 24 hours (${ROUNDS} rounds)`, async () => {
    const school = await aSchool();
    const colleague = await f.user(school.id);
    const who = { schoolId: school.id, userId: school.userId };
    for (let round = 0; round < ROUNDS; round += 1) {
      const documentId = await f.document(school, { uploaded_by_user_id: school.userId });
      const drafts = [];
      for (let i = 0; i < PEOPLE; i += 1) drafts.push(await f.draft(school));
      const results = await together(
        drafts.map((draftId) => (conn) => attachUpload(conn, { ...who, documentId, draftId })),
      );
      expect(refusals(results)).toEqual(Array(9).fill('upload_not_found'));
      const winner = drafts[results.findIndex((r) => !r.refused)];
      expect(
        await rows('SELECT draft_id FROM student_documents WHERE id = ?', [documentId]),
      ).toEqual([{ draft_id: winner }]);
    }
    const draftId = await f.draft(school);
    const own = await f.document(school, { uploaded_by_user_id: school.userId });
    await commitSetUp();
    await expect(
      attachUpload(people[0], { ...who, userId: colleague, documentId: own, draftId }),
    ).rejects.toThrow('upload_not_found');
    const [[{ old }]] = await admin.query('SELECT UTC_TIMESTAMP() - INTERVAL 1441 MINUTE AS old');
    const late = await f.document(school, { uploaded_by_user_id: school.userId, created_at: old });
    await commitSetUp();
    await expect(attachUpload(people[0], { ...who, documentId: late, draftId })).rejects.toThrow(
      'upload_not_found',
    );
  });

  it(
    `STU-TC-072 the same file imported twice at once, and by two processes: every child once (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const school = await aSchool();
        const sectionId = await section(school, 'A', 40);
        const jobs = [];
        for (let i = 0; i < 2; i += 1) {
          jobs.push(
            await f.import(school, {
              status: 'importing',
              total_rows: 3,
              created_by_user_id: school.userId,
            }),
          );
        }
        const mobile = nextMobile();
        const file = ['Asha Rao', 'Ravi Rao', 'José Rao'].map((fullName) => ({
          student: { fullName, dateOfBirth: '2014-03-14' },
          guardian: { fullName: 'Meera Rao', mobile }, // one parent of three children
        }));
        const run = (importId) => async (conn) => {
          const outcome = [];
          for (const [i, row] of file.entries()) {
            const made = await importRow(conn, { importId, rowNumber: i + 1, sectionId, ...row });
            outcome.push(made ? (made.error ?? 'imported') : 'done by another process');
          }
          return outcome;
        };
        // Import 1 is worked on by two processes, import 2 is the same file uploaded again.
        const results = await together([run(jobs[0]), run(jobs[0]), run(jobs[1])]);
        const outcomes = results.flatMap((r) => r.ok);
        expect(outcomes.filter((o) => o === 'imported')).toHaveLength(3);
        expect(outcomes.filter((o) => o === 'already_registered')).toHaveLength(3);
        // Each import counted each row once, and each error is listed once.
        const done = await rows(
          `SELECT SUM(processed_rows) AS processed, SUM(imported_rows) AS imported,
                (SELECT COUNT(*) FROM student_import_errors WHERE import_id IN (?)) AS errors
         FROM student_imports WHERE id IN (?)`,
          [jobs, jobs],
        );
        expect(done.map((d) => [d.processed, d.imported, d.errors].map(Number))).toEqual([
          [6, 3, 3],
        ]);
        expect(await counts(school)).toEqual({
          students: 3,
          parents: 1,
          guardians: 3,
          placements: 3,
        });
        await expectSound(school);
      }
    },
    TIMEOUT,
  );
});

describe('students: everything at once', () => {
  it(
    'STU-TC-073 400 mixed actions on ten connections: only clean refusals, no raw error, and a sound school',
    async () => {
      retryStats.retries = 0;
      const school = await aSchool();
      const sections = [];
      for (const name of ['A', 'B', 'C']) sections.push(await section(school, name, 12));
      const students = [];
      for (let i = 0; i < 18; i += 1) {
        students.push((await enrolled(school, sections[i % 3], Math.floor(i / 3) + 1)).studentId);
      }
      const who = { schoolId: school.id, userId: school.userId };
      const pick = (list) => list[Math.floor(Math.random() * list.length)];
      const actions = {
        register: async (conn, i) => {
          const made = await register(conn, { ...who, sectionId: pick(sections), ...newChild(i) });
          students.push(made.studentId);
        },
        changeToday: (conn) =>
          changeClass(conn, { ...who, studentId: pick(students), sectionId: pick(sections) }),
        changeLater: (conn) =>
          changeClass(conn, {
            ...who,
            studentId: pick(students),
            sectionId: pick(sections),
            startsOn: '2030-01-15',
          }),
        undo: (conn) => undoClassChange(conn, { ...who, studentId: pick(students) }),
        transfer: (conn) =>
          confirmTransfer(conn, {
            ...who,
            studentId: pick(students),
            lastDay: '2030-05-31',
            issueTc: true,
          }),
        cancel: (conn) => cancelTransfer(conn, { ...who, studentId: pick(students) }),
      };
      const tally = {};
      await commitSetUp();
      await Promise.all(
        people.map(async (conn, person) => {
          for (let i = 0; i < 40; i += 1) {
            const name = pick(Object.keys(actions));
            let outcome = 'done';
            try {
              await actions[name](conn, person * 100 + i);
            } catch (error) {
              if (!(error instanceof Refused)) throw error;
              outcome = error.code;
            }
            tally[outcome] = (tally[outcome] ?? 0) + 1;
          }
        }),
      );
      expect(Object.values(tally).reduce((sum, n) => sum + n, 0)).toBe(400);
      await expectSound(school);
      const numbers = await rows(
        `SELECT admission_number AS n FROM students
         WHERE school_id = ? AND admission_number LIKE '%-2026-0%' ORDER BY admission_number`,
        [school.id],
      );
      expect(numbers.map((r) => Number(r.n.slice(-4)))).toEqual(numbers.map((_, i) => i + 1));
      report(`400 mixed actions: ${JSON.stringify(tally)}, repeated ${retryStats.retries}`);
    },
    TIMEOUT,
  );
});
