// The seven students migrations on the *_test database: down, up again, and an up that fails. The whole
// schema (tables, columns, indexes, keys, CHECKs, triggers) is compared before and after. The real steps
// run through sequelize-cli, so sequelize_meta is right even if this file stops half-way: the next
// test run migrates again. Test cases: docs/execution/students/TEST-CASES.md.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Sequelize } from 'sequelize';
import { sequelize } from '../index.js';
import guard from '../../test/testDbGuard.cjs';

const require = createRequire(import.meta.url);
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const migrationsDir = path.join(backendRoot, 'src/migrations');
const FILES = readdirSync(migrationsDir)
  .filter((name) => /^20261203160\d00-.*\.cjs$/.test(name))
  .sort();
const AUTH_TABLES = [
  'academic_sessions',
  'auth_events',
  'login_challenges',
  'password_reset_tokens',
  'permissions',
  'refresh_tokens',
  'role_permissions',
  'roles',
  'schools',
  'sign_in_sessions',
  'user_roles',
  'users',
];
const NEW_AUTH_INDEXES = ['uq_academic_sessions_school_id_id', 'uq_users_school_id_id'];
const TIMEOUT = 600_000;

const cli = (command) => {
  guard.assertTestDb();
  execSync(`npx sequelize-cli ${command}`, {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'pipe',
  });
};

// Every object of the schema as one line of text. Data and AUTO_INCREMENT are not part of it.
const snapshot = async () => {
  const lines = [];
  const add = async (kind, sql) => {
    const [rows] = await sequelize.query(sql);
    for (const row of rows) lines.push(`${row.tbl} ${kind} ${JSON.stringify(row)}`);
  };
  const here =
    "TABLE_SCHEMA = DATABASE() AND TABLE_NAME NOT IN ('sequelize_meta', 'sequelize_data')";
  await add(
    'table',
    `SELECT TABLE_NAME AS tbl, ENGINE, TABLE_COLLATION, ROW_FORMAT
     FROM information_schema.TABLES WHERE ${here}`,
  );
  await add(
    'column',
    `SELECT TABLE_NAME AS tbl, COLUMN_NAME, ORDINAL_POSITION, COLUMN_TYPE, IS_NULLABLE,
            COLUMN_DEFAULT, EXTRA, GENERATION_EXPRESSION, COLLATION_NAME
     FROM information_schema.COLUMNS WHERE ${here}`,
  );
  await add(
    'index',
    `SELECT TABLE_NAME AS tbl, INDEX_NAME AS name, NON_UNIQUE,
            GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols
     FROM information_schema.STATISTICS WHERE ${here}
     GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE`,
  );
  await add(
    'key',
    `SELECT k.TABLE_NAME AS tbl, k.CONSTRAINT_NAME AS name, k.REFERENCED_TABLE_NAME AS target,
            GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION) AS cols,
            GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION) AS refs,
            r.DELETE_RULE, r.UPDATE_RULE
     FROM information_schema.KEY_COLUMN_USAGE k
     JOIN information_schema.REFERENTIAL_CONSTRAINTS r
       ON r.CONSTRAINT_SCHEMA = k.TABLE_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
     WHERE k.TABLE_SCHEMA = DATABASE()
     GROUP BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.REFERENCED_TABLE_NAME, r.DELETE_RULE, r.UPDATE_RULE`,
  );
  await add(
    'check',
    `SELECT t.TABLE_NAME AS tbl, c.CONSTRAINT_NAME AS name, c.CHECK_CLAUSE
     FROM information_schema.CHECK_CONSTRAINTS c
     JOIN information_schema.TABLE_CONSTRAINTS t
       ON t.CONSTRAINT_SCHEMA = c.CONSTRAINT_SCHEMA AND t.CONSTRAINT_NAME = c.CONSTRAINT_NAME
     WHERE c.CONSTRAINT_SCHEMA = DATABASE()`,
  );
  await add(
    'trigger',
    `SELECT EVENT_OBJECT_TABLE AS tbl, TRIGGER_NAME AS name, ACTION_TIMING, EVENT_MANIPULATION,
            ACTION_ORDER, ACTION_STATEMENT
     FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()`,
  );
  return lines.sort();
};
const ofAuth = (lines) => lines.filter((line) => AUTH_TABLES.includes(line.split(' ')[0]));

