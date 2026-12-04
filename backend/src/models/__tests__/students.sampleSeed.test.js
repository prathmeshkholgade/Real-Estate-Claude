// The opt-in sample seeder of the students module and its undo, inside one transaction that is rolled
// back, with the files in a temporary folder: the sample data that may already be in the *_test database
// is not changed. Test cases: docs/execution/students/TEST-CASES.md.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { sequelize } from '../index.js';
import { dateInZone, studentListQuery } from '../../test/studentsProtocol.js';
import { makeFixtures, sequelizeRun } from '../../test/studentsFixtures.js';

const require = createRequire(import.meta.url);
const authSample = require('../../seeders/sample/20261130130002-auth-dev-sample.cjs');
const sample = require('../../seeders/sample/20261203170000-students-dev-sample.cjs');
const { studentFilePath } = require('../../seeders/helpers/deleteStudentsData.cjs');
const reference = require('../../seeders/20261130130001-auth-roles-permissions.cjs');

const STUDENT_TABLES = [
  'grades',
  'sections',
  'parents',
  'students',
  'student_guardians',
  'student_enrolments',
  'student_transfers',
  'student_drafts',
  'student_draft_guardians',
  'student_documents',
  'student_imports',
  'school_counters',
];
const SLUGS = [authSample.SCHOOL.slug, sample.SECOND_SCHOOL.slug];

let t;
let q;
let uploads;
let queryInterface;
const uploadDir = process.env.UPLOAD_DIR;
beforeAll(async () => {
  uploads = mkdtempSync(path.join(os.tmpdir(), 'stu-sample-'));
  process.env.UPLOAD_DIR = uploads;
  t = await sequelize.transaction();
  q = sequelizeRun(sequelize, t);
  // The seeders open their own transaction; here it is the one that is rolled back.
  queryInterface = {
    tableExists: (name) => sequelize.getQueryInterface().tableExists(name),
    sequelize: {
      config: sequelize.config,
      QueryTypes: sequelize.constructor.QueryTypes,
      transaction: (work) => work(t),
      query: (sql, options) => sequelize.query(sql, { ...options, transaction: t }),
    },
  };
  const [[{ greenfield }]] = await q('SELECT COUNT(*) AS greenfield FROM schools WHERE slug = ?', [
    authSample.SCHOOL.slug,
  ]);
  if (Number(greenfield)) {
    await sample.down(queryInterface);
  } else {
    const [[{ roles }]] = await q('SELECT COUNT(*) AS roles FROM roles');
    if (!Number(roles)) await reference.up(queryInterface);
    await authSample.up(queryInterface);
  }
  await sample.up(queryInterface);
});
afterAll(async () => {
  await t.rollback();
  await sequelize.close();
  if (uploadDir === undefined) delete process.env.UPLOAD_DIR;
  else process.env.UPLOAD_DIR = uploadDir;
  rmSync(uploads, { recursive: true, force: true });
});

const storedFiles = () =>
  existsSync(path.join(uploads, 'students')) ? readdirSync(path.join(uploads, 'students')) : [];
const one = async (sql, params) => {
  const [[row]] = await q(sql, params);
  return Number(Object.values(row)[0]);
};

const EVERY_STATE =
  'every state: full section, one free seat, waiting change, leaving, left, cancelled, imported';

