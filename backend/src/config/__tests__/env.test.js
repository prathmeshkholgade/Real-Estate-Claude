import { env, validateEnv } from '../env.js';
import { RESERVED_SLUGS } from '../../modules/auth/portal.constants.js';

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
const prodBase = {
  ...base,
  NODE_ENV: 'production',
  APP_BASE_DOMAIN: 'schools.example',
  COOKIE_SECURE: 'true',
};
const problems = (source) => {
  const { error } = validateEnv(source);
  return error ? error.details.map((d) => d.path.join('.')) : [];
};

describe('env schema: COOKIE_SECURE (AUTH-TC-402)', () => {
  test('production refuses to start unless COOKIE_SECURE is true', () => {
    const { COOKIE_SECURE: _omit, ...withoutCookieSecure } = prodBase;
    for (const source of [withoutCookieSecure, { ...prodBase, COOKIE_SECURE: 'false' }]) {
      const { error } = validateEnv(source);
      expect(error.details.map((d) => d.message)).toEqual([
        'COOKIE_SECURE must be true in production (HTTPS-only cookies)',
      ]);
    }
    expect(problems({ ...prodBase, COOKIE_SECURE: '' })).toContain('COOKIE_SECURE');
    expect(validateEnv(prodBase).value.COOKIE_SECURE).toBe(true);
  });

  test.each(['development', 'test'])('%s: false by default, true allowed', (NODE_ENV) => {
    expect(validateEnv({ ...base, NODE_ENV }).value.COOKIE_SECURE).toBe(false);
    expect(validateEnv({ ...base, NODE_ENV, COOKIE_SECURE: 'true' }).value.COOKIE_SECURE).toBe(
      true,
    );
  });
});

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

  test('lock settings have upper bounds: threshold at most 20, minutes at most 1440 (AUTH-TC-178)', () => {
    expect(
      validateEnv({ ...base, AUTH_LOCK_THRESHOLD: '20', AUTH_LOCK_MINUTES: '1440' }).value,
    ).toMatchObject({ AUTH_LOCK_THRESHOLD: 20, AUTH_LOCK_MINUTES: 1440 });
    expect(problems({ ...base, AUTH_LOCK_THRESHOLD: '21', AUTH_LOCK_MINUTES: '1441' })).toEqual([
      'AUTH_LOCK_THRESHOLD',
      'AUTH_LOCK_MINUTES',
    ]);
    expect(problems({ ...base, AUTH_LOCK_THRESHOLD: '256' })).toEqual(['AUTH_LOCK_THRESHOLD']);
  });

  test('TWO_STEP_CODE_SECRET is required outside tests, at least 32 characters', () => {
    const { TWO_STEP_CODE_SECRET: _omit, ...withoutSecret } = base;
    expect(problems(withoutSecret)).toEqual(['TWO_STEP_CODE_SECRET']);
    expect(
      problems({
        ...withoutSecret,
        NODE_ENV: 'production',
        APP_BASE_DOMAIN: 'schools.example',
        COOKIE_SECURE: 'true',
      }),
    ).toEqual(['TWO_STEP_CODE_SECRET']);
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
    expect(problems({ ...prodBase, DEFAULT_SCHOOL_SLUG: 'greenfield' })).toEqual([
      'DEFAULT_SCHOOL_SLUG',
    ]);
  });

  test('an empty DEFAULT_SCHOOL_SLUG (as in env.example) means unset, also in production (AUTH-TC-078)', () => {
    expect(validateEnv({ ...base, DEFAULT_SCHOOL_SLUG: '' }).value.DEFAULT_SCHOOL_SLUG).toBe(
      undefined,
    );
    expect(problems({ ...prodBase, DEFAULT_SCHOOL_SLUG: '' })).toEqual([]);
  });

  test('DEFAULT_SCHOOL_SLUG refuses the reserved slugs (the same list as the portal resolver)', () => {
    expect(RESERVED_SLUGS).toEqual(['admin', 'www', 'api']);
    for (const slug of RESERVED_SLUGS) {
      const { error } = validateEnv({ ...base, DEFAULT_SCHOOL_SLUG: slug });
      expect(error.details.map((d) => [d.path.join('.'), d.message])).toEqual([
        [
          'DEFAULT_SCHOOL_SLUG',
          'DEFAULT_SCHOOL_SLUG must not be a reserved slug (admin, www, api)',
        ],
      ]);
    }
  });

  test('APP_BASE_DOMAIN is required in production (no localhost default there)', () => {
    const { APP_BASE_DOMAIN: _omit, ...prodWithoutDomain } = prodBase;
    expect(problems(prodWithoutDomain)).toEqual(['APP_BASE_DOMAIN']);
    expect(problems({ ...prodWithoutDomain, APP_BASE_DOMAIN: '' })).toEqual(['APP_BASE_DOMAIN']);
    expect(validateEnv(prodBase).value.APP_BASE_DOMAIN).toBe('schools.example');
    // Outside production it still defaults to localhost.
    expect(validateEnv({ ...base, NODE_ENV: 'test' }).value.APP_BASE_DOMAIN).toBe('localhost');
  });

  test('APP_BASE_DOMAIN must be a host name', () => {
    expect(validateEnv({ ...base, APP_BASE_DOMAIN: 'school.example' }).value.APP_BASE_DOMAIN).toBe(
      'school.example',
    );
    expect(problems({ ...base, APP_BASE_DOMAIN: 'http://x/' })).toEqual(['APP_BASE_DOMAIN']);
  });
});