// A QueryInterface that stops at step `failAt` (1 = the first change of the schema). With `dry`
// nothing reaches the database, only the steps are counted.
const stepping = ({ failAt = Infinity, dry = false } = {}) => {
  const real = sequelize.getQueryInterface();
  const counter = { steps: 0 };
  const step = (action) => {
    counter.steps += 1;
    if (counter.steps === failAt) throw new Error(`stopped at step ${failAt}`);
    return dry ? undefined : action();
  };
  const queryInterface = new Proxy(real, {
    get(target, name) {
      if (name === 'sequelize') return { query: (sql) => step(() => target.sequelize.query(sql)) };
      if (['createTable', 'addIndex', 'addConstraint'].includes(name)) {
        return (...args) => step(() => target[name](...args));
      }
      if (dry && name === 'tableExists') return async () => false;
      return target[name].bind(target);
    },
  });
  return { queryInterface, counter };
};

let applied;
let withoutStudents;
beforeAll(async () => {
  // The sample data goes first, with its files: without its tables nobody would know their names.
  cli(
    'db:seed:undo --seed 20261203170000-students-dev-sample.cjs --seeders-path src/seeders/sample',
  );
  applied = await snapshot();
  cli(`db:migrate:undo:all --to ${FILES[0]}`);
  withoutStudents = await snapshot();
}, TIMEOUT);
afterAll(async () => {
  cli('db:migrate'); // nothing to do unless a test above failed
  await sequelize.close();
}, TIMEOUT);

describe('students migrations', () => {
  it('STU-TC-086 down removes the 13 tables and the two indexes, and nothing else of auth', async () => {
    expect(FILES).toHaveLength(7);
    expect(withoutStudents).toEqual(ofAuth(withoutStudents));
    expect(withoutStudents).toEqual(
      ofAuth(applied).filter(
        (line) => !NEW_AUTH_INDEXES.some((name) => line.includes(`"${name}"`)),
      ),
    );
    expect(ofAuth(applied)).toHaveLength(withoutStudents.length + 2);
    // MySQL may drop an index on its own when another one can serve a key: auth still has every index
    // that its own migration names.
    const source = readFileSync(
      path.join(migrationsDir, '20261130120000-create-auth-schema.cjs'),
      'utf8',
    );
    for (const name of new Set(source.match(/\b(uq|idx)_[a-z_]+\b/g))) {
      expect([name, withoutStudents.some((line) => line.includes(`"name":"${name}"`))]).toEqual([
        name,
        true,
      ]);
    }
  });

  it(
    'STU-TC-087 an up that fails at its first or last step leaves nothing behind, and can then be repeated',
    async () => {
      for (const file of FILES) {
        const migration = require(path.join(migrationsDir, file));
        const before = await snapshot();
        const dry = stepping({ dry: true });
        await migration.up(dry.queryInterface, Sequelize);
        const { steps } = dry.counter;
        expect(steps).toBeGreaterThan(1);
        for (const failAt of [1, steps]) {
          await expect(
            migration.up(stepping({ failAt }).queryInterface, Sequelize),
          ).rejects.toThrow(`stopped at step ${failAt}`);
          expect(await snapshot()).toEqual(before);
        }
        cli(`db:migrate --to ${file}`);
      }
    },
    TIMEOUT,
  );

  it(
    'STU-TC-088 after down and up the whole schema is exactly the same',
    async () => {
      cli('db:migrate'); // migrations of later modules, when there are any
      expect(await snapshot()).toEqual(applied);
    },
    TIMEOUT,
  );

  it(
    'STU-TC-089 an up never touches a table that already exists',
    async () => {
      const before = await snapshot();
      const migration = require(path.join(migrationsDir, FILES[1]));
      await expect(migration.up(sequelize.getQueryInterface(), Sequelize)).rejects.toThrow(
        'table grades already exists',
      );
      expect(await snapshot()).toEqual(before);
    },
    TIMEOUT,
  );
});
