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
  clearParentMobile,
  confirmTransfer,
  editStudent,
  giveNumber,
  importRow,
  inTransaction,
  linkGuardian,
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

// The day of every race, inside the current session of the test schools (2026–2027): the tests must not
// depend on the day they run. Where the time itself matters, a test has a clock of its own.
const TODAY = '2026-12-03';
const clock = () => new Date(`${TODAY}T06:00:00Z`);

let admin;
let f;
const people = [];
beforeAll(async () => {
  admin = await connect();
  await deleteTestSchools((sql, params) => admin.query(sql, params));
  await admin.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
  await admin.query('SET autocommit = 0');
  f = makeFixtures((sql, params) => admin.query(sql, params));
  while (people.length < PEOPLE) people.push(await connect());
  // Ten connections of the server, not one shared ten times.
  const ids = await Promise.all(
    people.map(async (c) => (await c.query('SELECT CONNECTION_ID() id'))[0][0].id),
  );
  expect(new Set(ids).size).toBe(PEOPLE);
}, TIMEOUT);
// Also after a failure: first the people, because an open transaction of theirs would block the
// clean-up, and the last connection is closed whatever happens. Otherwise Jest never exits.
afterAll(async () => {
  for (const conn of people) conn.destroy();
  if (!admin) return;
  try {
    await admin.rollback();
    await deleteTestSchools((sql, params) => admin.query(sql, params));
    await commitSetUp();
  } finally {
    admin.destroy();
  }
}, TIMEOUT);

// The set-up is written in one open transaction (much faster) and committed before a race starts.
const commitSetUp = () => admin.commit();

const rows = async (sql, params) => (await admin.query(sql, params))[0];
const report = (text) => {
  if (process.env.TEST_REPORT) process.stdout.write(`[report] ${text}\n`);
};

// Waits for every action, also when one fails, and only then reports the first error: an action that is
// still running would disturb the next test.
const all = async (promises) => {
  const settled = await Promise.allSettled(promises);
  const failed = settled.find((one) => one.status === 'rejected');
  if (failed) throw failed.reason;
  return settled.map((one) => one.value);
};
// A refusal is a result. Anything else (a raw MySQL error, also a deadlock) fails the test.
const outcomeOf = async (promise) => {
  try {
    return { ok: await promise };
  } catch (error) {
    if (error instanceof Refused) return { refused: error.code, details: error.details };
    throw error;
  }
};
// Starts every action in the same tick, each on its own connection.
const together = async (actions) => {
  await commitSetUp();
  return all(actions.map((action, i) => outcomeOf(action(people[i]))));
};

