// The migration 20261204160000-extend-parents on the *_test database: down, up with rows that exist
// already, and an up that fails at any step. It changes two tables that stay, with their data, so every
// step has its own undo. Test cases: docs/execution/parents/TEST-CASES.md.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Sequelize } from 'sequelize';
import { sequelize } from '../index.js';
import { deleteTestSchools, makeFixtures } from '../../test/studentsFixtures.js';
import guard from '../../test/testDbGuard.cjs';

const require = createRequire(import.meta.url);
const migration = require('../../migrations/20261204160000-extend-parents.cjs');
const TIMEOUT = 300_000;
const run = (sql, replacements) => sequelize.query(sql, { replacements });
const f = makeFixtures(run);
const qi = sequelize.getQueryInterface();

// The complete definition of every table and trigger, as MySQL writes it.
const snapshot = async () => {
  const [tables] = await run(
    `SELECT TABLE_NAME AS name FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME`,
  );
  const lines = [];
  for (const { name } of tables) {
    const [[row]] = await run(`SHOW CREATE TABLE \`${name}\``);
    lines.push(row['Create Table'].replace(/ AUTO_INCREMENT=\d+/, ''));
  }
  const [triggers] = await run(
    `SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tbl, ACTION_TIMING AS timing,
            EVENT_MANIPULATION AS event, ACTION_STATEMENT AS body
     FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY TRIGGER_NAME`,
  );
  return [...lines, ...triggers.map((trigger) => JSON.stringify(trigger))];
};

// A QueryInterface that stops at step `failAt` (1 = the first change of the database).
const stepping = (failAt = Infinity) => {
  const counter = { steps: 0 };
  const step = (action) => {
    counter.steps += 1;
    if (counter.steps === failAt) throw new Error(`stopped at step ${failAt}`);
    return action();
  };
  const queryInterface = new Proxy(qi, {
    get(target, name) {
      if (name === 'sequelize') return { query: (sql) => step(() => target.sequelize.query(sql)) };
      if (['addColumn', 'addConstraint', 'addIndex', 'createTable'].includes(name)) {
        return (...args) => step(() => target[name](...args));
      }
      return target[name].bind(target);
    },
  });
  return { queryInterface, counter };
};

let applied;
let isApplied = true;
const up = async (queryInterface = qi) => {
  await migration.up(queryInterface, Sequelize);
  isApplied = true;
};
const down = async () => {
  await migration.down(qi);
  isApplied = false;
};
beforeAll(async () => {
  guard.assertTestDb();
  await deleteTestSchools(run);
  applied = await snapshot();
}, TIMEOUT);
// sequelize_meta says "applied" all the time, so the schema must be there again whatever happened.
afterAll(async () => {
  try {
    if (!isApplied) await up();
    await deleteTestSchools(run);
  } finally {
    await sequelize.close();
  }
}, TIMEOUT);

describe('parents migration', () => {
  it(
    'PAR-TC-012 down removes exactly what up added, and up again gives the same schema',
    async () => {
      await down();
      const without = await snapshot();
      const text = without.join('\n');
      for (const name of [
        'alternate_number',
        'no_app_access',
        'may_pick_up',
        'guardian_unlinkings',
        'trg_parents_changed_by',
        'parents_last_changed_by',
      ]) {
        expect([name, text.includes(name)]).toEqual([name, false]);
      }
      // Only the three tables and their four new triggers differ.
      expect(applied.filter((line) => !without.includes(line))).toHaveLength(3 + 4);
      await up();
      expect(await snapshot()).toEqual(applied);
    },
    TIMEOUT,
  );

  it(
    'PAR-TC-013 existing rows keep every value; "last changed" is the day they were added, not today',
    async () => {
      await down();
      const school = await f.school();
      const old = { created_at: '2026-04-02 08:00:00', updated_at: '2026-05-03 09:00:00' };
      const parentId = await f.parent(school, { address: '12 Lake Road', ...old });
      const studentId = await f.student(school);
      const linkId = await f.guardian(school, studentId, parentId, { app_access_slot: 1, ...old });
      const read = async () => [
        (await run('SELECT * FROM parents WHERE id = ?', [parentId]))[0][0],
        (await run('SELECT * FROM student_guardians WHERE id = ?', [linkId]))[0][0],
      ];
      const [parent, link] = await read();
      await up();
      expect(await read()).toEqual([
        {
          ...parent,
          alternate_number: null,
          version: 1,
          last_changed_at: parent.created_at,
          last_changed_by_user_id: null,
        },
        { ...link, no_app_access: 0, may_pick_up: 0 },
      ]);
    },
    TIMEOUT,
  );

  it(
    'PAR-TC-014 an up that fails at any step leaves nothing behind, and can then be repeated',
    async () => {
      await down();
      const without = await snapshot();
      const { queryInterface, counter } = stepping();
      await up(queryInterface);
      await down();
      expect(counter.steps).toBeGreaterThan(20);
      for (let failAt = 1; failAt <= counter.steps; failAt += 1) {
        await expect(migration.up(stepping(failAt).queryInterface, Sequelize)).rejects.toThrow(
          `stopped at step ${failAt}`,
        );
        expect([failAt, await snapshot()]).toEqual([failAt, without]);
      }
      await up();
      expect(await snapshot()).toEqual(applied);
    },
    TIMEOUT,
  );
});
