// App access, the mark "No app access", unlinking and editing a parent at the same moment, on real
// separate MySQL connections. They run the documented protocol (docs/modules/parents/db.md, in
// test/parentsProtocol.js) together with "Make primary contact" of the students module. Where the order
// decides the result, one transaction is held open and the test proves that the other one waits. The
// races are repeated, because one run can miss the timing. The rows are committed, so the test schools are
// deleted before and after. Test cases: docs/execution/parents/TEST-CASES.md.
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import {
  editParent,
  giveAppAccess,
  linkGuardian,
  markNoAppAccess,
  registerSibling,
  removeMark,
  setPickUp,
  unlinkGuardian,
} from '../../test/parentsProtocol.js';
import { makePrimaryContact, Refused } from '../../test/studentsProtocol.js';
import { connect, deleteTestSchools, errorOf, makeFixtures } from '../../test/studentsFixtures.js';

const ROUNDS = 20;
const TIMEOUT = 300_000;
jest.setTimeout(30_000);
// The day of every test, so that they do not depend on the day they run.
const clock = () => new Date('2026-12-04T06:00:00Z');

let admin; // reads and prepares, every statement commits at once
let f;
let school;
const people = [];
const run = (sql, params) => admin.query(sql, params);
beforeAll(async () => {
  admin = await connect();
  await deleteTestSchools(run);
  f = makeFixtures(run);
  school = await f.school();
  while (people.length < 4) people.push(await connect());
}, TIMEOUT);
// First the people, because an open transaction of theirs would block the clean-up.
afterAll(async () => {
  for (const conn of people) conn.destroy();
  if (!admin) return;
  try {
    await deleteTestSchools(run);
  } finally {
    admin.destroy();
  }
}, TIMEOUT);

const rows = async (sql, params) => (await run(sql, params))[0];

/**
 * Diya with her guardians in the order of linking: Neha (primary contact), Rohit (second, has app
 * access), Sunita (none). Returns { studentId, parents, links, request(name, more) }.
 */
const family = async (more = {}) => {
  const studentId = await f.student(school);
  const parents = {};
  const links = {};
  for (const [name, slot] of [
    ['neha', 1],
    ['rohit', 2],
    ['sunita', null],
  ]) {
    parents[name] = await f.parent(school, { address: '12 Lake Road', ...more[name]?.parent });
    links[name] = await f.guardian(school, studentId, parents[name], {
      app_access_slot: slot,
      ...more[name]?.link,
    });
  }
  return {
    studentId,
    parents,
    links,
    request: (name, rest = {}) => ({
      schoolId: school.id,
      userId: school.userId,
      studentId,
      guardianId: links[name],
      guardiansVersion: 1,
      clock,
      ...rest,
    }),
  };
};
const linksOf = async (studentId) =>
  Object.fromEntries(
    (
      await rows(
        `SELECT parent_id AS id, app_access_slot AS slot, no_app_access AS marked,
                may_pick_up AS pickUp
         FROM student_guardians WHERE student_id = ?`,
        [studentId],
      )
    ).map(({ id, ...link }) => [id, link]),
  );
const guardiansVersionOf = async (studentId) =>
  (await rows('SELECT guardians_version AS v FROM students WHERE id = ?', [studentId]))[0].v;
const sibling = (parentIds, more) => ({
  schoolId: school.id,
  userId: school.userId,
  parentIds,
  insertStudent: (conn) => makeFixtures((sql, params) => conn.query(sql, params)).student(school),
  ...more,
});

// A refusal is a result. Anything else (a raw MySQL error, also a deadlock) fails the test.
const outcomeOf = async (promise) => {
  try {
    return { ok: (await promise) ?? true };
  } catch (error) {
    if (error instanceof Refused) return { refused: error.code };
    throw error;
  }
};
// Waits for every action, also when one fails: one that still runs would disturb the next test.
const all = async (promises) => {
  const settled = await Promise.allSettled(promises.map(outcomeOf));
  const failed = settled.find((one) => one.status === 'rejected');
  if (failed) throw failed.reason;
  return settled.map((one) => one.value);
};

