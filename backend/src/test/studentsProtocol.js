/**
 * REFERENCE FOR STAGE 5 (backend of the students module), used only by tests.
 *
 * The locks, transactions and statements of docs/modules/students/db.md ("Two people, one record",
 * "How date rules take effect", "Locks and transactions", "Student list") in their smallest form, so
 * that the concurrency tests prove the documented protocol and not something else. The services of
 * stage 5 follow the same order and statements with Sequelize, and add what is left out here: Joi,
 * permissions, messages, the duplicate warning, files on disk and logging.
 *
 * Every function takes a mysql2 connection of its own (timezone 'Z', dateStrings ['DATE']) and an
 * optional clock: a function that returns the current instant. Without it the database's clock is
 * used, so that several servers agree.
 */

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
const DUPLICATE = 1062;
// Unique numbers the server chooses itself: a collision means "choose again", so the whole
// transaction is repeated once. The seat and counter locks make it unlikely.
const CHOSEN_NUMBERS =
  /uq_student_enrolments_school_id_section_id_held_roll_number|uq_students_school_id_admission_number|uq_student_transfers_school_id_tc_number/;

const isRetryable = (error) =>
  error.errno === DEADLOCK ||
  (error.errno === DUPLICATE && CHOSEN_NUMBERS.test(error.sqlMessage ?? ''));

/** Counts retries, so tests can report them. */
export const retryStats = { retries: 0 };

