// Integration tests of the parents schema (migration 20261204160000) against the *_test database: the new
// columns of parents and student_guardians, and the table guardian_unlinkings. Every test runs in a
// transaction that is rolled back. Test cases: docs/execution/parents/TEST-CASES.md.
import { afterAll, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { LIMITS } from '@real-estate/shared';
import { models, sequelize } from '../index.js';
import { errorOf, makeFixtures, sequelizeRun } from '../../test/studentsFixtures.js';

const MISSING = 4000000000;
let t;
let q;
let f;
let a; // a school with a student, the primary contact and an account
let b; // another one
const completeSchool = async () => {
  const school = await f.school();
  const studentId = await f.student(school);
  const parentId = await f.parent(school);
  const guardianId = await f.guardian(school, studentId, parentId, { app_access_slot: 1 });
  return { school, studentId, parentId, guardianId, userId: school.userId };
};
beforeEach(async () => {
  t = await sequelize.transaction();
  q = sequelizeRun(sequelize, t);
  f = makeFixtures(q);
  a = await completeSchool();
  b = await completeSchool();
});
afterEach(async () => {
  await t.rollback();
});
afterAll(async () => {
  await sequelize.close();
});

// Runs one case and undoes it, so the cases of a test do not disturb each other.
const attempt = async (action) => {
  await q('SAVEPOINT one_case');
  const error = await errorOf(action());
  await q('ROLLBACK TO SAVEPOINT one_case');
  return error;
};
const refused = async (name, actions) => {
  for (const [i, action] of actions.entries()) {
    expect([i, await attempt(action)]).toEqual([i, expect.stringContaining(name)]);
  }
};
const accepted = async (actions) => {
  for (const [i, action] of actions.entries()) {
    expect([i, await attempt(action)]).toEqual([i, 'no error']);
  }
};
const set = (table, id, row) =>
  q(
    `UPDATE ${table} SET ${Object.keys(row)
      .map((c) => `${c} = ?`)
      .join(', ')} WHERE id = ?`,
    [...Object.values(row), id],
  );
const rowOf = async (table, id) => (await q(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const parent = (row) => f.parent(a.school, row);
const guardian = async (row) => f.guardian(a.school, a.studentId, await parent(), row);
const unlinking = (row, s = a) => f.unlinking(s.school, s.studentId, s.parentId, row);

describe('parents schema: parents', () => {
  it('PAR-TC-001 an alternate number is +91 and 10 digits, landlines too, and not unique', async () => {
    const withNumber = (value) => () => parent({ alternate_number: value });
    await refused(
      'chk_parents_alternate_number_format',
      [
        '+910226123456',
        '2226123456',
        '+91222612345',
        '+9122261234567',
        '+12226123456',
        '+912226 12345',
        '+912226123456\n',
        '',
      ].map(withNumber),
    );
    await accepted([
      ...['+911123456789', '+912226123456', '+919800000991', null].map(withNumber),
      async () => {
        await parent({ alternate_number: '+912226123456' });
        await parent({ alternate_number: '+912226123456' });
      },
    ]);
  });

  it('PAR-TC-002 an alternate number is never the own mobile, whichever of the two changes', async () => {
    const mobile = '+919800000991';
    const other = '+919800000992';
    await refused('chk_parents_alternate_number_differs', [
      () => parent({ mobile, alternate_number: mobile }),
      async () => set('parents', await parent({ mobile }), { alternate_number: mobile }),
      async () => set('parents', await parent({ alternate_number: mobile }), { mobile }),
    ]);
    await accepted([
      () => parent({ mobile, alternate_number: other }),
      () => parent({ mobile: null, alternate_number: mobile }),
      // Another parent's mobile is allowed.
      async () => {
        await parent({ mobile });
        await parent({ alternate_number: mobile });
      },
    ]);
  });

  it('PAR-TC-003 "last changed by" is an account of the same school, and deleting the account empties only it', async () => {
    const platform = await f.user(null, { mobile: '+919800009998' });
    for (const [own, other] of [
      [a, b],
      [b, a],
    ]) {
      for (const userId of [other.userId, platform, MISSING]) {
        await refused('trg_parents_changed_by_insert', [
          () => f.parent(own.school, { last_changed_by_user_id: userId }),
        ]);
        await refused('trg_parents_changed_by_update', [
          () => set('parents', own.parentId, { last_changed_by_user_id: userId }),
        ]);
      }
    }
    const userId = await f.user(a.school.id);
    await set('parents', a.parentId, { last_changed_by_user_id: userId });
    const before = await rowOf('parents', a.parentId);
    await q('DELETE FROM users WHERE id = ?', [userId]);
    expect(await rowOf('parents', a.parentId)).toEqual({
      ...before,
      last_changed_by_user_id: null,
    });
  });
});

describe('parents schema: student_guardians', () => {
  it('PAR-TC-004 a guardian marked "No app access" has no slot: not the second, and never the primary contact', async () => {
    const link = 'student_guardians';
    await refused('chk_student_guardians_no_app_access', [
      () => set(link, a.guardianId, { no_app_access: 1 }),
      () => guardian({ app_access_slot: 2, no_app_access: 1 }),
      async () => set(link, await guardian({ app_access_slot: 2 }), { no_app_access: 1 }),
      async () => set(link, await guardian({ no_app_access: 1 }), { app_access_slot: 2 }),
      // "Make primary contact" of a marked guardian, also before that code knows the mark.
      async () => {
        const id = await guardian({ no_app_access: 1 });
        await set(link, a.guardianId, { app_access_slot: null });
        await set(link, id, { app_access_slot: 1 });
      },
    ]);
    await accepted([
      () => guardian({ no_app_access: 1 }),
      async () =>
        set(link, await guardian({ app_access_slot: 2 }), {
          app_access_slot: null,
          no_app_access: 1,
        }),
      // The mark belongs to one child.
      async () => {
        const parentId = await parent();
        await f.guardian(a.school, a.studentId, parentId, { no_app_access: 1 });
        await f.guardian(a.school, await f.student(a.school), parentId, { app_access_slot: 1 });
      },
    ]);
  });

  it('PAR-TC-005 code that does not know the new columns gets: no mark, no pick-up, version 1, changed now', async () => {
    const link = await rowOf('student_guardians', a.guardianId);
    expect([link.no_app_access, link.may_pick_up]).toEqual([0, 0]);
    const row = await rowOf('parents', a.parentId);
    expect(row).toMatchObject({
      alternate_number: null,
      version: 1,
      last_changed_by_user_id: null,
    });
    expect(row.last_changed_at).toEqual(row.created_at);
    // The mark does not touch the pick-up permission (PAR-BR-41).
    const id = await guardian({ may_pick_up: 1 });
    await set('student_guardians', id, { no_app_access: 1 });
    expect((await rowOf('student_guardians', id)).may_pick_up).toBe(1);
  });
});

describe('parents schema: guardian_unlinkings', () => {
  it('PAR-TC-006 student, parent and account of an unlinking exist and are of its school, both ways', async () => {
    for (const [own, other] of [
      [a, b],
      [b, a],
    ]) {
      await refused('fk_guardian_unlinkings_student', [
        () => unlinking({ student_id: other.studentId }, own),
        () => unlinking({ student_id: MISSING }, own),
      ]);
      await refused('fk_guardian_unlinkings_parent', [
        () => unlinking({ parent_id: other.parentId }, own),
        () => unlinking({ parent_id: MISSING }, own),
      ]);
      await refused('trg_guardian_unlinkings_by_insert', [
        () => unlinking({ unlinked_by_user_id: other.userId }, own),
        () => unlinking({ unlinked_by_user_id: MISSING }, own),
      ]);
      await accepted([() => unlinking({ unlinked_by_user_id: own.userId }, own)]);
    }
  });

  it('PAR-TC-007 a recorded unlinking never changes; the same guardian can be unlinked again', async () => {
    const id = await unlinking({ unlinked_by_user_id: a.userId });
    await refused(
      'trg_guardian_unlinkings_append_only',
      [
        { had_no_app_access: 1 },
        { relationship: 'father' },
        { unlinked_by_user_id: null },
        { unlinked_at: '2026-01-01 00:00:00' },
      ].map((row) => () => set('guardian_unlinkings', id, row)),
    );
    await accepted([() => unlinking()]);
  });

  it('PAR-TC-008 an unlinking keeps its student and parent from being deleted, and stays when its account is deleted', async () => {
    const userId = await f.user(a.school.id);
    const studentId = await f.student(a.school);
    const parentId = await parent();
    const id = await unlinking({
      student_id: studentId,
      parent_id: parentId,
      unlinked_by_user_id: userId,
    });
    await refused('fk_guardian_unlinkings_student', [
      () => q('DELETE FROM students WHERE id = ?', [studentId]),
    ]);
    await refused('fk_guardian_unlinkings_parent', [
      () => q('DELETE FROM parents WHERE id = ?', [parentId]),
    ]);
    const before = await rowOf('guardian_unlinkings', id);
    await q('DELETE FROM users WHERE id = ?', [userId]);
    expect(await rowOf('guardian_unlinkings', id)).toEqual({
      ...before,
      unlinked_by_user_id: null,
    });
  });

  it('PAR-TC-009 the table has exactly the designed columns, indexes, keys and triggers', async () => {
    const list = async (sql) => (await q(sql))[0].map((row) => Object.values(row).join(' '));
    const here = "TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'guardian_unlinkings'";
    expect(
      await list(
        `SELECT COLUMN_NAME AS a, COLUMN_TYPE AS b, IS_NULLABLE AS c, IFNULL(COLUMN_DEFAULT, '-') AS d
         FROM information_schema.COLUMNS WHERE ${here} ORDER BY ORDINAL_POSITION`,
      ),
    ).toEqual([
      'id int unsigned NO -',
      'school_id int unsigned NO -',
      'student_id int unsigned NO -',
      'parent_id int unsigned NO -',
      "relationship enum('mother','father','guardian','grandmother','grandfather') NO -",
      'had_no_app_access tinyint(1) NO -',
      'unlinked_at datetime NO CURRENT_TIMESTAMP',
      'unlinked_by_user_id int unsigned YES -',
    ]);
    expect(
      (
        await list(
          `SELECT INDEX_NAME AS a, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS b
           FROM information_schema.STATISTICS WHERE ${here} GROUP BY INDEX_NAME`,
        )
      ).sort(),
    ).toEqual([
      'PRIMARY id',
      'idx_guardian_unlinkings_school_id_parent_id school_id,parent_id',
      'idx_guardian_unlinkings_school_id_student_id school_id,student_id',
      'idx_guardian_unlinkings_unlinked_by_user_id unlinked_by_user_id',
    ]);
    // MySQL reports RESTRICT as RESTRICT or NO ACTION, which are the same in InnoDB.
    expect(
      (
        await list(
          `SELECT CONSTRAINT_NAME AS a, REPLACE(DELETE_RULE, 'NO ACTION', 'RESTRICT') AS b,
                  REPLACE(UPDATE_RULE, 'NO ACTION', 'RESTRICT') AS c
           FROM information_schema.REFERENTIAL_CONSTRAINTS
           WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'guardian_unlinkings'`,
        )
      ).sort(),
    ).toEqual([
      'fk_guardian_unlinkings_parent RESTRICT RESTRICT',
      'fk_guardian_unlinkings_student RESTRICT RESTRICT',
      'fk_guardian_unlinkings_unlinked_by SET NULL RESTRICT',
    ]);
    expect(
      (
        await list(
          `SELECT TRIGGER_NAME AS a FROM information_schema.TRIGGERS
           WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = 'guardian_unlinkings'`,
        )
      ).sort(),
    ).toEqual(['trg_guardian_unlinkings_append_only', 'trg_guardian_unlinkings_by_insert']);
  });
});

describe('parents models = database', () => {
  it('PAR-TC-010 the models write and read every new column, and the associations load', async () => {
    const options = { transaction: t };
    const ids = { schoolId: a.school.id, studentId: a.studentId };
    const row = await models.Parent.create(
      {
        schoolId: a.school.id,
        fullName: 'Rohit Sharma',
        mobile: '+919800000991',
        alternateNumber: '+912226123456',
        lastChangedByUserId: a.userId,
      },
      options,
    );
    await models.StudentGuardian.create(
      { ...ids, parentId: row.id, relationship: 'father', noAppAccess: true, mayPickUp: true },
      options,
    );
    const { id } = await models.GuardianUnlinking.create(
      {
        ...ids,
        parentId: row.id,
        relationship: 'father',
        hadNoAppAccess: true,
        unlinkedByUserId: a.userId,
      },
      options,
    );
    const found = await models.Parent.findByPk(row.id, {
      ...options,
      include: [
        { model: models.StudentGuardian.scope('withMark'), as: 'guardianLinks' },
        'lastChangedBy',
      ],
    });
    expect(found).toMatchObject({ alternateNumber: '+912226123456', version: 1 });
    expect(found.lastChangedAt).toBeInstanceOf(Date);
    expect(found.lastChangedBy.id).toBe(a.userId);
    expect(found.guardianLinks[0]).toMatchObject({
      noAppAccess: true,
      mayPickUp: true,
      hasAppAccess: false,
    });
    const record = await models.GuardianUnlinking.findByPk(id, {
      ...options,
      include: ['student', 'parent', 'unlinkedBy'],
    });
    expect(record).toMatchObject({ relationship: 'father', hadNoAppAccess: true });
    expect(record.unlinkedAt).toBeInstanceOf(Date);
    expect([record.student.id, record.parent.id, record.unlinkedBy.id]).toEqual([
      a.studentId,
      row.id,
      a.userId,
    ]);
  });

  it('PAR-TC-031 no ordinary query reads the mark, only the scope "withMark"', async () => {
    const options = { transaction: t };
    const parentId = await parent();
    const id = await f.guardian(a.school, a.studentId, parentId, { no_app_access: 1 });
    const { Parent, Student, StudentGuardian } = models;
    for (const found of [
      await StudentGuardian.findByPk(id, options),
      await Parent.findByPk(parentId, { ...options, include: ['guardianLinks'] }),
      await Student.findByPk(a.studentId, { ...options, include: ['guardians'] }),
    ]) {
      expect(JSON.stringify(found)).toContain('"hasAppAccess":false');
      expect(JSON.stringify(found)).not.toContain('noAppAccess');
    }
    const withMark = await StudentGuardian.scope('withMark').findByPk(id, options);
    expect(withMark.noAppAccess).toBe(true);
  });

  it('PAR-TC-011 the model of guardian_unlinkings and the limit of the alternate number equal the columns', async () => {
    const [columns] = await q(
      `SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, CHARACTER_MAXIMUM_LENGTH AS len
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('guardian_unlinkings', 'parents')`,
    );
    const attributes = Object.values(models.GuardianUnlinking.getAttributes());
    expect(attributes.map((attribute) => attribute.field).sort()).toEqual(
      columns
        .filter((c) => c.tbl === 'guardian_unlinkings')
        .map((c) => c.col)
        .sort(),
    );
    const { len } = columns.find((c) => c.col === 'alternate_number');
    expect(Number(len)).toBe(LIMITS.auth.mobileMax);
  });
});