// Waits until a connection waits for a lock. (innodb_trx would be simpler, but MySQL does not refresh it
// while somebody reads it all the time.)
const waitsForLock = async (conn) => {
  for (let i = 0; i < 1000; i += 1) {
    const [waiting] = await admin.query(
      `SELECT 1 FROM performance_schema.data_lock_waits w
       JOIN performance_schema.threads t ON t.THREAD_ID = w.REQUESTING_THREAD_ID
       WHERE t.PROCESSLIST_ID = ?`,
      [conn.threadId],
    );
    if (waiting.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('the connection never waited for a lock');
};
/**
 * Two actions in a forced order: the first one does everything but its commit, then the second one starts,
 * and only when that one waits for a lock the first one commits.
 */
const inThisOrder = async (first, second) => {
  await commitSetUp();
  let later;
  const holding = new Proxy(people[0], {
    get(conn, name) {
      if (name !== 'commit') {
        return typeof conn[name] === 'function' ? conn[name].bind(conn) : conn[name];
      }
      return async () => {
        later = Promise.allSettled([outcomeOf(second(people[1]))]);
        await waitsForLock(people[1]);
        await conn.commit();
      };
    },
  });
  const one = await outcomeOf(first(holding));
  expect(one.refused).toBeUndefined();
  const [two] = await later;
  if (two.reason) throw two.reason;
  return [one, two.value];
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
                clock,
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

  // No lock, no transaction, no check, the default isolation: only what MySQL itself refuses.
  let deadlocks = 0;
  const bareInserts = async (school, sectionId, rollsOf) => {
    const students = [];
    for (let i = 0; i < PEOPLE; i += 1) students.push(await f.student(school));
    const errors = [];
    await commitSetUp();
    await all(
      people.map(async (conn, i) => {
        const rolls = rollsOf(i);
        for (let at = 0; at < rolls.length;) {
          try {
            await conn.query(
              `INSERT INTO student_enrolments (school_id, student_id, section_id, roll_number, starts_on)
               VALUES (?, ?, ?, ?, '2026-12-03')`,
              [school.id, students[i], sectionId, rolls[at]],
            );
            return;
          } catch (error) {
            // A deadlock says nothing about the number: the same one again. With MySQL's default
            // isolation there are many, because the overlap trigger then also locks gaps between
            // students. The protocol uses READ COMMITTED, which has none.
            if (error.errno === 1213) {
              deadlocks += 1;
            } else {
              errors.push(error.sqlMessage);
              at += 1;
            }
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
  const refusedByDb = /held_roll_number|trg_student_enrolments_capacity/;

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
        `10 people, 3 seats, no lock, own roll numbers: ${ROUNDS} rounds, always 3 seats given (deadlocks repeated so far: ${deadlocks})`,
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
        `10 people, 3 seats, no lock, same roll number: ${ROUNDS} rounds, always 1 seat given (deadlocks repeated so far: ${deadlocks})`,
      );
    },
    TIMEOUT,
  );

  it(
    `STU-TC-060 without any lock or check, each trying every number from 1 to 70 until one works: exactly the 3 free seats (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { school, sectionId } = await nearlyFull();
        const everyNumber = Array.from({ length: 70 }, (_, i) => i + 1);
        const { held } = await bareInserts(school, sectionId, () => everyNumber);
        expect(held).toEqual([1, 2, 3, 4, 5]);
      }
      report(
        `10 people, 3 seats, no lock, trying 1 to 70: ${ROUNDS} rounds, always 3 seats given (deadlocks repeated so far: ${deadlocks})`,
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
          full_name: `Draft Child ${round}`,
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
        const request = { schoolId: school.id, userId: school.userId, clock, draftId, version: 1 };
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
    `STU-TC-062 a draft is registered while someone saves it, in both orders: the first one wins (${ROUNDS} rounds each)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      for (const first of ['save', 'register']) {
        for (let round = 0; round < ROUNDS; round += 1) {
          const draftId = await f.draft(school, {
            full_name: `Draft Child ${first} ${round}`,
            date_of_birth: '2014-03-14',
            gender: 'male',
            grade_id: school.gradeId,
            section_id: sectionId,
          });
          await f.draftGuardian(school, draftId, { full_name: 'A Parent', mobile: nextMobile() });
          const request = {
            schoolId: school.id,
            userId: school.userId,
            clock,
            draftId,
            version: 1,
          };
          const before = await count('students', school);
          const save = (conn) => saveDraft(conn, { ...request, fullName: 'Corrected Name' });
          const register1 = (conn) => registerDraft(conn, request);
          const results = await inThisOrder(
            ...(first === 'save' ? [save, register1] : [register1, save]),
          );
          expect([first, results.map((one) => one.refused ?? 'done')]).toEqual([
            first,
            ['done', first === 'save' ? 'record_changed' : 'not_found'],
          ]);
          expect(await count('students', school)).toBe(before + (first === 'register' ? 1 : 0));
        }
      }
      report(
        `save against register of one draft: ${ROUNDS} rounds in each order, the first one won`,
      );
    },
    TIMEOUT,
  );

  it(
    `STU-TC-103 the same registration sent twice at once, with an existing and with a new parent: one student (${ROUNDS} rounds each)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      const who = { schoolId: school.id, userId: school.userId, clock };
      let students = 0;
      for (const kind of ['existing', 'new']) {
        for (let round = 0; round < ROUNDS; round += 1) {
          const parent =
            kind === 'existing'
              ? { parentId: await f.parent(school) }
              : { fullName: 'Same Parent', mobile: nextMobile() };
          const request = {
            ...who,
            sectionId,
            student: { fullName: `Same Child ${kind} ${round}`, dateOfBirth: '2014-03-14' },
            guardians: [parent],
          };
          const send = (conn) => register(conn, request);
          const results = await together([send, send]);
          students += 1;
          expect([kind, refusals(results)]).toEqual([
            kind,
            [kind === 'existing' ? 'possible_duplicate' : 'mobile_in_use'],
          ]);
          expect(await count('students', school)).toBe(students);
          if (kind === 'existing' && round === 0) {
            // The warning names the student, and only who confirms exactly that one goes on.
            const { studentId } = succeeded(results)[0].ok;
            const { details } = results.find((one) => one.refused);
            expect(details).toEqual({ matches: [`student ${studentId}`] });
            const again = (confirmed) => register(people[0], { ...request, confirmed });
            await expect(again(['student 1'])).rejects.toThrow('possible_duplicate');
            await again(details.matches);
            students += 1;
          }
        }
      }
      await expectSound(school);
    },
    TIMEOUT,
  );

  it(
    `STU-TC-104 two drafts of the same child and parent registered at once: one student, and a warning for the other (${ROUNDS} rounds)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      const who = { schoolId: school.id, userId: school.userId, clock };
      for (let round = 1; round <= ROUNDS; round += 1) {
        const parentId = await f.parent(school);
        const drafts = [];
        for (let i = 0; i < 2; i += 1) {
          const draftId = await f.draft(school, {
            full_name: `Twice Saved ${round}`,
            date_of_birth: '2014-03-14',
            gender: 'male',
            grade_id: school.gradeId,
            section_id: sectionId,
          });
          await f.draftGuardian(school, draftId, { parent_id: parentId, relationship: 'mother' });
          drafts.push(draftId);
        }
        // Each person saw the other draft in the warning and went on. Nobody saw a student.
        const results = await together(
          drafts.map(
            (draftId, i) => (conn) =>
              registerDraft(conn, { ...who, draftId, confirmed: [`draft ${drafts[1 - i]}`] }),
          ),
        );
        expect(refusals(results)).toEqual(['possible_duplicate']);
        expect(await count('students', school)).toBe(round);
        expect(await count('student_drafts', school)).toBe(round); // the refused one is still there
      }
      await expectSound(school);
    },
    TIMEOUT,
  );

  it(
    `STU-TC-063 ten saves with the same version: one wins, for a draft, a student and the guardians (${ROUNDS} rounds)`,
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      for (let round = 1; round <= ROUNDS; round += 1) {
        const who = { schoolId: school.id, userId: school.userId, clock };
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

  it(
    'STU-TC-105 a guardian becomes the primary contact while that mobile is cleared: never both (100 rounds)',
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      const { studentId } = await enrolled(school, sectionId, 1);
      const who = { schoolId: school.id, userId: school.userId, clock };
      const outcomes = { 'primary contact': 0, 'mobile cleared': 0 };
      for (let round = 0; round < 100; round += 1) {
        const parentId = await f.parent(school);
        const guardianId = await f.guardian(school, studentId, parentId);
        const [{ version }] = await rows(
          'SELECT guardians_version AS version FROM students WHERE id = ?',
          [studentId],
        );
        const primary = (conn) =>
          makePrimaryContact(conn, { ...who, studentId, guardianId, guardiansVersion: version });
        // The student's lock and version make this one slower: the other starts later, in turn.
        const clear = async (conn) => {
          await new Promise((resolve) => setTimeout(resolve, round % 6));
          return clearParentMobile(conn, { schoolId: school.id, parentId });
        };
        const results = await together([primary, clear]);
        expect(refusals(results)).toEqual(['mobile_needed']);
        const [now] = await rows(
          `SELECT p.mobile IS NOT NULL AS hasMobile, g.app_access_slot AS slot
           FROM student_guardians g JOIN parents p ON p.id = g.parent_id WHERE g.id = ?`,
          [guardianId],
        );
        expect(now).toEqual(
          results[0].refused ? { hasMobile: 0, slot: null } : { hasMobile: 1, slot: 1 },
        );
        outcomes[results[0].refused ? 'mobile cleared' : 'primary contact'] += 1;
      }
      report(`primary contact against clearing the mobile: ${JSON.stringify(outcomes)}`);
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
        clock,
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

  describe('linking a guardian', () => {
    // A has slot 1. B has a mobile, and slot 2 or no app access.
    const twoGuardians = async (slotOfB) => {
      const school = await aSchool();
      const { studentId, guardianId: a } = await enrolled(school, await section(school, 'A', 5), 1);
      const b = await f.guardian(school, studentId, await f.parent(school), {
        app_access_slot: slotOfB,
      });
      // Older than any change of the test, so that a change of these rows is seen in the time too.
      await admin.query(
        "UPDATE student_guardians SET last_changed_at = '2026-01-01' WHERE student_id = ?",
        [studentId],
      );
      const link = (conn, parentId, more) =>
        linkGuardian(conn, {
          schoolId: school.id,
          userId: school.userId,
          clock,
          studentId,
          parentId,
          relationship: 'grandmother',
          ...more,
        });
      const links = () =>
        rows('SELECT * FROM student_guardians WHERE student_id = ? ORDER BY id', [studentId]);
      const slots = async () => (await links()).map((l) => [l.id, l.app_access_slot]);
      return { school, studentId, a, b, link, links, slots };
    };

    it('STU-TC-150 an empty second place goes only to the new guardian, and nobody else changes', async () => {
      const { school, a, b, link, links, slots } = await twoGuardians(null);
      const before = await links();
      const withoutMobile = await f.parent(school, { mobile: null });
      const withMobile = await f.parent(school);
      const another = await f.parent(school);
      await commitSetUp();
      const none = (await link(people[0], withoutMobile)).guardianId;
      expect(await slots()).toEqual([
        [a, 1],
        [b, null],
        [none, null],
      ]);
      const c = (await link(people[0], withMobile)).guardianId;
      const d = (await link(people[0], another)).guardianId; // the place is taken now
      expect(await slots()).toEqual([
        [a, 1],
        [b, null],
        [none, null],
        [c, 2],
        [d, null],
      ]);
      expect((await links()).slice(0, 2)).toEqual(before);
    });

    it.each([2, null])(
      'STU-TC-151 linking as the primary contact follows STU-BR-27 (the other one had slot %s)',
      async (slotOfB) => {
        const { school, studentId, a, b, link, links, slots } = await twoGuardians(slotOfB);
        const before = await links();
        const parentId = await f.parent(school);
        const withoutMobile = await f.parent(school, { mobile: null });
        await commitSetUp();
        const asPrimary = (id, guardiansVersion) =>
          link(people[0], id, { asPrimaryContact: true, guardiansVersion });
        await expect(asPrimary(withoutMobile, 1)).rejects.toThrow('mobile_needed');
        await expect(asPrimary(before[0].parent_id, 1)).rejects.toThrow('already_linked');
        await expect(asPrimary(parentId, 2)).rejects.toThrow('record_changed');
        expect(await links()).toEqual(before);
        const c = (await asPrimary(parentId, 1)).guardianId;
        expect(await slots()).toEqual([
          [a, 2],
          [b, null],
          [c, 1],
        ]);
        const [student] = await rows('SELECT guardians_version AS v FROM students WHERE id = ?', [
          studentId,
        ]);
        expect(student.v).toBe(2);
      },
    );

    it(
      `STU-TC-152 two guardians linked at once: one gets the empty place (${ROUNDS} rounds)`,
      async () => {
        for (let round = 0; round < ROUNDS; round += 1) {
          const { school, a, b, link, links } = await twoGuardians(null);
          const parents = [await f.parent(school), await f.parent(school)];
          const results = await together(parents.map((id) => (conn) => link(conn, id)));
          expect(succeeded(results)).toHaveLength(2);
          const now = await links();
          expect(now.slice(0, 2).map((l) => [l.id, l.app_access_slot])).toEqual([
            [a, 1],
            [b, null],
          ]);
          expect(
            now
              .slice(2)
              .map((l) => l.app_access_slot)
              .sort(),
          ).toEqual([2, null]);
        }
      },
      TIMEOUT,
    );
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
                clock,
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
      for (const startsOn of [undefined, '2027-01-15']) {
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
                  clock,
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
              clock,
              studentId,
              sectionId: sections[(i + 1) % 2],
              startsOn: '2027-01-15',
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
                clock,
                sectionId: full,
                ...newChild(round),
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
    await all(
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

  it(
    'STU-TC-106 the first number of a year from ten connections, a new counter each time, every third rolled back: no raw error, no double, no gap (300 rounds)',
    async () => {
      retryStats.retries = 0;
      const school = await aSchool();
      let given = 0;
      for (let round = 0; round < 300; round += 1) {
        const results = await together(
          people.map(
            (_, i) => (conn) =>
              inTransaction(conn, async () => {
                const number = await giveNumber(conn, school.id, 'admission', 2000 + round);
                if ((i + round) % 3 === 0) throw new Refused('stopped');
                return Number(number);
              }),
          ),
        );
        const numbers = succeeded(results).map((one) => one.ok);
        expect(refusals(results)).toEqual(Array(PEOPLE - numbers.length).fill('stopped'));
        expect(numbers.sort((a, b) => a - b)).toEqual(numbers.map((_, i) => i + 1));
        given += numbers.length;
      }
      expect(given).toBe(2000);
      report(
        `first number of a year: 300 new counters, 10 connections each, 1000 rolled back, ${given} ` +
          `numbers given, 0 raw errors; transactions repeated ${retryStats.retries}`,
      );
    },
    TIMEOUT,
  );

  it(
    `STU-TC-107 whole registrations, and whole transfers, as the first of a year: numbers 1 to 10 each time (${ROUNDS} rounds)`,
    async () => {
      retryStats.retries = 0;
      const numbers = Array.from({ length: PEOPLE }, (_, i) => String(i + 1).padStart(4, '0'));
      for (let round = 0; round < ROUNDS; round += 1) {
        const school = await aSchool();
        const who = { schoolId: school.id, userId: school.userId, clock };
        // A section each, so that nobody waits for a seat and all reach the counter together.
        const sections = [];
        for (let i = 0; i < PEOPLE; i += 1) {
          sections.push(await section(school, String.fromCharCode(65 + i), 5));
        }
        const registered = await together(
          sections.map(
            (sectionId, i) => (conn) => register(conn, { ...who, sectionId, ...newChild(i) }),
          ),
        );
        expect(refusals(registered)).toEqual([]);
        expect(registered.map((one) => one.ok.admissionNumber).sort()).toEqual(
          numbers.map((n) => `${school.code}-2026-${n}`),
        );
        const transferred = await together(
          registered.map(
            ({ ok }) =>
              (conn) =>
                confirmTransfer(conn, {
                  ...who,
                  studentId: ok.studentId,
                  lastDay: TODAY,
                  issueTc: true,
                }),
          ),
        );
        expect(refusals(transferred)).toEqual([]);
        expect(transferred.map((one) => one.ok.tcNumber).sort()).toEqual(
          numbers.map((n) => `TC-2026-${n}`),
        );
        await expectSound(school);
      }
      report(
        `first registrations and transfers of a year: ${ROUNDS} rounds of 10 and 10, transactions ` +
          `repeated ${retryStats.retries}`,
      );
    },
    TIMEOUT,
  );

  it('STU-TC-108 a deadlock or a long wait that stays is a clean refusal, after 5 attempts, and other errors are not hidden', async () => {
    const fail = (errno) => Object.assign(new Error('from MySQL'), { errno });
    for (const [errno, code, attempts] of [
      [1213, 'try_again', 5],
      [1205, 'try_again', 1],
    ]) {
      let tried = 0;
      const error = await inTransaction(people[0], async () => {
        tried += 1;
        throw fail(errno);
      }).catch((e) => e);
      expect([error instanceof Refused, error.code, tried]).toEqual([true, code, attempts]);
    }
    await expect(
      inTransaction(people[0], async () => {
        throw fail(1054);
      }),
    ).rejects.toThrow('from MySQL');
    // After 9999 there is no number, and the counter stays where it is.
    const school = await aSchool();
    await f.counter(school, { last_number: 9998 });
    await commitSetUp();
    const give = () =>
      inTransaction(people[0], () => giveNumber(people[0], school.id, 'admission', 2026));
    expect(await give()).toBe('9999');
    await expect(give()).rejects.toThrow('numbers_used_up');
  });

  it('STU-TC-070 the number of a cancelled transfer is never given again; a transfer without a TC takes none', async () => {
    const school = await aSchool();
    const sectionId = await section(school, 'A', 40);
    const students = [];
    for (let i = 0; i < PEOPLE; i += 1) {
      students.push((await enrolled(school, sectionId, i + 1)).studentId);
    }
    const who = { schoolId: school.id, userId: school.userId, clock };
    const confirm = (issueTc) =>
      together(
        students.map(
          (studentId) => (conn) =>
            confirmTransfer(conn, { ...who, studentId, lastDay: '2027-03-31', issueTc }),
        ),
      );
    const numbers = (results) => results.map((r) => r.ok.tcNumber).sort();
    const expected = (from) =>
      Array.from({ length: 10 }, (_, i) => `TC-2027-${String(from + i).padStart(4, '0')}`);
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
    const who = { schoolId: school.id, userId: school.userId, clock };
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
    'STU-TC-109 a file is attached to a draft that is registered in the same moment, in both orders: it is never lost',
    async () => {
      const school = await aSchool();
      const sectionId = await section(school, 'A', 60);
      const who = { schoolId: school.id, userId: school.userId, clock };
      for (const first of ['attach', 'register']) {
        const draftId = await f.draft(school, {
          full_name: `Child with file ${first}`,
          date_of_birth: '2014-03-14',
          gender: 'male',
          grade_id: school.gradeId,
          section_id: sectionId,
        });
        await f.draftGuardian(school, draftId, { full_name: 'A Parent', mobile: nextMobile() });
        const documentId = await f.document(school, { uploaded_by_user_id: school.userId });
        const actions = {
          attach: (conn) => attachUpload(conn, { ...who, documentId, draftId }),
          register: (conn) => registerDraft(conn, { ...who, draftId }),
        };
        const [one, two] = await inThisOrder(
          actions[first],
          actions[first === 'attach' ? 'register' : 'attach'],
        );
        expect([one.refused, two.refused]).toEqual([
          undefined,
          first === 'attach' ? undefined : 'not_found',
        ]);
        const [file] = await rows(
          'SELECT draft_id, student_id FROM student_documents WHERE id = ?',
          [documentId],
        );
        // Attached first: it went to the student with the rest. Registered first: still a temporary
        // upload, which the person can attach to the student.
        expect(file).toEqual({
          draft_id: null,
          student_id: first === 'attach' ? two.ok.studentId : null,
        });
      }
    },
    TIMEOUT,
  );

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
            const made = await importRow(conn, {
              importId,
              rowNumber: i + 1,
              sectionId,
              clock,
              ...row,
            });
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
      const who = { schoolId: school.id, userId: school.userId, clock };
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
            startsOn: '2027-01-15',
          }),
        undo: (conn) => undoClassChange(conn, { ...who, studentId: pick(students) }),
        transfer: (conn) =>
          confirmTransfer(conn, {
            ...who,
            studentId: pick(students),
            lastDay: '2027-03-31',
            issueTc: true,
          }),
        cancel: (conn) => cancelTransfer(conn, { ...who, studentId: pick(students) }),
      };
      const tally = {};
      await commitSetUp();
      await all(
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
