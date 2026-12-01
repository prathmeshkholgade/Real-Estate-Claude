import { env, validateEnv } from '../env.js';

// Synthetic values only: never a real secret.
const secret = (c) => c.repeat(40);
const base = {
  NODE_ENV: 'development',
  DB_USER: 'u',
  DB_NAME: 'app',
  DB_NAME_TEST: 'app_test',
  JWT_ACCESS_SECRET: secret('a'),
  JWT_REFRESH_SECRET: secret('b'),
  TWO_STEP_CODE_SECRET: secret('c'),
};
const problems = (source) => {
  const { error } = validateEnv(source);
  return error ? error.details.map((d) => d.path.join('.')) : [];
};

describe('env schema: auth settings (AUTH-TC-059)', () => {
  test('defaults: lock after 5 wrong passwords for 5 minutes, base domain localhost', () => {
    const { value, error } = validateEnv(base);
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      AUTH_LOCK_THRESHOLD: 5,
      AUTH_LOCK_MINUTES: 5,
      APP_BASE_DOMAIN: 'localhost',
    });
    expect(value.DEFAULT_SCHOOL_SLUG).toBeUndefined();
    expect(value).not.toHaveProperty('JWT_REFRESH_EXPIRES_IN'); // removed: tokens end with their session
  });

  test('lock settings convert from strings and must be positive whole numbers', () => {
    expect(
      validateEnv({ ...base, AUTH_LOCK_THRESHOLD: '3', AUTH_LOCK_MINUTES: '15' }).value,
    ).toMatchObject({
      AUTH_LOCK_THRESHOLD: 3,
      AUTH_LOCK_MINUTES: 15,
    });
    expect(problems({ ...base, AUTH_LOCK_THRESHOLD: '0', AUTH_LOCK_MINUTES: '1.5' })).toEqual([
      'AUTH_LOCK_THRESHOLD',
      'AUTH_LOCK_MINUTES',
    ]);
  });

  test('TWO_STEP_CODE_SECRET is required outside tests, at least 32 characters', () => {
    const { TWO_STEP_CODE_SECRET: _omit, ...withoutSecret } = base;
    expect(problems(withoutSecret)).toEqual(['TWO_STEP_CODE_SECRET']);
    expect(problems({ ...withoutSecret, NODE_ENV: 'production' })).toEqual([
      'TWO_STEP_CODE_SECRET',
    ]);
    expect(problems({ ...base, TWO_STEP_CODE_SECRET: 'short' })).toEqual(['TWO_STEP_CODE_SECRET']);
  });

  test('TWO_STEP_CODE_SECRET must differ from both JWT secrets', () => {
    expect(problems({ ...base, TWO_STEP_CODE_SECRET: base.JWT_ACCESS_SECRET })).toEqual([
      'TWO_STEP_CODE_SECRET',
    ]);
    expect(problems({ ...base, TWO_STEP_CODE_SECRET: base.JWT_REFRESH_SECRET })).toEqual([
      'TWO_STEP_CODE_SECRET',
    ]);
  });

  test('in tests the secret may be missing; the running test env then has a random one', () => {
    const { TWO_STEP_CODE_SECRET: _omit, ...withoutSecret } = base;
    expect(problems({ ...withoutSecret, NODE_ENV: 'test' })).toEqual([]);
    expect(env.TWO_STEP_CODE_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.TWO_STEP_CODE_SECRET).not.toBe(env.JWT_ACCESS_SECRET);
    expect(env.TWO_STEP_CODE_SECRET).not.toBe(env.JWT_REFRESH_SECRET);
  });

  test('DEFAULT_SCHOOL_SLUG: a valid slug outside production, refused in production', () => {
    expect(
      validateEnv({ ...base, DEFAULT_SCHOOL_SLUG: 'greenfield' }).value.DEFAULT_SCHOOL_SLUG,
    ).toBe('greenfield');
    expect(problems({ ...base, DEFAULT_SCHOOL_SLUG: 'Green_Field' })).toEqual([
      'DEFAULT_SCHOOL_SLUG',
    ]);
    expect(
      problems({ ...base, NODE_ENV: 'production', DEFAULT_SCHOOL_SLUG: 'greenfield' }),
    ).toEqual(['DEFAULT_SCHOOL_SLUG']);
  });

  test('APP_BASE_DOMAIN must be a host name', () => {
    expect(validateEnv({ ...base, APP_BASE_DOMAIN: 'school.example' }).value.APP_BASE_DOMAIN).toBe(
      'school.example',
    );
    expect(problems({ ...base, APP_BASE_DOMAIN: 'http://x/' })).toEqual(['APP_BASE_DOMAIN']);
  });
});
