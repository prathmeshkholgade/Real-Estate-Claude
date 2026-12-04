/**
 * REFERENCE FOR THE BACKEND OF THE PARENTS MODULE, used only by tests.
 *
 * The locks, transactions and statements of docs/modules/parents/db.md ("Simultaneous changes") in
 * their smallest form, like studentsProtocol.js, whose transaction and lock order they share. The
 * services do the same with Sequelize and add Joi, permissions, messages and logging.
 *
 * Every function takes a mysql2 connection of its own. `beforeCommit` lets a test hold the transaction
 * open, to show who waits for whom.
 */
import { inTransaction, Refused, schoolToday } from './studentsProtocol.js';

const rowsOf = async (conn, sql, params) => (await conn.query(sql, params))[0];

// ---------- locks: the student, then the parents by ascending id ----------

const lockRow = async (conn, table, schoolId, id) => {
  const [row] = await rowsOf(
    conn,
    `SELECT * FROM ${table} WHERE id = ? AND school_id = ? FOR UPDATE`,
    [id, schoolId],
  );
  if (!row) throw new Refused('not_found');
  return row;
};

async function lockParents(conn, schoolId, parentIds) {
  const parents = new Map();
  for (const id of [...new Set(parentIds)].sort((a, b) => a - b)) {
    parents.set(id, await lockRow(conn, 'parents', schoolId, id));
  }
  return parents;
}

// ---------- a parent's own details ----------

const DETAILS = ['full_name', 'mobile', 'email', 'occupation', 'address', 'alternate_number'];

const DUPLICATE = 1062;

/**
 * PAR-BR-11: the unique index decides when two parents get the same mobile at the same moment. Names the
 * parent who has it; if that one changed again meanwhile, the person simply tries again.
 */
async function refuseMobileInUse(conn, { schoolId, mobile }, update) {
  try {
    await update;
  } catch (error) {
    if (error.errno !== DUPLICATE) throw error;
    const [other] = await rowsOf(
      conn,
      'SELECT full_name AS parentName FROM parents WHERE school_id = ? AND mobile = ?',
      [schoolId, mobile],
    );
    throw other ? new Refused('mobile_in_use', other) : new Refused('try_again');
  }
}

/** Edit a parent (PAR-BR-16 to 20). `changes` holds only columns of DETAILS. Returns the version. */
export function editParent(
  conn,
  { schoolId, userId, parentId, version, changes, beforeCommit = async () => {} },
) {
  return inTransaction(conn, async () => {
    const parent = await lockRow(conn, 'parents', schoolId, parentId);
    if (parent.version !== version) throw new Refused('record_changed');
    const columns = DETAILS.filter((c) => c in changes && changes[c] !== parent[c]);
    if (columns.length === 0) return version; // PAR-BR-20: not a change
    const emptied = (column) => columns.includes(column) && changes[column] === null;
    // Under the parent's lock: whoever gives a slot holds it too.
    const slots = (
      await rowsOf(
        conn,
        `SELECT app_access_slot AS slot FROM student_guardians
         WHERE school_id = ? AND parent_id = ? AND app_access_slot IS NOT NULL`,
        [schoolId, parentId],
      )
    ).map((link) => link.slot);
    if (emptied('mobile') && slots.length > 0) throw new Refused('mobile_needed'); // PAR-BR-17
    if (emptied('address') && slots.includes(1)) throw new Refused('address_needed'); // PAR-BR-18
    // PAR-BR-12: whichever of the two changes.
    const after = { ...parent, ...changes };
    if (after.alternate_number !== null && after.alternate_number === after.mobile) {
      throw new Refused('alternate_number_same');
    }
    const update = conn.query(
      `UPDATE parents
       SET ${columns.map((c) => `${c} = ?`).join(', ')}, version = version + 1,
           last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = ?
       WHERE id = ? AND school_id = ?`,
      [...columns.map((c) => changes[c]), userId, parentId, schoolId],
    );
    await refuseMobileInUse(conn, { schoolId, mobile: after.mobile }, update);
    await beforeCommit();
    return version + 1;
  });
}

// ---------- the guardians of one student ----------

/**
 * Every change of a guardian link: locks the student, refuses a student who left and an old
 * `guardiansVersion` (PAR-BR-25), runs work(links, chosen), and raises the version.
 */
