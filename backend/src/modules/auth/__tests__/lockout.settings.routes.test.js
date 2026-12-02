// The lockout settings come from the environment, not code (AUTH-003, AUTH-BR-08): this file runs
// the app with AUTH_LOCK_THRESHOLD=3 and AUTH_LOCK_MINUTES=2 (process.env wins over backend/.env,
// config/loadEnv.cjs; the app is imported after setting them). AUTH-TC-166.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';

process.env.AUTH_LOCK_THRESHOLD = '3';
process.env.AUTH_LOCK_MINUTES = '2';

const { createApp } = await import('../../../app.js');
const { env } = await import('../../../config/env.js');
const { models, sequelize } = await import('../../../models/index.js');
const { hashPassword } = await import('../../../utils/password.js');

const { School, User, AuthEvent } = models;
const app = createApp();
const stamp = Date.now().toString(36);
let school;
let user;

beforeAll(async () => {
  school = await School.create({
    slug: `tc-lockenv-${stamp}`,
    code: `TE${Array.from({ length: 6 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')}`,
    name: 'Lock Settings Test School',
    shortName: 'LockEnv',
  });
  user = await User.create({
    schoolId: school.id,
    fullName: 'Lock Settings Person',
    email: `tc-lockenv-${stamp}@example.test`,
    passwordHash: await hashPassword('Correct-horse-42'),
  });
  await User.assignRole(user.id, 'teacher');
});

afterAll(async () => {
  await AuthEvent.destroy({ where: { schoolId: school.id } });
  await User.destroy({ where: { id: user.id } });
  await School.destroy({ where: { id: school.id } });
  await sequelize.close();
});

const wrong = () =>
  request(app)
    .post('/api/auth/login')
    .set('Host', `${school.slug}.${env.APP_BASE_DOMAIN}`)
    .send({ identifier: user.email, password: 'Wrong-horse-42' });

describe('other settings (AUTH-TC-166)', () => {
  test('threshold 3, 2 minutes: the 3rd wrong password locks for 2 minutes', async () => {
    const first = await wrong();
    expect(first.status).toBe(401);
    expect(first.body.error.details).toEqual({ threshold: 3, lockMinutes: 2 });
    expect((await wrong()).status).toBe(401);

    const before = Date.now();
    const third = await wrong();
    expect(third.status).toBe(423);
    expect(third.body.error.details).toMatchObject({ threshold: 3, lockMinutes: 2 });
    expect(third.body.error.message).toMatch(/^There were 3 wrong passwords in a row\. /);
    const unlockAt = new Date(third.body.error.details.unlockAt).getTime();
    expect(Math.abs(unlockAt - (before + 2 * 60_000))).toBeLessThan(5000);
  });
});
