// STU-BR-91 on the database: the shared functions (shared/src/text/names.js) and the CHECKs
// chk_<table>_full_name agree on every character, real names in Indian scripts are stored unchanged,
// and the duplicate search finds the same name however it was typed, but never two different ones.
// Everything is rolled back. Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { cleanName, isAcceptableName } from '@real-estate/shared';
import { sequelize } from '../index.js';
import { makeFixtures, sequelizeRun } from '../../test/studentsFixtures.js';
import { SAME_CHILD, studentListQuery } from '../../test/studentsProtocol.js';

let t;
let q;
let f;
beforeEach(async () => {
  t = await sequelize.transaction();
  q = sequelizeRun(sequelize, t);
  f = makeFixtures(q);
});
afterEach(async () => {
  await t.rollback();
});
afterAll(async () => {
  await sequelize.close();
});

const hex = (code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
const stored = (name) => cleanName(name) === name && isAcceptableName(name);

// [script, a name as people write it, the same name with or without the joiners]
const SAME = [
  ['Hindi, ZWJ', 'क्\u200Dषमा शर्मा', 'क्षमा शर्मा'],
  ['Hindi, ZWNJ', 'क्\u200Cषमा शर्मा', 'क्षमा शर्मा'],
  ['Marathi, ZWJ', 'दर्\u200Dया पाटील', 'दर्या पाटील'],
  ['Marathi, ZWNJ', 'वाङ्\u200Cमयी जोशी', 'वाङ्मयी जोशी'],
  ['Malayalam, ZWJ', 'രാജന്\u200D മേനോന്\u200D', 'രാജന് മേനോന്'],
  ['Malayalam, new and old way to write it', 'രാജൻ മേനോൻ', 'രാജന്\u200D മേനോന്\u200D'],
  ['Urdu, ZWNJ', 'خان\u200Cزادہ', 'خانزادہ'],
  ['Bengali, ZWJ', 'র\u200D্যাচেল বসু', 'র্যাচেল বসু'],
];
// Two different names of the same script. Several differ only in one mark.
const DIFFERENT = [
  ['राम शर्मा', 'रमा शर्मा'],
  ['सिंह', 'सिह'],
  ['रवि पाटील', 'रवी पाटील'],
  ['ज़ारा', 'जारा'],
  ['सुनील', 'सुनिल'],
  ['രാജൻ', 'രാജു'],
  ['രാജൻ', 'രാജ'],
  ['রবি', 'রবী'],
  ['চাঁদ', 'চাদ'],
  ['خان', 'جان'],
  ['José Rao', 'Jose Rao'],
];

const isDuplicate = async (school, typed) => {
  const name = cleanName(typed);
  const [found] = await q(`SELECT id FROM students WHERE school_id = ? AND ${SAME_CHILD}`, [
    school.id,
    '2014-03-14',
    name,
    name,
  ]);
  return found.length > 0;
};

describe('names on the database (STU-BR-91)', () => {
  it('STU-TC-098 the CHECK accepts exactly the characters that the shared functions leave and accept', async () => {
    // The four CHECKs have the same text, so one table proves them all.
    const [clauses] = await q(
      `SELECT CONSTRAINT_NAME AS name, CHECK_CLAUSE AS clause
       FROM information_schema.CHECK_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME IN
         ('chk_parents_full_name', 'chk_students_full_name', 'chk_student_drafts_full_name',
          'chk_student_draft_guardians_full_name')`,
    );
    expect(clauses).toHaveLength(4);
    expect(new Set(clauses.map((c) => c.clause)).size).toBe(1);

    const school = await f.school();
    // Same columns and CHECKs as parents. IGNORE skips the rows that a CHECK refuses.
    await q('CREATE TEMPORARY TABLE names_copy LIKE parents');
    const codes = [];
    for (let code = 0; code <= 0x1ffff; code += 1) {
      if (code < 0xd800 || code > 0xdfff) codes.push(code); // surrogates are not characters
    }
    for (let code = 0xe0000; code <= 0xe01ff; code += 1) codes.push(code); // tags, variation selectors
    // In the middle of a name, and alone.
    const forms = [(char) => `a${char}b`, (char) => char];
    const wrong = [];
    for (const form of forms) {
      await q('DELETE FROM names_copy');
      for (let i = 0; i < codes.length; i += 4000) {
        const batch = codes.slice(i, i + 4000);
        await q('INSERT IGNORE INTO names_copy (id, school_id, full_name) VALUES ?', [
          batch.map((code) => [code + 1, school.id, form(String.fromCodePoint(code))]),
        ]);
      }
      const [rows] = await q('SELECT id, full_name AS name FROM names_copy');
      const inDb = new Map(rows.map((r) => [r.id - 1, r.name]));
      for (const code of codes) {
        const name = form(String.fromCodePoint(code));
        // Stored exactly as it was given, or not at all.
        if (stored(name) !== (inDb.get(code) === name)) wrong.push([hex(code), stored(name)]);
        if (inDb.has(code) && inDb.get(code) !== name) wrong.push([hex(code), 'changed']);
      }
    }
    expect(wrong).toEqual([]);
    await q('DROP TEMPORARY TABLE names_copy');
  }, 120_000);

  it('STU-TC-099 real names with zero-width joiners are accepted and stored unchanged in all four tables', async () => {
    const school = await f.school();
    const draftId = await f.draft(school);
    for (const [script, ...names] of SAME) {
      for (const [i, name] of names.entries()) {
        expect([script, cleanName(name), isAcceptableName(name)]).toEqual([script, name, true]);
        const ids = {
          parents: await f.parent(school, { full_name: name }),
          students: await f.student(school, { full_name: name }),
          student_drafts: await f.draft(school, { full_name: name }),
          student_draft_guardians: await f.draftGuardian(school, draftId, {
            full_name: name,
            position: 1 + i,
          }),
        };
        for (const [table, id] of Object.entries(ids)) {
          const [[row]] = await q(`SELECT HEX(full_name) AS hex FROM ${table} WHERE id = ?`, [id]);
          expect([script, table, row.hex]).toEqual([
            script,
            table,
            Buffer.from(name).toString('hex').toUpperCase(),
          ]);
        }
      }
      await q('DELETE FROM student_draft_guardians WHERE draft_id = ?', [draftId]);
    }
  });

  it('STU-TC-100 the duplicate search finds the same name with and without joiners, with other spaces and capitals', async () => {
    for (const [script, one, two] of SAME) {
      for (const [existing, typed] of [
        [one, two],
        [two, one],
      ]) {
        const school = await f.school();
        await f.student(school, { full_name: existing });
        const [first, ...rest] = typed.split(' ');
        const versions = [
          typed,
          `\t${typed}\r\n`,
          `${typed}\u200B`,
          `\uFEFF${[first, ...rest].join('\u00A0')}`,
          [first, ...rest].join(' \u2003\n '),
        ];
        for (const version of versions) {
          expect([script, JSON.stringify(version), await isDuplicate(school, version)]).toEqual([
            script,
            JSON.stringify(version),
            true,
          ]);
        }
      }
    }
    const school = await f.school();
    await f.student(school, { full_name: 'Asha Rao' });
    expect(await isDuplicate(school, 'ASHA\u00A0rao')).toBe(true);
    expect(await isDuplicate(school, 'Asha Raoo')).toBe(false);
  });

  it('STU-TC-101 two different names of one script are never called duplicates', async () => {
    for (const pair of DIFFERENT) {
      for (const [existing, typed] of [pair, [...pair].reverse()]) {
        const school = await f.school();
        await f.student(school, { full_name: existing });
        expect([existing, typed, await isDuplicate(school, typed)]).toEqual([
          existing,
          typed,
          false,
        ]);
        expect(await isDuplicate(school, existing)).toBe(true);
      }
    }
  });

  // LIKE compares character by character, so it is stricter than the duplicate search. No rule asks for
  // more. If this changes, db.md ("Student list") changes too.
  it('STU-TC-102 the search of the list finds a name with a joiner as it is stored, and not without the joiner', async () => {
    const school = await f.school();
    const sectionId = await f.section(school, await f.grade(school));
    const names = SAME.slice(0, 5).map(([, withJoiner]) => withJoiner);
    for (const [i, name] of names.entries()) {
      const id = await f.student(school, { full_name: name });
      await f.guardian(school, id, await f.parent(school), { app_access_slot: 1 });
      await f.enrolment(school, id, sectionId, { roll_number: i + 1 });
    }
    const search = async (text) => {
      const query = studentListQuery({ schoolId: school.id, today: '2026-12-03', search: text });
      return (await q(query.sql, query.params))[0].map((r) => r.full_name);
    };
    for (const name of names) {
      expect(await search(name)).toContain(name);
      expect(await search(name.replace(/[\u200C\u200D]/g, ''))).toEqual([]);
    }
  });
});