/** One READ COMMITTED transaction; repeated once after a deadlock or a collision on a number. */
export async function inTransaction(conn, work) {
  for (let attempt = 1; ; attempt += 1) {
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    try {
      const result = await work();
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback();
      if (attempt > 1 || !isRetryable(error)) throw error;
      retryStats.retries += 1;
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
    if (!section) throw new Refused('not_found');
    sections.set(id, section);
  }
  return sections;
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

/** "Giving a number". The counter row stays locked until the transaction ends. */
export async function giveNumber(conn, schoolId, counter, year) {
  await conn.query(
    `INSERT INTO school_counters (school_id, counter, year, last_number) VALUES (?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE last_number = last_number + 1`,
    [schoolId, counter, year],
  );
  const { last } = await rowOf(
    conn,
    'SELECT last_number AS last FROM school_counters WHERE school_id = ? AND counter = ? AND year = ?',
    [schoolId, counter, year],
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
      'INSERT INTO parents (school_id, full_name, mobile, email, address) VALUES (?, ?, ?, ?, ?)',
      [
        schoolId,
        guardian.fullName,
        guardian.mobile ?? null,
        guardian.email ?? null,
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
  const chosen = resolved.filter((g) => g.parentId).sort((a, b) => a.parentId - b.parentId);
  for (const guardian of chosen) {
    const parent = await rowOf(
      conn,
      'SELECT * FROM parents WHERE id = ? AND school_id = ? FOR UPDATE',
      [guardian.parentId, schoolId],
    );
    if (!parent) throw new Refused('not_found');
    guardian.mobile = parent.mobile;
    // STU-BR-84: an address is added only where there is none.
    if (guardian.address && parent.address === null) {
      await conn.query('UPDATE parents SET address = ? WHERE id = ? AND address IS NULL', [
        guardian.address,
        parent.id,
      ]);
    }
  }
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
async function createStudent(conn, { schoolId, userId, sectionId, student, guardians, clock }) {
  const section = (await lockSections(conn, schoolId, [sectionId])).get(sectionId);
  const today = await schoolToday(conn, schoolId, clock);
  const roll = await takeSeat(conn, section, today);
  const session = await rowOf(
    conn,
    `SELECT s.starts_on, sc.code FROM academic_sessions s JOIN schools sc ON sc.id = s.school_id
     WHERE s.id = ? AND s.school_id = ?`,
    [section.academic_session_id, schoolId],
  );
  const year = Number(session.starts_on.slice(0, 4));
  const number = await giveNumber(conn, schoolId, 'admission', year);
  const admissionNumber = `${session.code}-${year}-${number}`;
  const [{ insertId: studentId }] = await conn.query(
    `INSERT INTO students (school_id, admission_session_id, admission_number, full_name,
       date_of_birth, gender, nationality, admission_date, last_changed_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      schoolId,
      section.academic_session_id,
      admissionNumber,
      student.fullName,
      student.dateOfBirth,
      student.gender ?? 'female',
      student.nationality ?? null,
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

const insertPlacement = (conn, { schoolId, studentId, sectionId, roll, startsOn, userId }) =>
  conn.query(
    `INSERT INTO student_enrolments (school_id, student_id, section_id, roll_number, starts_on,
       placed_by_user_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [schoolId, studentId, sectionId, roll, startsOn, userId],
  );

/** Register without a saved draft. */
export function register(conn, { schoolId, userId, sectionId, student, guardians, clock }) {
  return inTransaction(conn, async () => {
    const parents = await resolveParents(conn, schoolId, guardians);
    return createStudent(conn, { schoolId, userId, sectionId, student, guardians: parents, clock });
  });
}

async function lockDraft(conn, schoolId, draftId, version) {
  const draft = await rowOf(
    conn,
    `SELECT * FROM student_drafts WHERE id = ? AND school_id = ?
       AND last_changed_at > UTC_TIMESTAMP() - INTERVAL 90 DAY FOR UPDATE`,
    [draftId, schoolId],
  );
  if (!draft) throw new Refused('not_found');
  if (draft.version !== version) throw new Refused('record_changed');
  return draft;
}

/** Register a saved draft: one student, and the draft is gone (STU-BR-68, STU-BR-73). */
export function registerDraft(conn, { schoolId, userId, draftId, version, clock }) {
  return inTransaction(conn, async () => {
    const draft = await lockDraft(conn, schoolId, draftId, version);
    const typed = await rowsOf(
      conn,
      `SELECT parent_id AS parentId, relationship, full_name AS fullName, mobile, email, address
       FROM student_draft_guardians WHERE school_id = ? AND draft_id = ? ORDER BY position`,
      [schoolId, draftId],
    );
    const guardians = await resolveParents(conn, schoolId, typed);
    const result = await createStudent(conn, {
      schoolId,
      userId,
      sectionId: draft.section_id,
      student: {
        fullName: draft.full_name,
        dateOfBirth: draft.date_of_birth,
        gender: draft.gender,
        nationality: draft.nationality,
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
      [fullName, userId, draftId, schoolId, version],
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
      [fullName, userId, studentId, schoolId, version],
    );
    if (affectedRows !== 1) throw new Refused('record_changed');
    return version + 1;
  });
}

/**
 * Makes a linked guardian the primary contact (STU-BR-26, 27, 65, 75). The new one gets slot 1, the
 * previous one slot 2, everyone else none. The unique index is checked row by row, so the slots are
 * cleared first. Every row whose slot changes records who did it (STU-BR-85).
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
      `SELECT id, app_access_slot AS slot FROM student_guardians
       WHERE school_id = ? AND student_id = ?`,
      [schoolId, studentId],
    );
    if (!links.some((l) => l.id === guardianId)) throw new Refused('not_found');
    const previous = links.find((l) => l.slot === 1);
    if (previous.id === guardianId) return;
    await conn.query(
      `UPDATE student_guardians
       SET app_access_slot = NULL, last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = ?
       WHERE school_id = ? AND student_id = ? AND app_access_slot IS NOT NULL`,
      [userId, schoolId, studentId],
    );
    for (const [id, slot] of [
      [previous.id, 2],
      [guardianId, 1],
    ]) {
      await conn.query(
        `UPDATE student_guardians
         SET app_access_slot = ?, last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = ?
         WHERE id = ?`,
        [slot, userId, id],
      );
    }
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

/** Class change on `startsOn`, today or later (STU-BR-42, 43, 81). Replaces a waiting one. */
export function changeClass(
  conn,
  { schoolId, userId, studentId, sectionId, startsOn: requested, clock },
) {
  return inTransaction(conn, async () => {
    const { sections, today, placements } = await lockPlacements(conn, {
      schoolId,
      studentId,
      sectionId,
      clock,
    });
    await refuseIfLeft(conn, studentId, today);
    const startsOn = requested ?? today;
    if (startsOn < today) throw new Refused('date_in_past');
    const current = placementOn(placements, today);
    const waiting = placements.find((p) => p.starts_on > today);
    if (current.section_id === sectionId) throw new Refused('same_section');
    const section = sections.get(sectionId);
    const session = sections.get(current.section_id).academic_session_id;
    if (section.academic_session_id !== session) throw new Refused('other_session');

    if (waiting) await deletePlacement(conn, waiting.id);
    // A placement that began today never counted for a whole day, so it is not kept.
    if (current.starts_on === startsOn) await deletePlacement(conn, current.id);
    else await endPlacement(conn, current.id, startsOn);
    const roll = await takeSeat(conn, section, today);
    await insertPlacement(conn, { schoolId, studentId, sectionId, roll, startsOn, userId });
    return roll;
  });
}

/** Undo a waiting class change, until its date arrives (STU-BR-43). */
export function undoClassChange(conn, { schoolId, studentId, clock }) {
  return inTransaction(conn, async () => {
    const { today, placements } = await lockPlacements(conn, { schoolId, studentId, clock });
    await refuseIfLeft(conn, studentId, today);
    const waiting = placements.find((p) => p.starts_on > today);
    if (!waiting) throw new Refused('nothing_to_undo');
    await deletePlacement(conn, waiting.id);
    await endPlacement(conn, placementOn(placements, today).id, null);
  });
}

// ---------- transfer ----------

/** Confirm a transfer (STU-BR-44, 46). Writes nothing in the placements. */
export function confirmTransfer(conn, { schoolId, userId, studentId, lastDay, issueTc, clock }) {
  return inTransaction(conn, async () => {
    await lockStudent(conn, schoolId, studentId);
    const today = await schoolToday(conn, schoolId, clock);
    if (await openTransfer(conn, studentId)) throw new Refused('transfer_exists');
    if (lastDay < today) throw new Refused('date_in_past');
    const year = Number(lastDay.slice(0, 4));
    const tcNumber = issueTc
      ? `TC-${year}-${await giveNumber(conn, schoolId, 'transfer_certificate', year)}`
      : null;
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

/** Attach a temporary upload once (STU-BR-71): own, not attached yet, younger than 24 hours. */
export async function attachUpload(conn, { schoolId, userId, documentId, draftId, studentId }) {
  const [{ affectedRows }] = await conn.query(
    `UPDATE student_documents SET draft_id = ?, student_id = ?
     WHERE id = ? AND school_id = ? AND uploaded_by_user_id = ?
       AND student_id IS NULL AND draft_id IS NULL
       AND created_at > UTC_TIMESTAMP() - INTERVAL 24 HOUR`,
    [draftId ?? null, studentId ?? null, documentId, schoolId, userId],
  );
  if (affectedRows !== 1) throw new Refused('upload_not_found');
}

// ---------- import ----------

/**
 * One row of an import (STU-BR-35 to 37, 40). A refused row leaves nothing behind and is added to the
 * errors, in a second transaction that counts the row only if no other process did it meanwhile.
 * Returns null when another process already did this row.
 */
export async function importRow(conn, row) {
  try {
    return await createFromRow(conn, row);
  } catch (error) {
    if (!(error instanceof Refused) || error.code === 'not_found') throw error;
    return recordRowError(conn, row, error.code);
  }
}

const recordRowError = (conn, { importId, rowNumber }, code) =>
  inTransaction(conn, async () => {
    const [{ affectedRows }] = await conn.query(
      `UPDATE student_imports SET processed_rows = processed_rows + 1
       WHERE id = ? AND status = 'importing' AND processed_rows = ?`,
      [importId, rowNumber - 1],
    );
    if (affectedRows !== 1) return null;
    await conn.query(
      `INSERT INTO student_import_errors (import_id, row_in_file, column_name, message)
       VALUES (?, ?, 'parent_mobile', ?)`,
      [importId, rowNumber, code], // the service stores the finished text here
    );
    return { error: code };
  });

function createFromRow(conn, { importId, rowNumber, sectionId, student, guardian, clock }) {
  return inTransaction(conn, async () => {
    const job = await rowOf(conn, 'SELECT * FROM student_imports WHERE id = ? FOR UPDATE', [
      importId,
    ]);
    if (!job || job.status !== 'importing') throw new Refused('not_found');
    if (job.processed_rows !== rowNumber - 1) return null;
    const schoolId = job.school_id;
    const { id, existing } = await insertParent(conn, schoolId, guardian);
    const parentId = id ?? existing.id;
    if (existing) {
      const parent = await rowOf(
        conn,
        `SELECT full_name AS name, full_name COLLATE utf8mb4_0900_as_ci = ? AS sameName
         FROM parents WHERE id = ? FOR UPDATE`,
        [guardian.fullName, parentId],
      );
      if (!parent.sameName) throw new Refused('mobile_in_use', { parentName: parent.name });
      // Under the parent's lock, so that two imports of one child cannot both pass.
      const same = await rowOf(
        conn,
        `SELECT s.admission_number AS admissionNumber FROM student_guardians g
         JOIN students s ON s.school_id = g.school_id AND s.id = g.student_id
         WHERE g.school_id = ? AND g.parent_id = ? AND s.date_of_birth = ?
           AND s.full_name = ? AND s.full_name COLLATE utf8mb4_0900_as_ci = ?`,
        [schoolId, parentId, student.dateOfBirth, student.fullName, student.fullName],
      );
      if (same) throw new Refused('already_registered', same);
    }
    const result = await createStudent(conn, {
      schoolId,
      userId: job.created_by_user_id,
      sectionId,
      student,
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

// ---------- list ----------

const LIST_SORTS = {
  student: 's.full_name, s.id',
  class: 'g.level, sec.name, s.full_name, s.id',
  guardian: 'p.full_name, s.id',
};

/** "Student list" in db.md. The filter keeps only students enrolled today, so the class is today's. */
export function studentListQuery({ schoolId, today, sort = 'student', search, page = 1, count }) {
  const params = [today, today, schoolId, today];
  let where = 's.school_id = ? AND (t.id IS NULL OR t.last_day >= ?)';
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    where += ' AND (s.full_name LIKE ? OR s.admission_number LIKE ?)';
    params.push(like, like);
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