// Until this connection waits for a lock of another one. Fails if the action ends without waiting.
const untilItWaits = async (conn, action) => {
  let ended = false;
  const end = () => {
    ended = true;
  };
  action.then(end, end);
  for (let i = 0; i < 20; i += 1) {
    const [{ waits }] = await rows(
      `SELECT COUNT(*) AS waits FROM information_schema.INNODB_TRX
       WHERE trx_mysql_thread_id = ? AND trx_state = 'LOCK WAIT'`,
      [conn.threadId],
    );
    if (Number(waits) === 1) return;
    if (ended) break;
    // Slower than 100 ms: InnoDB refreshes this table only if nobody read it in that time.
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('the second action did not wait for the first one');
};
/**
 * Runs first(conn, beforeCommit) up to its commit, starts second(conn), proves that it waits, and only
 * then lets the first one commit. Returns both outcomes.
 */
const oneAfterTheOther = async (first, second) => {
  let secondAction;
  const one = await outcomeOf(
    first(people[0], async () => {
      secondAction = outcomeOf(second(people[1]));
      await untilItWaits(people[1], secondAction);
    }),
  );
  return [one, await secondAction];
};

describe('parents: the rules of app access, one person', () => {
  it('PAR-TC-015 giving the second place takes it from the other guardian, who is not marked', async () => {
    const d = await family();
    await giveAppAccess(people[0], d.request('sunita'));
    const links = await linksOf(d.studentId);
    expect(links[d.parents.sunita]).toMatchObject({ slot: 2, marked: 0 });
    expect(links[d.parents.rohit]).toMatchObject({ slot: null, marked: 0 });
    expect(await guardiansVersionOf(d.studentId)).toBe(2);
  });

  it('PAR-TC-016 removing access marks at once, leaves the place empty and keeps the pick-up permission', async () => {
    const d = await family({ rohit: { link: { may_pick_up: 1 } } });
    await markNoAppAccess(people[0], d.request('rohit'));
    let links = await linksOf(d.studentId);
    expect(links[d.parents.rohit]).toEqual({ slot: null, marked: 1, pickUp: 1 });
    expect(links[d.parents.sunita].slot).toBeNull();
    // No access for the marked one, until the mark is removed. Removing it gives no access.
    const give = (guardiansVersion) =>
      outcomeOf(giveAppAccess(people[0], d.request('rohit', { guardiansVersion })));
    expect(await give(2)).toEqual({ refused: 'marked' });
    // Marking twice would overwrite who did it, so it is refused and nothing is raised.
    const again = (action, guardiansVersion) =>
      outcomeOf(action(people[0], d.request('rohit', { guardiansVersion })));
    expect(await again(markNoAppAccess, 2)).toEqual({ refused: 'marked' });
    await removeMark(people[0], d.request('rohit', { guardiansVersion: 2 }));
    links = await linksOf(d.studentId);
    expect(links[d.parents.rohit]).toEqual({ slot: null, marked: 0, pickUp: 1 });
    expect(await again(removeMark, 3)).toEqual({ refused: 'not_marked' });
    expect(await give(3)).toEqual({ ok: true });
  });

  it('PAR-TC-017 the primary contact is never marked or unlinked, and an only guardian is never unlinked', async () => {
    const d = await family();
    for (const action of [markNoAppAccess, unlinkGuardian]) {
      expect(await outcomeOf(action(people[0], d.request('neha')))).toEqual({
        refused: 'primary_contact',
      });
    }
    for (const [i, name] of ['rohit', 'sunita'].entries()) {
      await unlinkGuardian(people[0], d.request(name, { guardiansVersion: 1 + i }));
    }
    expect(
      await outcomeOf(unlinkGuardian(people[0], d.request('neha', { guardiansVersion: 3 }))),
    ).toEqual({ refused: 'only_guardian' });
  });

  it('PAR-TC-018 unlinking records who and what, and gives the freed place to the next one who may have it', async () => {
    const d = await family();
    // Sunita is marked for another child, so she is skipped here (PAR-BR-36). The next one gets it.
    const other = await f.student(school);
    await f.guardian(school, other, d.parents.sunita, { no_app_access: 1 });
    const withoutMobile = await f.parent(school, { mobile: null });
    const last = await f.parent(school);
    await f.guardian(school, d.studentId, withoutMobile);
    await f.guardian(school, d.studentId, last);
    await unlinkGuardian(people[0], d.request('rohit'));
    const links = await linksOf(d.studentId);
    expect(links[d.parents.rohit]).toBeUndefined();
    expect([d.parents.sunita, withoutMobile, last].map((id) => links[id].slot)).toEqual([
      null,
      null,
      2,
    ]);
    // By hand it is allowed, because she is not marked for this child (PAR-BR-37).
    await giveAppAccess(people[0], d.request('sunita', { guardiansVersion: 2 }));
    await markNoAppAccess(people[0], d.request('sunita', { guardiansVersion: 3 }));
    await unlinkGuardian(people[0], d.request('sunita', { guardiansVersion: 4 }));
    expect(
      await rows(
        `SELECT parent_id, relationship, had_no_app_access, unlinked_by_user_id
         FROM guardian_unlinkings WHERE student_id = ? ORDER BY id`,
        [d.studentId],
      ),
    ).toEqual(
      [
        [d.parents.rohit, 0],
        [d.parents.sunita, 1],
      ].map(([id, marked]) => ({
        parent_id: id,
        relationship: 'mother',
        had_no_app_access: marked,
        unlinked_by_user_id: school.userId,
      })),
    );
    const [{ late }] = await rows(
      `SELECT MAX(ABS(TIMESTAMPDIFF(MINUTE, unlinked_at, UTC_TIMESTAMP()))) AS late
       FROM guardian_unlinkings WHERE student_id = ?`,
      [d.studentId],
    );
    expect(Number(late)).toBeLessThan(5); // UTC, whatever the server's time zone is
    // A place that was emptied on purpose stays empty when someone without access is unlinked.
    expect((await linksOf(d.studentId))[last].slot).toBeNull();
  });

  it('PAR-TC-019 no guardian of a student who left can be changed', async () => {
    const d = await family();
    await f.transfer(school, d.studentId, { last_day: '2026-12-03' });
    for (const action of [giveAppAccess, markNoAppAccess, removeMark, setPickUp, unlinkGuardian]) {
      expect(await outcomeOf(action(people[0], d.request('sunita', { mayPickUp: 1 })))).toEqual({
        refused: 'student_left',
      });
    }
  });

  it('PAR-TC-020 a parent with app access keeps the mobile, a primary contact the address; an unchanged save is no change', async () => {
    const d = await family();
    const edit = (name, changes, version = 1) =>
      outcomeOf(
        editParent(people[0], {
          schoolId: school.id,
          userId: school.userId,
          parentId: d.parents[name],
          version,
          changes,
        }),
      );
    expect(await edit('neha', { mobile: null })).toEqual({ refused: 'mobile_needed' });
    expect(await edit('rohit', { mobile: null })).toEqual({ refused: 'mobile_needed' });
    expect(await edit('neha', { address: null })).toEqual({ refused: 'address_needed' });
    expect(await edit('rohit', { address: null })).toEqual({ ok: 2 });
    expect(await edit('sunita', { mobile: null })).toEqual({ ok: 2 });
    expect(await edit('neha', { address: '12 Lake Road' })).toEqual({ ok: 1 });
    const [neha] = await rows('SELECT version, last_changed_by_user_id FROM parents WHERE id = ?', [
      d.parents.neha,
    ]);
    expect(neha).toEqual({ version: 1, last_changed_by_user_id: null });
  });
});

describe('parents: the mark and automatic access at the same moment', () => {
  it('PAR-TC-021 a registration waits for a mark that is being set, sees it and gives no access', async () => {
    const d = await family();
    const [mark, registered] = await oneAfterTheOther(
      (conn, beforeCommit) => markNoAppAccess(conn, d.request('rohit', { beforeCommit })),
      (conn) => registerSibling(conn, sibling([d.parents.neha, d.parents.rohit, d.parents.sunita])),
    );
    expect(mark).toEqual({ ok: true });
    const links = await linksOf(registered.ok);
    expect([d.parents.neha, d.parents.rohit, d.parents.sunita].map((id) => links[id].slot)).toEqual(
      [1, null, 2],
    );
  });

  it('PAR-TC-022 a mark waits for a registration that came first; the access given there stays', async () => {
    const d = await family();
    const [registered, mark] = await oneAfterTheOther(
      (conn, beforeCommit) =>
        registerSibling(conn, sibling([d.parents.neha, d.parents.rohit], { beforeCommit })),
      (conn) => markNoAppAccess(conn, d.request('rohit')),
    );
    expect(mark).toEqual({ ok: true });
    expect((await linksOf(registered.ok))[d.parents.rohit]).toMatchObject({ slot: 2, marked: 0 });
    expect((await linksOf(d.studentId))[d.parents.rohit]).toMatchObject({ slot: null, marked: 1 });
  });

  it('PAR-TC-023 unlinking that frees a place waits for a mark on a sibling, and skips the marked guardian', async () => {
    const diya = await family();
    // Her brother: Neha is the primary contact, Sunita has app access, Rohit is next in line.
    const brotherId = await f.student(school);
    await f.guardian(school, brotherId, diya.parents.neha, { app_access_slot: 1 });
    const sunitaLink = await f.guardian(school, brotherId, diya.parents.sunita, {
      app_access_slot: 2,
    });
    await f.guardian(school, brotherId, diya.parents.rohit);
    const [, unlinked] = await oneAfterTheOther(
      (conn, beforeCommit) => markNoAppAccess(conn, diya.request('rohit', { beforeCommit })),
      (conn) =>
        unlinkGuardian(
          conn,
          diya.request('sunita', { studentId: brotherId, guardianId: sunitaLink }),
        ),
    );
    expect(unlinked).toEqual({ ok: true });
    expect((await linksOf(brotherId))[diya.parents.rohit].slot).toBeNull();
  });

  it('PAR-TC-024 a registration waits for a mark that is being removed, and then gives access', async () => {
    const d = await family({ rohit: { link: { app_access_slot: null, no_app_access: 1 } } });
    const [, registered] = await oneAfterTheOther(
      (conn, beforeCommit) => removeMark(conn, d.request('rohit', { beforeCommit })),
      (conn) => registerSibling(conn, sibling([d.parents.neha, d.parents.rohit])),
    );
    expect((await linksOf(registered.ok))[d.parents.rohit].slot).toBe(2);
  });

  it('PAR-TC-025 a marked parent still becomes the primary contact of another child (known risk)', async () => {
    const d = await family({ rohit: { link: { app_access_slot: null, no_app_access: 1 } } });
    const studentId = await registerSibling(people[0], sibling([d.parents.rohit, d.parents.neha]));
    expect((await linksOf(studentId))[d.parents.rohit]).toMatchObject({ slot: 1, marked: 0 });
  });
});

describe('parents: linking and the mark at the same moment', () => {
  // Rohit is linked to his second child, where the second place is empty. He is marked for Diya.
  const brotherOf = async (d) => {
    const studentId = await f.student(school);
    await f.guardian(school, studentId, d.parents.neha, { app_access_slot: 1 });
    return d.request('rohit', { studentId, guardianId: undefined, parentId: d.parents.rohit });
  };

  it('PAR-TC-032 linking waits for a mark that is being set, and gives the marked parent no access', async () => {
    const d = await family();
    const link = await brotherOf(d);
    const outcomes = await oneAfterTheOther(
      (conn, beforeCommit) => markNoAppAccess(conn, d.request('rohit', { beforeCommit })),
      (conn) => linkGuardian(conn, link),
    );
    expect(outcomes).toEqual([{ ok: true }, { ok: true }]);
    expect((await linksOf(link.studentId))[d.parents.rohit].slot).toBeNull();
  });

  it('PAR-TC-033 a mark waits for linking that came first; the access given there stays', async () => {
    const d = await family();
    const link = await brotherOf(d);
    const outcomes = await oneAfterTheOther(
      (conn, beforeCommit) => linkGuardian(conn, { ...link, beforeCommit }),
      (conn) => markNoAppAccess(conn, d.request('rohit')),
    );
    expect(outcomes).toEqual([{ ok: true }, { ok: true }]);
    expect((await linksOf(link.studentId))[d.parents.rohit].slot).toBe(2);
    expect((await linksOf(d.studentId))[d.parents.rohit]).toMatchObject({ slot: null, marked: 1 });
  });
});

describe('parents: linking while the second place is empty', () => {
  it('PAR-TC-036 only the new guardian can get the place; nobody who was linked before changes', async () => {
    const d = await family({ rohit: { link: { app_access_slot: null } } });
    const before = await linksOf(d.studentId);
    const link = (parentId, guardiansVersion) =>
      linkGuardian(
        people[0],
        d.request('sunita', { guardianId: undefined, parentId, guardiansVersion }),
      );
    // Without a mobile the new one gets nothing, and the place does not go to Rohit or Sunita.
    const withoutMobile = await f.parent(school, { mobile: null });
    await link(withoutMobile, 1);
    const none = { slot: null, marked: 0, pickUp: 0 };
    expect(await linksOf(d.studentId)).toEqual({ ...before, [withoutMobile]: none });
    const kavitha = await f.parent(school);
    await link(kavitha, 2);
    const full = { ...before, [withoutMobile]: none, [kavitha]: { ...none, slot: 2 } };
    expect(await linksOf(d.studentId)).toEqual(full);
    // The place is taken now: the next one gets none, and Kavitha keeps hers.
    const next = await f.parent(school);
    await link(next, 3);
    expect(await linksOf(d.studentId)).toEqual({ ...full, [next]: none });
    // By hand staff can still choose Sunita, and there are never more than 2.
    await giveAppAccess(people[0], d.request('sunita', { guardiansVersion: 4 }));
    const links = await linksOf(d.studentId);
    expect(links[d.parents.sunita].slot).toBe(2);
    expect(Object.values(links).filter((one) => one.slot !== null)).toHaveLength(2);
  });
});

describe('parents: two people at the same moment', () => {
  it('PAR-TC-034 two parents get the same mobile at once: the second is refused with the name of the first', async () => {
    const [one, two] = [
      await f.parent(school, { full_name: 'Ananya Rao' }),
      await f.parent(school),
    ];
    const edit = (parentId, beforeCommit) => ({
      schoolId: school.id,
      userId: school.userId,
      parentId,
      version: 1,
      changes: { mobile: '+919811111111' },
      beforeCommit,
    });
    const refusals = [];
    const outcomes = await oneAfterTheOther(
      (conn, beforeCommit) => editParent(conn, edit(one, beforeCommit)),
      (conn) =>
        editParent(conn, edit(two)).catch((error) => {
          refusals.push(error.details);
          throw error;
        }),
    );
    expect(outcomes).toEqual([{ ok: 2 }, { refused: 'mobile_in_use' }]);
    expect(refusals).toEqual([{ parentName: 'Ananya Rao' }]);
  });

  it('PAR-TC-035 the mobile or the alternate number changed to the other one is refused, not a raw error', async () => {
    const mobile = '+919811111112';
    const other = '+912226123456';
    const edit = async (row, changes) =>
      outcomeOf(
        editParent(people[0], {
          schoolId: school.id,
          userId: school.userId,
          parentId: await f.parent(school, row),
          version: 1,
          changes,
        }),
      );
    const same = { refused: 'alternate_number_same' };
    expect(await edit({ alternate_number: mobile }, { mobile })).toEqual(same);
    expect(await edit({ mobile }, { alternate_number: mobile })).toEqual(same);
    // Both at once: the old mobile becomes the alternate number.
    const swap = { mobile: '+919811111114', alternate_number: '+919811111113' };
    expect(await edit({ mobile: '+919811111113', alternate_number: other }, swap)).toEqual({
      ok: 2,
    });
  });

  it('PAR-TC-026 emptying a mobile and giving app access wait for each other, whoever is first', async () => {
    const edit = (d, beforeCommit) => ({
      schoolId: school.id,
      userId: school.userId,
      parentId: d.parents.sunita,
      version: 1,
      changes: { mobile: null },
      beforeCommit,
    });
    const one = await family();
    expect(
      await oneAfterTheOther(
        (conn, beforeCommit) => editParent(conn, edit(one, beforeCommit)),
        (conn) => giveAppAccess(conn, one.request('sunita')),
      ),
    ).toEqual([{ ok: 2 }, { refused: 'mobile_needed' }]);
    const two = await family();
    expect(
      await oneAfterTheOther(
        (conn, beforeCommit) => giveAppAccess(conn, two.request('sunita', { beforeCommit })),
        (conn) => editParent(conn, edit(two)),
      ),
    ).toEqual([{ ok: true }, { refused: 'mobile_needed' }]);
  });

  it(
    `PAR-TC-027 two different changes of one child's guardians: one is saved, the other refused (${ROUNDS} rounds each)`,
    async () => {
      const actions = [
        (d, conn) => giveAppAccess(conn, d.request('sunita')),
        (d, conn) => markNoAppAccess(conn, d.request('rohit')),
        (d, conn) => markNoAppAccess(conn, d.request('sunita')),
        (d, conn) => unlinkGuardian(conn, d.request('rohit')),
        (d, conn) => setPickUp(conn, d.request('rohit', { mayPickUp: 1 })),
        (d, conn) => makePrimaryContact(conn, d.request('rohit')),
      ];
      for (let round = 0; round < ROUNDS; round += 1) {
        // Another pair every round. In round 5, 11 and 17 both do the same (a double click).
        const pair = [actions[round % actions.length], actions[(round * 2 + 1) % actions.length]];
        const d = await family();
        const outcomes = await all(pair.map((action, i) => action(d, people[i])));
        expect(outcomes.filter((o) => o.refused === 'record_changed')).toHaveLength(1);
        expect(outcomes.filter((o) => 'ok' in o)).toHaveLength(1);
        expect(await guardiansVersionOf(d.studentId)).toBe(2);
        const unlinkings = await rows('SELECT id FROM guardian_unlinkings WHERE student_id = ?', [
          d.studentId,
        ]);
        expect(Object.keys(await linksOf(d.studentId)).length + unlinkings.length).toBe(3);
      }
    },
    TIMEOUT,
  );

  it(
    `PAR-TC-028 four people save one parent with the same version: one is saved (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const parentId = await f.parent(school);
        const outcomes = await all(
          people.map((conn, i) =>
            editParent(conn, {
              schoolId: school.id,
              userId: school.userId,
              parentId,
              version: 1,
              changes: { full_name: `Parent ${'ABCD'[i]}` },
            }),
          ),
        );
        const saved = outcomes.findIndex((o) => o.ok === 2);
        expect(outcomes.filter((o) => o.refused === 'record_changed')).toHaveLength(3);
        const [row] = await rows(
          'SELECT full_name, version, last_changed_by_user_id AS userId FROM parents WHERE id = ?',
          [parentId],
        );
        expect(row).toEqual({
          full_name: `Parent ${'ABCD'[saved]}`,
          version: 2,
          userId: school.userId,
        });
      }
    },
    TIMEOUT,
  );

  it(
    `PAR-TC-029 a family of siblings changed by four people at once: no raw error, and every rule holds (${ROUNDS} rounds)`,
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const diya = await family();
        // The brother has the same guardians, linked in the other order.
        const brotherId = await f.student(school);
        const link = (name, slot) =>
          f.guardian(school, brotherId, diya.parents[name], { app_access_slot: slot });
        const links = {
          sunita: await link('sunita', 1),
          rohit: await link('rohit', 2),
          neha: await link('neha', null),
        };
        const brother = (name) =>
          diya.request(name, { studentId: brotherId, guardianId: links[name] });
        const outcomes = await all([
          round % 2
            ? markNoAppAccess(people[0], diya.request('rohit'))
            : makePrimaryContact(people[0], diya.request('sunita')),
          unlinkGuardian(people[1], brother('rohit')),
          registerSibling(
            people[2],
            sibling([diya.parents.sunita, diya.parents.rohit, diya.parents.neha]),
          ),
          editParent(people[3], {
            schoolId: school.id,
            userId: school.userId,
            parentId: diya.parents.neha,
            version: 1,
            changes: { mobile: null },
          }),
        ]);
        // Neha has app access for Diya all the time. Everything else can be saved.
        expect(outcomes.map((o) => o.refused)).toEqual([
          undefined,
          undefined,
          undefined,
          'mobile_needed',
        ]);
        expect((await linksOf(brotherId))[diya.parents.neha].slot).toBe(2);
        const wrong = await rows(
          `SELECT g.id FROM student_guardians g JOIN parents p ON p.id = g.parent_id
           WHERE g.school_id = ? AND g.app_access_slot IS NOT NULL
             AND (g.no_app_access = 1 OR p.mobile IS NULL)`,
          [school.id],
        );
        expect(wrong).toEqual([]);
        const withoutPrimary = await rows(
          `SELECT s.id FROM students s WHERE s.id IN (?) AND NOT EXISTS (
             SELECT 1 FROM student_guardians g WHERE g.student_id = s.id AND g.app_access_slot = 1)`,
          [[diya.studentId, brotherId, outcomes[2].ok]],
        );
        expect(withoutPrimary).toEqual([]);
      }
    },
    TIMEOUT,
  );

  it('PAR-TC-030 "Make primary contact" that does not know the mark yet is refused by MySQL and changes nothing', async () => {
    const d = await family({ sunita: { link: { no_app_access: 1 } } });
    const before = await linksOf(d.studentId);
    expect(await errorOf(makePrimaryContact(people[0], d.request('sunita')))).toMatch(
      /chk_student_guardians_no_app_access/,
    );
    expect(await linksOf(d.studentId)).toEqual(before);
  });
});