describe('env schema: TRUST_PROXY (AUTH-TC-075)', () => {
  const trust = (value) => validateEnv({ ...base, TRUST_PROXY: value });

  test('is off by default, when empty and with "false"', () => {
    expect(validateEnv(base).value.TRUST_PROXY).toBe(false);
    expect(trust('').value.TRUST_PROXY).toBe(false);
    expect(trust('false').value.TRUST_PROXY).toBe(false);
  });

  test('takes a hop count (1-10) or a list of trusted proxy addresses', () => {
    expect(trust('1').value.TRUST_PROXY).toBe(1);
    expect(trust('loopback, 10.0.0.0/8 ,::1').value.TRUST_PROXY).toEqual([
      'loopback',
      '10.0.0.0/8',
      '::1',
    ]);
  });

  test('refuses "true" (would trust any client), 0, 11 and anything else', () => {
    for (const bad of ['true', '0', '11', '1.5', 'everyone', '10.0.0.0/8, nope']) {
      expect(problems({ ...base, TRUST_PROXY: bad })).toEqual(['TRUST_PROXY']);
    }
  });
});

describe('env schema: test hooks and the test domain (AUTH-TC-235, AUTH-004 review fix 7)', () => {
  const testBase = { ...base, NODE_ENV: 'test' };

  test('ENABLE_TEST_HOOKS: off by default, "true" accepted only with NODE_ENV=test', () => {
    expect(validateEnv(testBase).value.ENABLE_TEST_HOOKS).toBe(false);
    expect(validateEnv({ ...testBase, ENABLE_TEST_HOOKS: '' }).value.ENABLE_TEST_HOOKS).toBe(false);
    expect(validateEnv({ ...testBase, ENABLE_TEST_HOOKS: 'true' }).value.ENABLE_TEST_HOOKS).toBe(
      true,
    );
    expect(problems({ ...base, ENABLE_TEST_HOOKS: 'true' })).toEqual(['ENABLE_TEST_HOOKS']);
    expect(problems({ ...prodBase, ENABLE_TEST_HOOKS: 'true' })).toEqual(['ENABLE_TEST_HOOKS']);
    expect(problems({ ...base, ENABLE_TEST_HOOKS: 'false' })).toEqual([]);
  });

  test('the running Jest env has the hooks on (src/test/testEnv.js)', () => {
    expect(env.testHooksEnabled).toBe(true);
  });

  test.each([
    'localhost',
    'school.localhost',
    'schools.test',
    'schools.example',
    'x.invalid',
    'example.com',
    '127.0.0.1',
  ])('NODE_ENV=test accepts the local or reserved domain %s', (domain) => {
    expect(problems({ ...testBase, APP_BASE_DOMAIN: domain })).toEqual([]);
  });

  test.each(['greenfield-school.in', 'schools.example.org.in', 'localhost.com', 'mytest.com'])(
    'NODE_ENV=test refuses the real-looking domain %s (the same domains are fine in development)',
    (domain) => {
      expect(problems({ ...testBase, APP_BASE_DOMAIN: domain })).toEqual(['APP_BASE_DOMAIN']);
      expect(problems({ ...base, APP_BASE_DOMAIN: domain })).toEqual([]);
    },
  );
});

describe('env schema: APP_PUBLIC_PORT (AUTH-TC-347, AUTH-007 review D1)', () => {
  test('optional; empty means unset; a port 1-65535 is kept as a number', () => {
    expect(validateEnv(base).value.APP_PUBLIC_PORT).toBeUndefined();
    expect(validateEnv({ ...base, APP_PUBLIC_PORT: '' }).value.APP_PUBLIC_PORT).toBeUndefined();
    expect(validateEnv({ ...base, APP_PUBLIC_PORT: '5173' }).value.APP_PUBLIC_PORT).toBe(5173);
    expect(validateEnv({ ...prodBase, APP_PUBLIC_PORT: '' }).value.APP_PUBLIC_PORT).toBeUndefined();
    expect(validateEnv({ ...prodBase, APP_PUBLIC_PORT: '8443' }).value.APP_PUBLIC_PORT).toBe(8443);
  });

  test.each(['0', '65536', '-1', '80.5', 'abc'])('refuses %s', (value) => {
    expect(problems({ ...base, APP_PUBLIC_PORT: value })).toEqual(['APP_PUBLIC_PORT']);
  });
});
