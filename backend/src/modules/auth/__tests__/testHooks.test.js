// The test-only hook that lets Playwright read the latest two-step code (AUTH-004) exists only when
// NODE_ENV=test AND ENABLE_TEST_HOOKS=true, answers only loopback requests, and a test process runs
// only on a local or reserved test domain (review fix 7). AUTH-TC-204, 205, 232..234.
// (Its answers in a test process: twoStep.routes.test.js, AUTH-TC-199.)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, jest, test } from '@jest/globals';
import { env } from '../../../config/env.js';
import { createLogEmailSender, createLogSmsSender } from '../auth.senders.js';
import { createOutbox, getTestOutbox } from '../auth.testOutbox.js';
import { createTestHooksRouter, isLoopbackAddress, requireLoopback } from '../testHooks.routes.js';

describe('outbox and router switches (AUTH-TC-204)', () => {
  test('getTestOutbox: an outbox when the hooks are on (Jest sets ENABLE_TEST_HOOKS), null otherwise', () => {
    expect(env.testHooksEnabled).toBe(true);
    expect(getTestOutbox()).not.toBeNull();
    expect(getTestOutbox({ enabled: false })).toBeNull();
  });

  test('createTestHooksRouter: null when disabled or without an outbox', () => {
    expect(createTestHooksRouter({ enabled: false })).toBeNull();
    expect(createTestHooksRouter({ enabled: true, outbox: null })).toBeNull();
    expect(createTestHooksRouter({ enabled: true, outbox: createOutbox() })).not.toBeNull();
  });

  test('the log SMS sender records into the outbox only when given one', async () => {
    const outbox = createOutbox();
    const logger = { info: jest.fn() };
    await createLogSmsSender({ logger, outbox }).send({ to: '+919000000001', message: 'a 123456' });
    await createLogSmsSender({ logger }).send({ to: '+919000000002', message: 'b 654321' });
    expect(outbox.latest('sms', '+919000000001')).toMatchObject({ message: 'a 123456' });
    expect(outbox.latest('sms', '+919000000002')).toBeNull();
  });
});

describe('reset links in the outbox (AUTH-TC-346, AUTH-007)', () => {
  test('the log email sender records into the outbox only when given one; the hook reads the link', async () => {
    const outbox = createOutbox();
    const logger = { info: jest.fn() };
    const token = 'ab'.repeat(32);
    const text = `Open http://alpha.localhost/reset-password?token=${token} within 30 minutes.`;
    await createLogEmailSender({ logger, outbox }).send({ to: 'a@x.test', subject: 's', text });
    await createLogEmailSender({ logger }).send({ to: 'b@x.test', subject: 's', text });
    expect(outbox.latest('email', 'a@x.test')).toMatchObject({ message: text });
    expect(outbox.latest('email', 'b@x.test')).toBeNull();
    // The masked recipient goes to the log, the full address never.
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('a@x.test');

    const router = createTestHooksRouter({ enabled: true, outbox });
    const layer = router.stack.find((l) => l.route?.path === '/password/latest-reset-link/:email');
    const send = (email) => {
      const res = { json: jest.fn(), status: jest.fn(() => res) };
      try {
        layer.route.stack[0].handle({ params: { email } }, res);
        return res.json.mock.calls[0][0];
      } catch (err) {
        return err;
      }
    };
    expect(send(' A@X.test ').data).toEqual({
      link: `http://alpha.localhost/reset-password?token=${token}`,
      token,
      sentAt: expect.any(String),
    });
    expect(send('b@x.test')).toMatchObject({ code: 'NOT_FOUND' });

    // A later email without a reset link (an invitation, AUTH-008) does not hide it (review fix 5).
    await createLogEmailSender({ logger, outbox }).send({
      to: 'a@x.test',
      subject: 's',
      text: 'Welcome, no link here.',
    });
    expect(send('a@x.test').data.token).toBe(token);
    expect(outbox.latest('email', 'a@x.test', (m) => m.message.includes('Welcome'))).toMatchObject({
      message: 'Welcome, no link here.',
    });
  });
});