describe('students sample data', () => {
  const expectEveryState = async () => {
    const [[school]] = await q('SELECT id, UTC_TIMESTAMP() AS now FROM schools WHERE slug = ?', [
      SLUGS[0],
    ]);
    const [[session]] = await q(
      'SELECT starts_on, ends_on FROM academic_sessions WHERE school_id = ? AND is_current = 1',
      [school.id],
    );
    // The day the seeder counted from: the real one, kept inside the sample session.
    const today = sample.sampleDay(dateInZone(school.now, 'Asia/Kolkata'), session);
    const outside = await one(
      `SELECT COUNT(*) FROM student_transfers
       WHERE school_id = ? AND last_day NOT BETWEEN ? AND ?`,
      [school.id, session.starts_on, session.ends_on],
    );
    expect(outside).toBe(0);
    const [seats] = await q(
      `SELECT CONCAT(g.level, ' ', s.name) AS name, s.capacity - COUNT(e.id) AS free
       FROM sections s JOIN grades g ON g.id = s.grade_id
       LEFT JOIN student_enrolments e ON e.section_id = s.id AND e.is_seat_held = 1
       WHERE s.school_id = ? AND s.capacity = 3 GROUP BY s.id, g.level, s.name, s.capacity`,
      [school.id],
    );
    expect(Object.fromEntries(seats.map((s) => [s.name, Number(s.free)]))).toEqual({
      'grade_7 C': 0,
      'grade_7 D': 1,
    });
    const { sql, params } = studentListQuery({ schoolId: school.id, today, count: true });
    const enrolled = await one(sql, params);
    const total = await one('SELECT COUNT(*) FROM students WHERE school_id = ?', [school.id]);
    expect([total, enrolled]).toEqual([30, 29]); // one has left
    const states = {
      waiting: ['student_enrolments WHERE school_id = ? AND starts_on > ?', 1],
      leaving: [
        'student_transfers WHERE school_id = ? AND last_day > ? AND cancelled_at IS NULL',
        1,
      ],
      left: ['student_transfers WHERE school_id = ? AND last_day < ?', 1],
      cancelled: ['student_transfers WHERE school_id = ? AND ? AND cancelled_at IS NOT NULL', 1],
      newAdmission: ['students WHERE school_id = ? AND admission_date > ?', 2],
      imported: ['students WHERE school_id = ? AND ? AND nationality IS NULL', 12],
      drafts: ['student_drafts WHERE school_id = ? AND ?', 3],
      awaitingReview: [
        'student_documents WHERE school_id = ? AND ? AND student_id IS NOT NULL AND verified_at IS NULL',
        1,
      ],
      noMobile: ['parents WHERE school_id = ? AND ? AND mobile IS NULL', 1],
    };
    for (const [name, [from, expected]] of Object.entries(states)) {
      expect([name, await one(`SELECT COUNT(*) FROM ${from}`, [school.id, today])]).toEqual([
        name,
        expected,
      ]);
    }
    // The counters continue after the numbers that were given.
    const behind = await one(
      `SELECT COUNT(*) FROM students s JOIN school_counters c
         ON c.school_id = s.school_id AND c.counter = 'admission'
         AND c.year = SUBSTRING(s.admission_number, -9, 4)
       WHERE s.school_id = ? AND SUBSTRING(s.admission_number, -4) > c.last_number`,
      [school.id],
    );
    expect(behind).toBe(0);
    // Every document of the two sample schools has its file.
    const documents = await one(
      `SELECT COUNT(*) FROM student_documents d JOIN schools s ON s.id = d.school_id
       WHERE s.slug IN (?)`,
      [SLUGS],
    );
    expect(storedFiles()).toHaveLength(documents);
    expect(documents).toBeGreaterThan(30);
    // The second school has its own students, with a mobile and a name that also exist in the first.
    expect(
      await one('SELECT COUNT(DISTINCT school_id) FROM students WHERE full_name = ?', [
        'Aarav Sharma',
      ]),
    ).toBeGreaterThanOrEqual(2);
  };

  it(`STU-TC-092 shows ${EVERY_STATE}`, expectEveryState);

  it.each(['2026-04-02', '2027-03-20', '2027-04-01', '2031-01-01'])(
    `STU-TC-122 seeded on %s it also shows ${EVERY_STATE}`,
    async (day) => {
      await sample.down(queryInterface);
      await q('SET timestamp = UNIX_TIMESTAMP(?)', [`${day} 08:00:00`]);
      try {
        await sample.up(queryInterface);
        await expectEveryState();
      } finally {
        await q('SET timestamp = DEFAULT');
      }
    },
  );

  it('STU-TC-093 the undo removes everything of the sample schools, also what was added by hand, and the auth undo works after it', async () => {
    const [[school]] = await q('SELECT id, code FROM schools WHERE slug = ?', [SLUGS[0]]);
    const [[session]] = await q(
      'SELECT id FROM academic_sessions WHERE school_id = ? AND is_current = 1',
      [school.id],
    );
    const f = makeFixtures(q);
    const byHand = { ...school, sessionId: session.id };
    await f.guardian(byHand, await f.student(byHand), await f.parent(byHand), {
      app_access_slot: 1,
    });
    const other = await f.school();
    await f.student(other);
    await sample.down(queryInterface);
    for (const table of STUDENT_TABLES) {
      const left = await one(
        `SELECT COUNT(*) FROM ${table} x JOIN schools s ON s.id = x.school_id WHERE s.slug IN (?)`,
        [SLUGS],
      );
      expect([table, left]).toEqual([table, 0]);
    }
    expect(storedFiles()).toEqual([]);
    expect(await one('SELECT COUNT(*) FROM schools WHERE slug = ?', [SLUGS[1]])).toBe(0);
    expect(await one('SELECT COUNT(*) FROM students WHERE school_id = ?', [other.id])).toBe(1);

    // Accounts that other fixtures (Playwright) added to the sample school do not belong to this test.
    await q('DELETE FROM auth_events WHERE school_id = ?', [school.id]);
    await q('DELETE FROM users WHERE school_id = ? AND email NOT IN (?)', [
      school.id,
      authSample.ACCOUNTS.map((account) => account[2]),
    ]);
    // Students registered after the undo of this sample do not block the undo of the auth sample.
    await f.student(byHand);
    await authSample.down(queryInterface);
    expect(await one('SELECT COUNT(*) FROM schools WHERE slug = ?', [SLUGS[0]])).toBe(0);
  });

  it('STU-TC-123 a file path stays in the folder of the student files: only a UUID and a known extension', () => {
    const storageKey = '11111111-1111-4111-8111-111111111111';
    const folder = path.join(uploads, 'students');
    for (const extension of ['pdf', 'jpg', 'png', 'csv']) {
      expect(studentFilePath({ storageKey, extension })).toBe(
        path.join(folder, `${storageKey}.${extension}`),
      );
    }
    for (const [key, extension] of [
      ['../../secret', 'pdf'],
      ['..\\..\\secret', 'pdf'],
      ['/etc/passwd', 'pdf'],
      [`${storageKey}/../x`, 'pdf'],
      [`${storageKey}\n`, 'pdf'],
      [storageKey.replace('4111', 'ABCD'), 'pdf'],
      ['', 'pdf'],
      [undefined, 'pdf'],
      [storageKey, 'exe'],
      [storageKey, '/../../x.pdf'],
      [storageKey, ''],
    ]) {
      expect(() => studentFilePath({ storageKey: key, extension })).toThrow(/not allowed/);
    }
  });

  it('STU-TC-094 the seeder and its undo refuse a database that is not the test or the named one, and production', async () => {
    const refused = (database) => ({
      sequelize: {
        config: { database },
        transaction: () => Promise.reject(new Error('DB WAS TOUCHED')),
      },
    });
    for (const action of ['up', 'down']) {
      await expect(sample[action](refused('real_estate_prod'))).rejects.toThrow(
        /refuses database "real_estate_prod"/,
      );
    }
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(sample.up(refused(sequelize.config.database))).rejects.toThrow(/production/);
    } finally {
      process.env.NODE_ENV = before;
    }
  });
});
