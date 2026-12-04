/**
 * REFERENCE FOR STAGE 5 (backend of the students module), used only by tests.
 *
 * The locks, transactions and statements of docs/modules/students/db.md ("Two people, one record",
 * "How date rules take effect", "Locks and transactions", "Student list") in their smallest form, so
 * that the concurrency tests prove the documented protocol and not something else. The services of
 * stage 5 follow the same order and statements with Sequelize, and add what is left out here: Joi,
 * permissions, messages, the duplicate warning of an edit (STU-BR-62), files on disk and logging.
 *
 * Every function takes a mysql2 connection of its own (timezone 'Z', dateStrings ['DATE']) and an
 * optional clock: a function that returns the current instant. Without it the database's clock is
 * used, so that several servers agree.
 */

import { cleanName, isAcceptableName } from '@real-estate/shared';

/** A refusal the service answers with a message. Everything in its transaction is rolled back. */
export class Refused extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'Refused';
    this.code = code;
    this.details = details;
  }
}

const DEADLOCK = 1213;
const LOCK_WAIT_TIMEOUT = 1205;
const DUPLICATE = 1062;
const CHECK_FAILED = 3819;
// Unique numbers the server chooses itself: a collision means "choose again". The seat and counter
// locks make it unlikely.
const CHOSEN_NUMBERS =
  /uq_student_enrolments_school_id_section_id_held_roll_number|uq_students_school_id_admission_number|uq_student_transfers_school_id_tc_number/;

/** Something that was read without a lock was no longer true under the lock: start again. */
class StartAgain extends Error {}

/** The counter row of a school and year is not there yet. */
class CounterMissing extends Error {
  constructor(key) {
    super('counter row missing');
    this.key = key;
  }
}

const isRetryable = (error) =>
  error instanceof StartAgain ||
  error.errno === DEADLOCK ||
  (error.errno === DUPLICATE && CHOSEN_NUMBERS.test(error.sqlMessage ?? ''));

/** Counts retries, so tests can report them. */
export const retryStats = { retries: 0 };

const ATTEMPTS = 5;
// Short and random, so that two transactions that met do not meet again.
const pause = (attempt) =>
  new Promise((resolve) => setTimeout(resolve, 5 + Math.random() * 20 * attempt));

/**
 * One READ COMMITTED transaction. It is repeated after a deadlock or a collision on a number, 5 times
 * at most, and then refused like any other request: nobody ever gets a raw database error for it.
 */
export async function inTransaction(conn, work) {
  let attempt = 1;
  for (;;) {
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    try {
      const result = await work();
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback();
      if (error instanceof CounterMissing) {
        await createCounter(conn, error.key);
      } else if (isRetryable(error) && attempt < ATTEMPTS) {
        await pause(attempt);
        attempt += 1;
        retryStats.retries += 1;
      } else if (isRetryable(error) || error.errno === LOCK_WAIT_TIMEOUT) {
        throw new Refused('try_again');
      } else {
        throw error;
      }
    }
  }
}

const rowsOf = async (conn, sql, params) => (await conn.query(sql, params))[0];
const rowOf = async (conn, sql, params) => (await rowsOf(conn, sql, params))[0];

// ---------- today ----------