describe('invitation links in the outbox (AUTH-TC-358, AUTH-008)', () => {
  test('GET /invitation/latest-link/:email: the latest email that holds an invitation link', async () => {
    const outbox = createOutbox();
    const logger = { info: jest.fn() };
    const sender = createLogEmailSender({ logger, outbox });
    const invitation = 'cd'.repeat(32);
    const reset = 'ef'.repeat(32);
    await sender.send({
      to: 'a@x.test',
      subject: 's',
      text: `Open http://alpha.localhost/accept-invitation?token=${invitation} within 72 hours.`,
    });
    // A later reset email to the same address does not hide the invitation (the other order below).
    await sender.send({
      to: 'a@x.test',
      subject: 's',
      text: `Open http://alpha.localhost/reset-password?token=${reset} within 30 minutes.`,
    });
    const router = createTestHooksRouter({ enabled: true, outbox });
    const call = (path, email) => {
      const layer = router.stack.find((l) => l.route?.path === path);
      const res = { json: jest.fn(), status: jest.fn(() => res) };
      try {
        layer.route.stack[0].handle({ params: { email } }, res);
        return res.json.mock.calls[0][0];
      } catch (err) {
        return err;
      }
    };
    expect(call('/invitation/latest-link/:email', ' A@X.test ').data).toEqual({
      link: `http://alpha.localhost/accept-invitation?token=${invitation}`,
      token: invitation,
      sentAt: expect.any(String),
    });
    expect(call('/password/latest-reset-link/:email', 'a@x.test').data.token).toBe(reset);
    // The other order: a later invitation email does not hide the reset link.
    const later = '12'.repeat(32);
    await sender.send({
      to: 'a@x.test',
      subject: 's',
      text: `Open http://alpha.localhost/accept-invitation?token=${later} within 72 hours.`,
    });
    expect(call('/password/latest-reset-link/:email', 'a@x.test').data.token).toBe(reset);
    expect(call('/invitation/latest-link/:email', 'a@x.test').data.token).toBe(later);
    expect(call('/invitation/latest-link/:email', 'b@x.test')).toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('loopback only (AUTH-TC-232)', () => {
  test.each([
    ['127.0.0.1', true],
    ['::1', true],
    ['::ffff:127.0.0.1', true],
    ['10.0.0.5', false],
    ['203.0.113.9', false],
    ['::ffff:192.168.1.2', false],
    [undefined, false],
  ])('%s -> %s', (address, ok) => {
    expect(isLoopbackAddress(address)).toBe(ok);
    const next = jest.fn();
    // X-Forwarded-For is ignored: only the socket address counts.
    requireLoopback(
      { socket: { remoteAddress: address }, headers: { 'x-forwarded-for': '127.0.0.1' } },
      {},
      next,
    );
    if (ok) expect(next).toHaveBeenCalledWith(undefined);
    else expect(next.mock.calls[0][0]).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
});

// A child Node process with the given environment (every value that could fail validation is
// given; process env wins over backend/.env). It "sends" a code, builds the real app, asks for
// the hook over HTTP and prints the status, error code and whether an outbox exists. No database
// is touched.
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const runChild = (extraEnv) => {
  const script = `
    const { createApp } = await import('./src/app.js');
    const { getTestOutbox } = await import('./src/modules/auth/auth.testOutbox.js');
    const { getSenders } = await import('./src/modules/auth/auth.senders.js');
    await getSenders().sms.send({ to: '+919000000001', message: '123456 is your code' });
    const server = createApp().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const res = await fetch('http://127.0.0.1:' + port + '/api/test/two-step/latest-code/%2B919000000001');
    const body = await res.json();
    console.log(JSON.stringify({ status: res.status, code: body.error?.code, outbox: getTestOutbox() }));
    server.close();
    process.exit(0);
  `;
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: backendRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      LOG_LEVEL: 'fatal',
      DB_HOST: '127.0.0.1',
      DB_PORT: '1',
      DB_USER: 'nobody',
      DB_NAME: 'never_used',
      DB_NAME_TEST: 'never_used_test',
      JWT_ACCESS_SECRET: 'a'.repeat(40),
      JWT_REFRESH_SECRET: 'b'.repeat(40),
      TWO_STEP_CODE_SECRET: 'c'.repeat(40),
      DEFAULT_SCHOOL_SLUG: '',
      APP_BASE_DOMAIN: 'schools.example',
      TRUST_PROXY: 'false',
      COOKIE_SECURE: 'true',
      ENABLE_TEST_HOOKS: '',
      ...extraEnv,
    },
  });
};
const lastJson = (result) => JSON.parse(result.stdout.trim().split('\n').pop());

describe('absent unless NODE_ENV=test and ENABLE_TEST_HOOKS=true (AUTH-TC-205)', () => {
  test.each([
    ['development', '', { status: 404, code: 'NOT_FOUND', outbox: null }],
    ['test', '', { status: 404, code: 'NOT_FOUND', outbox: null }],
    ['test', 'true', { status: 200, code: undefined, outbox: {} }],
  ])(
    'NODE_ENV=%s ENABLE_TEST_HOOKS=%j: the hook route and the outbox',
    (nodeEnv, flag, expected) => {
      const result = runChild({ NODE_ENV: nodeEnv, ENABLE_TEST_HOOKS: flag });
      expect(result.stderr).not.toMatch(/Error/);
      expect(lastJson(result)).toEqual(expected);
    },
  );
});

describe('startup refusals (AUTH-TC-233, 234)', () => {
  test.each(['development', 'production'])(
    'ENABLE_TEST_HOOKS=true with NODE_ENV=%s: the process refuses to start',
    (nodeEnv) => {
      const result = runChild({ NODE_ENV: nodeEnv, ENABLE_TEST_HOOKS: 'true' });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/ENABLE_TEST_HOOKS is allowed only with NODE_ENV=test/);
    },
  );

  test('NODE_ENV=test on a real domain: the process refuses to start', () => {
    const result = runChild({
      NODE_ENV: 'test',
      ENABLE_TEST_HOOKS: 'true',
      APP_BASE_DOMAIN: 'greenfield-school.in',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/APP_BASE_DOMAIN must be localhost or a reserved test domain/);
    expect(result.stdout).toBe('');
  });
});