function changeGuardians(conn, request, work) {
  const { schoolId, studentId, guardianId, guardiansVersion, clock, beforeCommit } = request;
  return inTransaction(conn, async () => {
    const student = await lockRow(conn, 'students', schoolId, studentId);
    const today = await schoolToday(conn, schoolId, clock);
    const left = await rowsOf(
      conn,
      'SELECT id FROM student_transfers WHERE open_student_id = ? AND last_day < ?',
      [studentId, today],
    );
    if (left.length > 0) throw new Refused('student_left'); // STU-BR-83
    if (student.guardians_version !== guardiansVersion) throw new Refused('record_changed');
    const links = await rowsOf(
      conn,
      `SELECT id, parent_id AS parentId, relationship, app_access_slot AS slot,
              no_app_access AS marked
       FROM student_guardians WHERE school_id = ? AND student_id = ? ORDER BY id`,
      [schoolId, studentId],
    );
    const chosen = links.find((link) => link.id === guardianId);
    if (guardianId !== undefined && !chosen) throw new Refused('not_found');
    await work(links, chosen);
    await conn.query(
      'UPDATE students SET guardians_version = guardians_version + 1 WHERE id = ? AND school_id = ?',
      [studentId, schoolId],
    );
    await beforeCommit?.();
  });
}

const changeLink = (conn, { schoolId, userId }, linkId, row) =>
  conn.query(
    `UPDATE student_guardians
     SET ${Object.keys(row)
       .map((c) => `${c} = ?`)
       .join(', ')}, last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = ?
     WHERE id = ? AND school_id = ?`,
    [...Object.values(row), userId, linkId, schoolId],
  );

/**
 * The one place that decides who gets app access automatically: registration, linking, and a place that
 * unlinking frees (PAR-BR-31). `parents` are locked rows in the order of linking. Returns the first one
 * with a mobile who is marked "No app access" for no child of the school (PAR-BR-36), or undefined.
 *
 * Call it only with the parents' locks: a mark locks the parent too, so it is either seen here or set
 * after this transaction.
 */
export async function nextForAppAccess(conn, schoolId, parents) {
  const withMobile = parents.filter((parent) => parent.mobile !== null);
  if (withMobile.length === 0) return undefined;
  const marked = await rowsOf(
    conn,
    `SELECT DISTINCT parent_id AS id FROM student_guardians
     WHERE school_id = ? AND parent_id IN (?) AND no_app_access = 1`,
    [schoolId, withMobile.map((parent) => parent.id)],
  );
  const markedIds = marked.map((row) => row.id);
  return withMobile.find((parent) => !markedIds.includes(parent.id));
}

/** Give the second place to a guardian, by hand (PAR-BR-29, 34, 37). Whoever had it is not marked. */
export function giveAppAccess(conn, request) {
  return changeGuardians(conn, request, async (links, chosen) => {
    if (chosen.marked) throw new Refused('marked');
    if (chosen.slot !== null) throw new Refused('has_access');
    const previous = links.find((link) => link.slot === 2);
    const parents = await lockParents(
      conn,
      request.schoolId,
      [chosen, previous].filter(Boolean).map((link) => link.parentId),
    );
    if (!parents.get(chosen.parentId).mobile) throw new Refused('mobile_needed');
    // The unique index is checked row by row, so the place is cleared first.
    if (previous) await changeLink(conn, request, previous.id, { app_access_slot: null });
    await changeLink(conn, request, chosen.id, { app_access_slot: 2 });
  });
}

/**
 * Remove app access, or mark a guardian who has none (PAR-BR-30, 33): the same change. The place stays
 * empty. Locks the parent, because automatic access for a sibling reads this mark.
 */
export function markNoAppAccess(conn, request) {
  return changeGuardians(conn, request, async (links, chosen) => {
    if (chosen.slot === 1) throw new Refused('primary_contact'); // PAR-BR-28, 34
    if (chosen.marked) throw new Refused('marked'); // keeps who marked the guardian
    await lockParents(conn, request.schoolId, [chosen.parentId]);
    await changeLink(conn, request, chosen.id, { app_access_slot: null, no_app_access: 1 });
  });
}