/** The calendar date of an instant in a time zone, as YYYY-MM-DD. */
export function dateInZone(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The school's today. Call it after the locks, never before. */
export async function schoolToday(conn, schoolId, clock) {
  const row = await rowOf(
    conn,
    'SELECT UTC_TIMESTAMP() AS now, time_zone AS timeZone FROM schools WHERE id = ?',
    [schoolId],
  );
  return dateInZone(clock ? clock() : row.now, row.timeZone);
}

// ---------- names ----------

/** The name as it is stored (STU-BR-91). `column` is the CSV column, for an import. */
function personName(name, column = 'first_name') {
  const cleaned = cleanName(name);
  if (!isAcceptableName(cleaned)) throw new Refused('name_not_valid', { column });
  return cleaned;
}

// STU-BR-05 and 91: the first comparison uses the index, the second one makes accents count. Both
// ignore capital letters and the zero-width joiners.
export const SAME_CHILD =
  'date_of_birth = ? AND full_name = ? AND full_name COLLATE utf8mb4_0900_as_ci = ?';

/**
 * STU-BR-19 and 80: refuses if the school has a student (also one who left) or another draft with this
 * name and date of birth that the person has not confirmed. Call it after the parents are locked or
 * inserted: the same registration sent twice waits there, and then finds the first one's student.
 * `confirmed` is what the last warning listed, for example ['student 12'].
 */
async function refuseDuplicate(conn, { schoolId, fullName, dateOfBirth, draftId, confirmed = [] }) {
  const child = [dateOfBirth, fullName, fullName];
  const students = await rowsOf(
    conn,
    `SELECT id FROM students WHERE school_id = ? AND ${SAME_CHILD}`,
    [schoolId, ...child],
  );
  const drafts = await rowsOf(
    conn,
    `SELECT id FROM student_drafts WHERE school_id = ? AND ${SAME_CHILD} AND id <> ?
       AND last_changed_at > UTC_TIMESTAMP() - INTERVAL 90 DAY`,
    [schoolId, ...child, draftId ?? 0],
  );
  const matches = [
    ...students.map((m) => `student ${m.id}`),
    ...drafts.map((m) => `draft ${m.id}`),
  ];
  if (matches.some((match) => !confirmed.includes(match))) {
    throw new Refused('possible_duplicate', { matches });
  }
}

// ---------- academic sessions ----------

/**
 * STU-BR-16 and 88: the chosen session, or the current one. It must be the current one or the one
 * after it, and not be over. "Current" is a flag that somebody switches, so a session can be over and
 * still be the current one.
 */
async function sessionToEnter(conn, schoolId, academicSessionId, today) {
  const sessions = await rowsOf(
    conn,
    'SELECT * FROM academic_sessions WHERE school_id = ? ORDER BY starts_on',
    [schoolId],
  );
  const current = sessions.find((s) => s.is_current);
  const next = current && sessions.find((s) => s.starts_on > current.starts_on);
  const chosen = academicSessionId ? sessions.find((s) => s.id === academicSessionId) : current;
  if (!chosen || (chosen !== current && chosen !== next)) throw new Refused('session_not_open');
  if (chosen.ends_on < today) throw new Refused('session_over');
  return chosen;
}

/** The session of a placement. */
const sessionOf = (conn, placement) =>
  rowOf(
    conn,
    `SELECT a.* FROM sections s JOIN academic_sessions a ON a.id = s.academic_session_id
     WHERE s.id = ?`,
    [placement.section_id],
  );

// ---------- locks ----------

async function lockStudent(conn, schoolId, studentId) {
  const student = await rowOf(
    conn,
    'SELECT * FROM students WHERE id = ? AND school_id = ? FOR UPDATE',
    [studentId, schoolId],
  );
  if (!student) throw new Refused('not_found');
  return student;
}

/** Locks sections by primary key in ascending order and returns them by id. */
async function lockSections(conn, schoolId, sectionIds) {
  const sections = new Map();
  for (const id of [...new Set(sectionIds)].sort((a, b) => a - b)) {
    const section = await rowOf(
      conn,
      'SELECT * FROM sections WHERE id = ? AND school_id = ? FOR UPDATE',
      [id, schoolId],
    );
    if (!section) throw new Refused('section_not_found');
    sections.set(id, section);
  }
  return sections;
}

/** Locks parents by primary key in ascending order and returns them by id. */
async function lockParents(conn, schoolId, parentIds) {
  const parents = new Map();
  for (const id of [...new Set(parentIds)].sort((a, b) => a - b)) {
    const parent = await rowOf(
      conn,
      'SELECT * FROM parents WHERE id = ? AND school_id = ? FOR UPDATE',
      [id, schoolId],
    );
    if (!parent) throw new Refused('not_found');
    parents.set(id, parent);
  }
  return parents;
}

const openTransfer = (conn, studentId) =>
  rowOf(conn, 'SELECT * FROM student_transfers WHERE open_student_id = ?', [studentId]);

/** STU-BR-45, STU-BR-83: nothing of a student who left may change. Needs the student's lock. */
async function refuseIfLeft(conn, studentId, today) {
  const transfer = await openTransfer(conn, studentId);
  if (transfer && transfer.last_day < today) throw new Refused('student_left');
}

const placementsOf = (conn, schoolId, studentId) =>
  rowsOf(
    conn,
    'SELECT * FROM student_enrolments WHERE school_id = ? AND student_id = ? ORDER BY starts_on',
    [schoolId, studentId],
  );

const placementOn = (placements, date) =>
  placements.find((p) => p.starts_on <= date && (p.ends_before === null || p.ends_before > date));

// ---------- seats and numbers ----------

/**
 * "Giving a seat", steps 3 to 5. The caller holds the section's lock and worked out today after it.
 * Releases the seats that expired, then returns the lowest free roll number.
 */
async function takeSeat(conn, section, today) {
  const expired = await rowsOf(
    conn,
    `SELECT e.id FROM student_enrolments e
     LEFT JOIN student_transfers t ON t.open_student_id = e.student_id
     WHERE e.school_id = ? AND e.section_id = ? AND e.is_seat_held = 1
       AND (e.ends_before <= ? OR t.last_day < ?)`,
    [section.school_id, section.id, today, today],
  );
  if (expired.length > 0) {
    await conn.query('UPDATE student_enrolments SET is_seat_held = 0 WHERE id IN (?)', [
      expired.map((e) => e.id),
    ]);
  }
  const held = new Set(
    (
      await rowsOf(
        conn,
        `SELECT held_roll_number AS roll FROM student_enrolments
         WHERE school_id = ? AND section_id = ? AND held_roll_number IS NOT NULL`,
        [section.school_id, section.id],
      )
    ).map((r) => r.roll),
  );
  if (held.size >= section.capacity) throw new Refused('section_full');
  let roll = 1;
  while (held.has(roll)) roll += 1;
  return roll;
}

/**
 * Makes the counter row, outside the transaction that needs it. An insert inside that transaction can
 * be rolled back, and then everybody who waits for it gets a lock on the same gap and wants to insert:
 * all but one end in a deadlock. This one commits at once, and after it a number is only an UPDATE of
 * one row, where people simply wait for each other.
 */
const createCounter = (conn, key) =>
  conn.query(
    `INSERT INTO school_counters (school_id, counter, year, last_number) VALUES (?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE last_number = last_number`,
    key,
  );

/** "Giving a number", inside inTransaction. The counter row stays locked until the transaction ends. */
export async function giveNumber(conn, schoolId, counter, year) {
  const key = [schoolId, counter, year];
  const ofKey = 'WHERE school_id = ? AND counter = ? AND year = ?';
  let changed;
  try {
    [{ affectedRows: changed }] = await conn.query(
      `UPDATE school_counters SET last_number = last_number + 1 ${ofKey}`,
      key,
    );
  } catch (error) {
    if (error.errno === CHECK_FAILED) throw new Refused('numbers_used_up'); // after 9999
    throw error;
  }
  if (changed !== 1) throw new CounterMissing(key);
  const { last } = await rowOf(
    conn,
    `SELECT last_number AS last FROM school_counters ${ofKey}`,
    key,
  );
  return String(last).padStart(4, '0');
}

// ---------- parents ----------

const findParentByMobile = (conn, schoolId, mobile) =>
  rowOf(conn, 'SELECT id, full_name FROM parents WHERE school_id = ? AND mobile = ?', [
    schoolId,
    mobile,
  ]);

/**
 * Inserts a parent, or returns the one who has the mobile (STU-BR-23). The unique index decides when
 * two requests add the same number at the same moment; READ COMMITTED then shows the other's row.
 */
async function insertParent(conn, schoolId, guardian) {
  if (guardian.mobile) {
    const existing = await findParentByMobile(conn, schoolId, guardian.mobile);
    if (existing) return { existing };
  }
  try {
    const [{ insertId }] = await conn.query(
      `INSERT INTO parents (school_id, full_name, mobile, email, occupation, address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        schoolId,
        personName(guardian.fullName, 'parent_name'),
        guardian.mobile ?? null,
        guardian.email ?? null,
        guardian.occupation ?? null,
        guardian.address ?? null,
      ],
    );
    return { id: insertId };
  } catch (error) {
    if (error.errno !== DUPLICATE || !guardian.mobile) throw error;
    const existing = await findParentByMobile(conn, schoolId, guardian.mobile);
    if (!existing) throw error;
    return { existing };
  }
}

/** Locks the chosen parents by id, then adds the new ones in order of mobile. Keeps the order given. */
async function resolveParents(conn, schoolId, guardians) {
  const resolved = guardians.map((g) => ({ ...g }));
  const chosen = resolved.filter((g) => g.parentId);
  const parents = await lockParents(
    conn,
    schoolId,
    chosen.map((g) => g.parentId),
  );
  for (const guardian of chosen) guardian.mobile = parents.get(guardian.parentId).mobile;
  // STU-BR-84: only the first guardian's address, and only where there is none.
  const [first] = resolved;
  if (first.parentId && first.address && parents.get(first.parentId).address === null) {
    await conn.query('UPDATE parents SET address = ? WHERE id = ? AND address IS NULL', [
      first.address,
      first.parentId,
    ]);
  }
  if (!first.mobile) throw new Refused('mobile_needed'); // STU-BR-22
  const added = resolved
    .filter((g) => !g.parentId)
    .sort((a, b) => (a.mobile ?? '').localeCompare(b.mobile ?? ''));
  for (const guardian of added) {
    const { id, existing } = await insertParent(conn, schoolId, guardian);
    if (existing) throw new Refused('mobile_in_use', { parentName: existing.full_name });
    guardian.parentId = id;
  }
  return resolved;
}

// ---------- registration ----------

/** Student, guardians, first placement. Takes the section's, then the counter's lock. */
async function createStudent(
  conn,
  { schoolId, userId, academicSessionId, sectionId, student, guardians, clock },
) {
  const section = (await lockSections(conn, schoolId, [sectionId])).get(sectionId);
  const today = await schoolToday(conn, schoolId, clock);
  const session = await sessionToEnter(conn, schoolId, academicSessionId, today);
  // STU-BR-79, and STU-BR-37 for an import.
  if (section.academic_session_id !== session.id) throw new Refused('choose_class_again');
  const roll = await takeSeat(conn, section, today);
  const { code } = await rowOf(conn, 'SELECT code FROM schools WHERE id = ?', [schoolId]);
  const year = Number(session.starts_on.slice(0, 4));
  const number = await giveNumber(conn, schoolId, 'admission', year);
  const admissionNumber = `${code}-${year}-${number}`;
  const [{ insertId: studentId }] = await conn.query(
    `INSERT INTO students (school_id, admission_session_id, admission_number, full_name,
       date_of_birth, gender, blood_group, nationality, mother_tongue, previous_school,
       admission_date, last_changed_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      schoolId,
      session.id,
      admissionNumber,
      student.fullName,
      student.dateOfBirth,
      student.gender ?? 'female',
      student.bloodGroup ?? null,
      student.nationality ?? null,
      student.motherTongue ?? null,
      student.previousSchool ?? null,
      today > session.starts_on ? today : session.starts_on, // STU-BR-17
      userId,
    ],
  );
  // STU-BR-24 to 26: the first guardian is the primary contact, the next one with a mobile gets app
  // access too.
  const second = guardians.slice(1).find((g) => g.mobile);
  const slotOf = (guardian) => {
    if (guardian === guardians[0]) return 1;
    return guardian === second ? 2 : null;
  };
  for (const guardian of guardians) {
    await conn.query(
      `INSERT INTO student_guardians (school_id, student_id, parent_id, relationship,
         app_access_slot, last_changed_by_user_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        schoolId,
        studentId,
        guardian.parentId,
        guardian.relationship ?? 'mother',
        slotOf(guardian),
        userId,
      ],
    );
  }
  await insertPlacement(conn, { schoolId, studentId, sectionId, roll, startsOn: today, userId });
  return { studentId, admissionNumber, roll };
}

const insertPlacement = (
  conn,
  { schoolId, studentId, sectionId, roll, startsOn, endsBefore = null, userId },
) =>
  conn.query(
    `INSERT INTO student_enrolments (school_id, student_id, section_id, roll_number, starts_on,
       ends_before, placed_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [schoolId, studentId, sectionId, roll, startsOn, endsBefore, userId],
  );

/**
 * Register without a saved draft. `academicSessionId` may be left out (the current session), and
 * `confirmed` is what the person saw in the warning and continued with (STU-BR-80).
 */
export function register(conn, { student, guardians, confirmed, ...request }) {
  const { schoolId } = request;
  return inTransaction(conn, async () => {
    const child = { ...student, fullName: personName(student.fullName) };
    const parents = await resolveParents(conn, schoolId, guardians);
    await refuseDuplicate(conn, { schoolId, ...child, confirmed });
    return createStudent(conn, { ...request, student: child, guardians: parents });
  });
}

/** Locks a draft that is not older than 90 days, and compares the version if one is given. */
async function lockDraft(conn, schoolId, draftId, version) {
  const draft = await rowOf(
    conn,
    `SELECT * FROM student_drafts WHERE id = ? AND school_id = ?
       AND last_changed_at > UTC_TIMESTAMP() - INTERVAL 90 DAY FOR UPDATE`,
    [draftId, schoolId],
  );
  if (!draft) throw new Refused('not_found');
  if (version !== undefined && draft.version !== version) throw new Refused('record_changed');
  return draft;
}

/** Register a saved draft: one student, and the draft is gone (STU-BR-68, STU-BR-73). */
export function registerDraft(conn, { schoolId, userId, draftId, version, confirmed, clock }) {
  return inTransaction(conn, async () => {
    const draft = await lockDraft(conn, schoolId, draftId, version);
    const typed = await rowsOf(
      conn,
      `SELECT parent_id AS parentId, relationship, full_name AS fullName, mobile, email, occupation,
              address
       FROM student_draft_guardians WHERE school_id = ? AND draft_id = ? ORDER BY position`,
      [schoolId, draftId],
    );
    const child = { fullName: personName(draft.full_name), dateOfBirth: draft.date_of_birth };
    const guardians = await resolveParents(conn, schoolId, typed);
    await refuseDuplicate(conn, { schoolId, ...child, draftId, confirmed });
    const result = await createStudent(conn, {
      schoolId,
      userId,
      academicSessionId: draft.academic_session_id,
      sectionId: draft.section_id,
      student: {
        ...child,
        gender: draft.gender,
        bloodGroup: draft.blood_group,
        nationality: draft.nationality,
        motherTongue: draft.mother_tongue,
        previousSchool: draft.previous_school,
      },
      guardians,
      clock,
    });
    // STU-BR-53: the tick of step 4 verifies the files.
    await conn.query(
      `UPDATE student_documents
       SET student_id = ?, draft_id = NULL, verified_at = IF(?, UTC_TIMESTAMP(), NULL),
           verified_by_user_id = IF(?, ?, NULL)
       WHERE school_id = ? AND draft_id = ?`,
      [
        result.studentId,
        draft.originals_verified,
        draft.originals_verified,
        userId,
        schoolId,
        draftId,
      ],
    );
    await conn.query('DELETE FROM student_drafts WHERE id = ? AND school_id = ?', [
      draftId,
      schoolId,
    ]);
    return result;
  });
}

// ---------- saves with a version ----------

/** "Save as draft" on a saved draft: compare and raise the version in one UPDATE (STU-BR-72). */
export function saveDraft(conn, { schoolId, userId, draftId, version, fullName }) {
  return inTransaction(conn, async () => {
    const [{ affectedRows }] = await conn.query(
      `UPDATE student_drafts
       SET full_name = ?, version = version + 1, last_changed_at = UTC_TIMESTAMP(),
           last_changed_by_user_id = ?
       WHERE id = ? AND school_id = ? AND version = ?
         AND last_changed_at > UTC_TIMESTAMP() - INTERVAL 90 DAY`,
      [personName(fullName), userId, draftId, schoolId, version],
    );
    if (affectedRows !== 1) {
      await lockDraft(conn, schoolId, draftId, version); // not_found or record_changed
      throw new Refused('record_changed');
    }
    return version + 1;
  });
}

/** "Edit student" (STU-BR-72, STU-BR-45). */
export function editStudent(conn, { schoolId, userId, studentId, version, fullName, clock }) {
  return inTransaction(conn, async () => {
    await lockStudent(conn, schoolId, studentId);
    await refuseIfLeft(conn, studentId, await schoolToday(conn, schoolId, clock));
    const [{ affectedRows }] = await conn.query(
      `UPDATE students
       SET full_name = ?, version = version + 1, last_changed_at = UTC_TIMESTAMP(),
           last_changed_by_user_id = ?
       WHERE id = ? AND school_id = ? AND version = ?`,
      [personName(fullName), userId, studentId, schoolId, version],
    );
    if (affectedRows !== 1) throw new Refused('record_changed');
    return version + 1;
  });
}

/**
 * Makes a linked guardian the primary contact (STU-BR-26, 27, 65, 75). The new one gets slot 1, the
 * previous one slot 2, everyone else none. The unique index is checked row by row, so the slots are
 * cleared first. Every row whose slot changes records who did it (STU-BR-85).
 *
 * Whoever gives a slot locks the parents first. The triggers that want a mobile for app access read
 * without a lock, so without this a mobile could be cleared in the same moment (clearParentMobile).
 */
export function makePrimaryContact(
  conn,
  { schoolId, userId, studentId, guardiansVersion, guardianId, clock },
) {
  return inTransaction(conn, async () => {
    await lockStudent(conn, schoolId, studentId);
    await refuseIfLeft(conn, studentId, await schoolToday(conn, schoolId, clock));
    const [{ affectedRows }] = await conn.query(
      `UPDATE students SET guardians_version = guardians_version + 1
       WHERE id = ? AND school_id = ? AND guardians_version = ?`,
      [studentId, schoolId, guardiansVersion],
    );
    if (affectedRows !== 1) throw new Refused('record_changed');
    const links = await rowsOf(
      conn,
      `SELECT id, parent_id AS parentId, app_access_slot AS slot FROM student_guardians
       WHERE school_id = ? AND student_id = ?`,
      [schoolId, studentId],
    );
    const chosen = links.find((l) => l.id === guardianId);
    if (!chosen) throw new Refused('not_found');
    const previous = links.find((l) => l.slot === 1);
    if (previous.id === guardianId) return;
    const parents = await lockParents(conn, schoolId, [chosen.parentId, previous.parentId]);
    const { mobile, full_name: parentName } = parents.get(chosen.parentId);
    if (!mobile) throw new Refused('mobile_needed', { parentName }); // STU-BR-65
    await freePrimarySlot(conn, { schoolId, userId, studentId, previousId: previous.id });
    await setSlot(conn, { userId, id: guardianId, slot: 1 });
  });
}

const setSlot = (conn, { userId, id, slot }) =>
  conn.query(
    `UPDATE student_guardians
     SET app_access_slot = ?, last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = ?
     WHERE id = ?`,
    [slot, userId, id],
  );

/** STU-BR-27: the previous primary contact moves to slot 2, whoever had slot 2 loses it. */
async function freePrimarySlot(conn, { schoolId, userId, studentId, previousId }) {
  await conn.query(
    `UPDATE student_guardians
     SET app_access_slot = NULL, last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = ?
     WHERE school_id = ? AND student_id = ? AND app_access_slot IS NOT NULL`,
    [userId, schoolId, studentId],
  );
  await setSlot(conn, { userId, id: previousId, slot: 2 });
}

/**
 * Links an existing parent to a student (part 2). An empty slot 2 goes to the new guardian only, if
 * the parent has a mobile, and no other row changes (STU-BR-26, PAR-BR-43). With `asPrimaryContact`
 * it follows STU-BR-27, and only then the version is checked, because only then something is replaced
 * (db.md, "Two people, one record"). The mark "No app access" (STU-BR-93) has no column yet: the
 * Parents module adds its check here, for any child of the school, under the parent's lock.
 */
export function linkGuardian(
  conn,
  {
    schoolId,
    userId,
    studentId,
    parentId,
    relationship,
    asPrimaryContact = false,
    guardiansVersion,
    clock,
  },
) {
  return inTransaction(conn, async () => {
    await lockStudent(conn, schoolId, studentId);
    await refuseIfLeft(conn, studentId, await schoolToday(conn, schoolId, clock));
    const [{ affectedRows }] = await conn.query(
      `UPDATE students SET guardians_version = guardians_version + 1
       WHERE id = ? AND school_id = ? AND (? = 0 OR guardians_version = ?)`,
      [studentId, schoolId, asPrimaryContact ? 1 : 0, guardiansVersion ?? 0],
    );
    if (affectedRows !== 1) throw new Refused('record_changed');
    const links = await rowsOf(
      conn,
      `SELECT id, parent_id AS parentId, app_access_slot AS slot FROM student_guardians
       WHERE school_id = ? AND student_id = ?`,
      [schoolId, studentId],
    );
    if (links.some((l) => l.parentId === parentId)) throw new Refused('already_linked');
    const previous = links.find((l) => l.slot === 1);
    const parents = await lockParents(
      conn,
      schoolId,
      asPrimaryContact ? [parentId, previous.parentId] : [parentId],
    );
    const { mobile, full_name: parentName } = parents.get(parentId);
    let slot = null;
    if (asPrimaryContact) {
      if (!mobile) throw new Refused('mobile_needed', { parentName }); // STU-BR-22
      await freePrimarySlot(conn, { schoolId, userId, studentId, previousId: previous.id });
      slot = 1;
    } else if (mobile && !links.some((l) => l.slot === 2)) {
      slot = 2;
    }
    const [{ insertId }] = await conn.query(
      `INSERT INTO student_guardians (school_id, student_id, parent_id, relationship,
         app_access_slot, last_changed_by_user_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [schoolId, studentId, parentId, relationship, slot, userId],
    );
    return { guardianId: insertId };
  });
}

/**
 * For the Parents module (STU-BR-66): clears the mobile of a parent without app access. It locks the
 * parent and only then looks for app access. Together with the lock in makePrimaryContact one of the
 * two always sees what the other did.
 */
export function clearParentMobile(conn, { schoolId, parentId }) {
  return inTransaction(conn, async () => {
    await lockParents(conn, schoolId, [parentId]);
    const inUse = await rowOf(
      conn,
      `SELECT id FROM student_guardians
       WHERE school_id = ? AND parent_id = ? AND app_access_slot IS NOT NULL LIMIT 1`,
      [schoolId, parentId],
    );
    if (inUse) throw new Refused('mobile_needed');
    await conn.query('UPDATE parents SET mobile = NULL WHERE id = ?', [parentId]);
  });
}

// ---------- class change ----------

const deletePlacement = (conn, id) =>
  conn.query('DELETE FROM student_enrolments WHERE id = ?', [id]);
const endPlacement = (conn, id, endsBefore) =>
  conn.query('UPDATE student_enrolments SET ends_before = ? WHERE id = ?', [endsBefore, id]);

/**
 * Locks the student, then every section where the student has a held seat and the new one, then
 * works out today. Nobody else writes the student's placements meanwhile, except releasing an
 * expired seat, which needs a section's lock.
 */
async function lockPlacements(conn, { schoolId, studentId, sectionId, clock }) {
  await lockStudent(conn, schoolId, studentId);
  const held = (await placementsOf(conn, schoolId, studentId)).filter((p) => p.is_seat_held);
  const sections = await lockSections(conn, schoolId, [
    ...held.map((p) => p.section_id),
    ...(sectionId ? [sectionId] : []),
  ]);
  const today = await schoolToday(conn, schoolId, clock);
  return { sections, today, placements: await placementsOf(conn, schoolId, studentId) };
}

/**
 * The placement of today, its session, and the class change that waits. A waiting class change is a
 * future placement in the SAME session. A future placement in another session is a promotion, which a
 * class change and its undo never touch. `endsBefore` is where this session's line ends: NULL, or the
 * first day of the promotion.
 */
async function placementsInSession(conn, { sections, placements, today }) {
  const current = placementOn(placements, today);
  const session = await sessionOf(conn, current);
  const waiting = placements.find(
    (p) => p.starts_on > today && sections.get(p.section_id)?.academic_session_id === session.id,
  );
  return { current, session, waiting, endsBefore: (waiting ?? current).ends_before };
}

/** Class change on `startsOn`, today or later (STU-BR-42, 43, 81, 86). Replaces a waiting one. */
export function changeClass(
  conn,
  { schoolId, userId, studentId, sectionId, startsOn: requested, clock },
) {
  return inTransaction(conn, async () => {
    const locked = await lockPlacements(conn, { schoolId, studentId, sectionId, clock });
    const { sections, today } = locked;
    await refuseIfLeft(conn, studentId, today);
    const startsOn = requested ?? today;
    if (startsOn < today) throw new Refused('date_in_past');
    const { current, session, waiting, endsBefore } = await placementsInSession(conn, locked);
    if (current.section_id === sectionId) throw new Refused('same_section');
    const section = sections.get(sectionId);
    if (section.academic_session_id !== session.id) throw new Refused('other_session');
    if (startsOn > session.ends_on || (endsBefore && startsOn >= endsBefore)) {
      throw new Refused('after_session');
    }

    if (waiting) await deletePlacement(conn, waiting.id);
    // A placement that began today never counted for a whole day, so it is not kept.
    if (current.starts_on === startsOn) await deletePlacement(conn, current.id);
    else await endPlacement(conn, current.id, startsOn);
    const roll = await takeSeat(conn, section, today);
    const placement = { schoolId, studentId, sectionId, roll, startsOn, endsBefore, userId };
    await insertPlacement(conn, placement);
    return roll;
  });
}

/** Undo a waiting class change, until its date arrives (STU-BR-43). */
export function undoClassChange(conn, { schoolId, studentId, clock }) {
  return inTransaction(conn, async () => {
    const locked = await lockPlacements(conn, { schoolId, studentId, clock });
    await refuseIfLeft(conn, studentId, locked.today);
    const { current, waiting, endsBefore } = await placementsInSession(conn, locked);
    if (!waiting) throw new Refused('nothing_to_undo');
    await deletePlacement(conn, waiting.id);
    await endPlacement(conn, current.id, endsBefore);
  });
}

// ---------- transfer ----------

/**
 * Confirm a transfer (STU-BR-44, 46, 87). Writes nothing in the placements. The last day is checked
 * again after the number, because the counter can make the request wait past midnight.
 */
export function confirmTransfer(conn, { schoolId, userId, studentId, lastDay, issueTc, clock }) {
  return inTransaction(conn, async () => {
    await lockStudent(conn, schoolId, studentId);
    const checkLastDay = async () => {
      const today = await schoolToday(conn, schoolId, clock);
      await refuseIfLeft(conn, studentId, today);
      if (lastDay < today) throw new Refused('date_in_past');
      const placements = await placementsOf(conn, schoolId, studentId);
      const session = await sessionOf(conn, placementOn(placements, today));
      // If the session is over, only today is possible.
      if (lastDay > today && lastDay > session.ends_on) throw new Refused('after_session');
    };
    await checkLastDay();
    if (await openTransfer(conn, studentId)) throw new Refused('transfer_exists');
    const year = Number(lastDay.slice(0, 4));
    let tcNumber = null;
    if (issueTc) {
      tcNumber = `TC-${year}-${await giveNumber(conn, schoolId, 'transfer_certificate', year)}`;
      await checkLastDay();
    }
    const [{ insertId }] = await conn.query(
      `INSERT INTO student_transfers (school_id, student_id, last_day, reason, tc_number,
         confirmed_by_user_id) VALUES (?, ?, ?, 'other', ?, ?)`,
      [schoolId, studentId, lastDay, tcNumber, userId],
    );
    return { transferId: insertId, tcNumber };
  });
}

/**
 * Cancel a transfer up to and including its last day (STU-BR-47). It takes the sections' locks too,
 * so a seat is never released by someone else in the same moment that it is kept.
 */
export function cancelTransfer(conn, { schoolId, userId, studentId, clock }) {
  return inTransaction(conn, async () => {
    const { today } = await lockPlacements(conn, { schoolId, studentId, clock });
    const transfer = await openTransfer(conn, studentId);
    if (!transfer) throw new Refused('not_found');
    if (transfer.last_day < today) throw new Refused('student_left');
    await conn.query(
      `UPDATE student_transfers SET cancelled_at = UTC_TIMESTAMP(), cancelled_by_user_id = ?
       WHERE id = ?`,
      [userId, transfer.id],
    );
  });
}

// ---------- documents ----------

/**
 * Attach a temporary upload once (STU-BR-71): own, not attached yet, younger than 24 hours. The student
 * or draft is locked first, so nothing is attached to a student who left (STU-BR-83) or to a draft that
 * is registered in the same moment.
 */
export function attachUpload(conn, { schoolId, userId, documentId, draftId, studentId, clock }) {
  return inTransaction(conn, async () => {
    if (studentId) {
      await lockStudent(conn, schoolId, studentId);
      await refuseIfLeft(conn, studentId, await schoolToday(conn, schoolId, clock));
    } else {
      await lockDraft(conn, schoolId, draftId);
    }
    const [{ affectedRows }] = await conn.query(
      `UPDATE student_documents SET draft_id = ?, student_id = ?
       WHERE id = ? AND school_id = ? AND uploaded_by_user_id = ?
         AND student_id IS NULL AND draft_id IS NULL
         AND created_at > UTC_TIMESTAMP() - INTERVAL 24 HOUR`,
      [draftId ?? null, studentId ?? null, documentId, schoolId, userId],
    );
    if (affectedRows !== 1) throw new Refused('upload_not_found');
  });
}

// ---------- import ----------

// STU-BR-90: one time limit for the whole import, from the upload. It is read, not executed: after it
// nothing more is imported, also if the clean-up has not run yet.
const IN_TIME = 'created_at > UTC_TIMESTAMP() - INTERVAL 24 HOUR';

// These concern the whole import, not one row of it.
const NOT_A_ROW_ERROR = ['import_not_found', 'import_over', 'try_again'];
// The CSV column that an error of a row belongs to.
const COLUMN_OF = {
  section_not_found: 'section',
  choose_class_again: 'section', // the section is not in the chosen session
  section_full: 'section',
  session_over: 'section',
  session_not_open: 'section',
  mobile_in_use: 'parent_mobile',
};

/**
 * One row of an import (STU-BR-35 to 37, 40). `rowNumber` counts the students from 1. A refused row
 * leaves nothing behind and is added to the errors, in a second transaction that counts the row only if
 * no other process did it meanwhile. Returns null when another process already did this row.
 */
export async function importRow(conn, row) {
  try {
    return await createFromRow(conn, row);
  } catch (error) {
    if (!(error instanceof Refused) || NOT_A_ROW_ERROR.includes(error.code)) throw error;
    return recordRowError(conn, row, error);
  }
}

const recordRowError = (conn, { importId, rowNumber, student }, { code, details }) =>
  inTransaction(conn, async () => {
    const [{ affectedRows }] = await conn.query(
      `UPDATE student_imports SET processed_rows = processed_rows + 1
       WHERE id = ? AND status = 'importing' AND processed_rows = ? AND ${IN_TIME}`,
      [importId, rowNumber - 1],
    );
    if (affectedRows !== 1) return null;
    await conn.query(
      `INSERT INTO student_import_errors (import_id, row_in_file, student_name, column_name, message)
       VALUES (?, ?, ?, ?, ?)`,
      [
        importId,
        rowNumber + 1, // the line people see in the file: the headers are line 1
        student.fullName,
        details.column ?? COLUMN_OF[code] ?? 'first_name',
        code, // the service stores the finished text here
      ],
    );
    return { error: code };
  });

function createFromRow(conn, { importId, rowNumber, sectionId, student, guardian, clock }) {
  return inTransaction(conn, async () => {
    const job = await rowOf(
      conn,
      `SELECT *, ${IN_TIME} AS inTime FROM student_imports WHERE id = ? FOR UPDATE`,
      [importId],
    );
    if (!job || job.status !== 'importing') throw new Refused('import_not_found');
    if (!job.inTime) throw new Refused('import_over');
    if (job.processed_rows !== rowNumber - 1) return null;
    const schoolId = job.school_id;
    const child = { ...student, fullName: personName(student.fullName) };
    const parentName = personName(guardian.fullName, 'parent_name');
    const { id, existing } = await insertParent(conn, schoolId, guardian);
    const parentId = id ?? existing.id;
    if (existing) {
      const parent = await rowOf(
        conn,
        `SELECT full_name AS name, mobile, full_name COLLATE utf8mb4_0900_as_ci = ? AS sameName
         FROM parents WHERE id = ? FOR UPDATE`,
        [parentName, parentId],
      );
      // Found without a lock: the Parents module may have corrected the number meanwhile.
      if (parent?.mobile !== guardian.mobile) throw new StartAgain();
      if (!parent.sameName) throw new Refused('mobile_in_use', { parentName: parent.name });
      // Under the parent's lock, so that two imports of one child cannot both pass.
      const same = await rowOf(
        conn,
        `SELECT s.admission_number AS admissionNumber FROM student_guardians g
         JOIN students s ON s.school_id = g.school_id AND s.id = g.student_id
         WHERE g.school_id = ? AND g.parent_id = ? AND s.date_of_birth = ?
           AND s.full_name = ? AND s.full_name COLLATE utf8mb4_0900_as_ci = ?`,
        [schoolId, parentId, child.dateOfBirth, child.fullName, child.fullName],
      );
      if (same) throw new Refused('already_registered', same);
    }
    const result = await createStudent(conn, {
      schoolId,
      userId: job.created_by_user_id,
      academicSessionId: job.academic_session_id,
      sectionId,
      student: child,
      guardians: [{ ...guardian, parentId }],
      clock,
    });
    await conn.query(
      `UPDATE student_imports
       SET processed_rows = processed_rows + 1, imported_rows = imported_rows + 1 WHERE id = ?`,
      [importId],
    );
    return result;
  });
}

/**
 * The clean-up job of STU-BR-41 and 90: an import that is not finished 24 hours after the upload
 * failed at that moment, whatever it was doing. Returns the storage keys of the CSV files to delete
 * after this. The students and the errors stay.
 */
export async function failOldImports(conn) {
  const open = "status NOT IN ('finished', 'failed')";
  const old = await rowsOf(
    conn,
    `SELECT id FROM student_imports WHERE ${open} AND NOT (${IN_TIME})`,
  );
  const storageKeys = [];
  for (const { id } of old) {
    await inTransaction(conn, async () => {
      const job = await rowOf(
        conn,
        `SELECT storage_key AS storageKey FROM student_imports WHERE id = ? AND ${open} FOR UPDATE`,
        [id],
      );
      if (!job) return;
      await conn.query(
        `UPDATE student_imports
         SET status = 'failed', finished_at = created_at + INTERVAL 24 HOUR, storage_key = NULL,
             claimed_until = NULL
         WHERE id = ?`,
        [id],
      );
      if (job.storageKey) storageKeys.push(job.storageKey);
    });
  }
  return storageKeys;
}

// ---------- list ----------

const LIST_SORTS = {
  student: 's.full_name, s.id',
  class: 'g.level, sec.name, s.full_name, s.id',
  guardian: 'p.full_name, s.id',
};

/**
 * "Student list" in db.md. The filter keeps only students enrolled today, so the class is today's.
 * `teacherId`: only the section of this class teacher, in the current session (STU-BR-03, 78).
 */
export function studentListQuery({
  schoolId,
  today,
  teacherId,
  sort = 'student',
  search,
  page = 1,
  count,
}) {
  const params = [today, today, schoolId, today];
  let where = 's.school_id = ? AND (t.id IS NULL OR t.last_day >= ?)';
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    where += ' AND (s.full_name LIKE ? OR s.admission_number LIKE ?)';
    params.push(like, like);
  }
  if (teacherId) {
    where += ` AND sec.class_teacher_user_id = ?
      AND sec.academic_session_id = (SELECT id FROM academic_sessions WHERE current_school_id = ?)`;
    params.push(teacherId, schoolId);
  }
  const columns = count
    ? 'COUNT(*) AS total'
    : `s.id, s.full_name, s.admission_number, s.admission_date, g.level, sec.name AS section_name,
       e.roll_number, p.full_name AS guardian_name, p.mobile, t.last_day`;
  const order = count ? '' : ` ORDER BY ${LIST_SORTS[sort]} LIMIT 25 OFFSET ${(page - 1) * 25}`;
  return {
    sql: `SELECT ${columns}
      FROM students s
      LEFT JOIN student_transfers t ON t.open_student_id = s.id
      JOIN student_enrolments e ON e.school_id = s.school_id AND e.student_id = s.id
        AND e.starts_on <= ? AND (e.ends_before IS NULL OR e.ends_before > ?)
      JOIN sections sec ON sec.school_id = e.school_id AND sec.id = e.section_id
      JOIN grades g ON g.school_id = sec.school_id AND g.id = sec.grade_id
      JOIN student_guardians sg ON sg.student_id = s.id AND sg.app_access_slot = 1
      JOIN parents p ON p.school_id = sg.school_id AND p.id = sg.parent_id
      WHERE ${where}${order}`,
    params,
  };
}
