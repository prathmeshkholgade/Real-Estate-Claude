// updateChallenge follows the lock rule of db.md "Rules for services" (AUTH-TC-392): the users row
// is locked first, the attempt is found by its token hash with a plain read, and only then locked
// by primary key, so no locking read ever runs on a secondary index of login_challenges.
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { models, sequelize } from '../../../models/index.js';
import { updateChallenge } from '../twoStep.repository.js';

const TOKEN_HASH = 'a'.repeat(63) + '9';
let schoolId;
let userId;

beforeAll(async () => {
  const school = await models.School.create({
    slug: 'tc-twostep-repo',
    code: 'TCTR',
    name: 'T',
    shortName: 'T',
  });
  schoolId = school.id;
  const [id] = await sequelize.query(
    'INSERT INTO users (school_id, full_name, email) VALUES (?, ?, ?)',
    { replacements: [schoolId, 'Test Person', 'tc.twostep.repo@test.example'] },
  );
  userId = id;
  await sequelize.query(
    `INSERT INTO login_challenges (user_id, token_hash, code_hash, code_sent_at, code_expires_at,
       keep_logged_in, expires_at)
     VALUES (?, ?, ?, NOW(), NOW() + INTERVAL 5 MINUTE, 0, NOW() + INTERVAL 15 MINUTE)`,
    { replacements: [userId, TOKEN_HASH, 'b'.repeat(64)] },
  );
});

afterAll(async () => {
  await sequelize.query('DELETE FROM users WHERE id = ?', { replacements: [userId] });
  await sequelize.query('DELETE FROM schools WHERE id = ?', { replacements: [schoolId] });
  await sequelize.close();
});

describe('updateChallenge lock order (AUTH-TC-392)', () => {
  test('users row FOR UPDATE, then a plain read by token hash, then FOR UPDATE by primary key', async () => {
    const sql = [];
    const previous = sequelize.options.logging;
    sequelize.options.logging = (text) => sql.push(text);
    let seen;
    try {
      const outcome = await updateChallenge(userId, TOKEN_HASH, async ({ challenge }) => {
        seen = challenge;
        return { outcome: 'ok' };
      });
      expect(outcome).toBe('ok');
    } finally {
      sequelize.options.logging = previous;
    }
    expect(seen).toMatchObject({ userId, tokenHash: TOKEN_HASH, status: 'pending' });

    const statements = sql.filter((s) => /FROM `(users|login_challenges)`/.test(s));
    const usersLock = statements.findIndex((s) => /FROM `users`.*FOR UPDATE/s.test(s));
    const byHash = statements.findIndex((s) =>
      /FROM `login_challenges`.*WHERE.*`token_hash` = /s.test(s),
    );
    const byId = statements.findIndex(
      (s) => /FROM `login_challenges`.*`id` = /s.test(s) && /FOR UPDATE/.test(s),
    );
    expect(usersLock).toBeGreaterThanOrEqual(0);
    expect(byHash).toBeGreaterThan(usersLock);
    expect(statements[byHash]).not.toMatch(/FOR UPDATE|LOCK IN SHARE MODE|FOR SHARE/);
    expect(byId).toBeGreaterThan(byHash);
    expect(statements[byId].split(' WHERE ')[1]).not.toMatch(/`token_hash`/);
  });

  test('a token hash of another account finds nothing and locks nothing on login_challenges', async () => {
    const sql = [];
    const previous = sequelize.options.logging;
    sequelize.options.logging = (text) => sql.push(text);
    let seen;
    try {
      await updateChallenge(userId, 'c'.repeat(64), async ({ challenge }) => {
        seen = challenge;
        return { outcome: null };
      });
    } finally {
      sequelize.options.logging = previous;
    }
    expect(seen).toBeNull();
    expect(sql.filter((s) => /FROM `login_challenges`.*FOR UPDATE/s.test(s))).toEqual([]);
  });
});