/** Remove the mark. Gives no access (PAR-BR-35). */
export function removeMark(conn, request) {
  return changeGuardians(conn, request, async (links, chosen) => {
    if (!chosen.marked) throw new Refused('not_marked');
    await lockParents(conn, request.schoolId, [chosen.parentId]);
    await changeLink(conn, request, chosen.id, { no_app_access: 0 });
  });
}

/** Pick-up permission (PAR-BR-26, 27). Depends on nothing of the parent, so only the student is locked. */
export function setPickUp(conn, { mayPickUp, ...request }) {
  return changeGuardians(conn, request, (links, chosen) =>
    changeLink(conn, request, chosen.id, { may_pick_up: mayPickUp }),
  );
}

/** Unlink a guardian, record it, and give the place it frees to the next one (PAR-BR-23, 31, 42). */
export function unlinkGuardian(conn, request) {
  const { schoolId, userId, studentId } = request;
  return changeGuardians(conn, request, async (links, chosen) => {
    if (links.length === 1) throw new Refused('only_guardian');
    if (chosen.slot === 1) throw new Refused('primary_contact');
    const parents = await lockParents(
      conn,
      schoolId,
      links.map((link) => link.parentId),
    );
    await conn.query(
      `INSERT INTO guardian_unlinkings (school_id, student_id, parent_id, relationship,
         had_no_app_access, unlinked_at, unlinked_by_user_id)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)`,
      [schoolId, studentId, chosen.parentId, chosen.relationship, chosen.marked, userId],
    );
    await conn.query('DELETE FROM student_guardians WHERE id = ? AND school_id = ?', [
      chosen.id,
      schoolId,
    ]);
    if (chosen.slot !== 2) return; // no place was freed, also when the second one was empty before
    const waiting = links.filter((link) => link.id !== chosen.id && link.slot === null);
    const next = await nextForAppAccess(
      conn,
      schoolId,
      waiting.map((link) => parents.get(link.parentId)),
    );
    if (!next) return;
    const { id } = waiting.find((link) => link.parentId === next.id);
    await changeLink(conn, request, id, { app_access_slot: 2 });
  });
}

/**
 * The part of linking (students part 2) that concerns app access. It locks the parents of all guardians and
 * the new one, which is right whatever PAR-Q-003 decides. Until then only the new guardian can get an
 * empty second place, not one who was already waiting.
 */
export function linkGuardian(conn, { parentId, ...request }) {
  const { schoolId, studentId, userId } = request;
  return changeGuardians(conn, request, async (links) => {
    const parents = await lockParents(conn, schoolId, [
      ...links.map((link) => link.parentId),
      parentId,
    ]);
    const isFree = !links.some((link) => link.slot === 2);
    const next = isFree && (await nextForAppAccess(conn, schoolId, [parents.get(parentId)]));
    await conn.query(
      `INSERT INTO student_guardians (school_id, student_id, parent_id, relationship,
         app_access_slot, last_changed_by_user_id) VALUES (?, ?, ?, 'guardian', ?, ?)`,
      [schoolId, studentId, parentId, next ? 2 : null, userId],
    );
  });
}

/**
 * The part of a registration that this module changes in the students code: the parents are locked, and
 * only then the marks are read (PAR-BR-36, 37). The first parent is the primary contact, marked or not.
 * Everything else of a registration is in studentsProtocol.js.
 */
export function registerSibling(
  conn,
  { schoolId, userId, parentIds, insertStudent, beforeCommit },
) {
  return inTransaction(conn, async () => {
    const parents = await lockParents(conn, schoolId, parentIds);
    const [first, ...others] = parentIds.map((id) => parents.get(id));
    if (!first.mobile) throw new Refused('mobile_needed');
    const second = await nextForAppAccess(conn, schoolId, others);
    const studentId = await insertStudent(conn);
    const slotOf = (parent) => {
      if (parent === first) return 1;
      return parent === second ? 2 : null;
    };
    for (const parent of [first, ...others]) {
      await conn.query(
        `INSERT INTO student_guardians (school_id, student_id, parent_id, relationship,
           app_access_slot, last_changed_by_user_id) VALUES (?, ?, ?, 'guardian', ?, ?)`,
        [schoolId, studentId, parent.id, slotOf(parent), userId],
      );
    }
    await beforeCommit?.();
    return studentId;
  });
}
