// SMS and email senders (AUTH-BR-18, AUTH-BR-28, db.md "Notes for stage 4" DB-6). AUTH-TC-076, 077.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, jest, test } from '@jest/globals';
import { createLogEmailSender, createLogSmsSender, createSenders } from '../auth.senders.js';

const fakeLogger = () => ({ info: jest.fn() });

describe('log-only senders (AUTH-TC-076)', () => {
  test('the SMS sender only writes to the log, with the mobile masked', async () => {
    const logger = fakeLogger();
    const sms = createLogSmsSender({ logger });
    await sms.send({ to: '+919845012345', message: 'Your code is 123456' });
    expect(sms.kind).toBe('log');
    expect(logger.info).toHaveBeenCalledTimes(1);
    const [fields] = logger.info.mock.calls[0];
    expect(fields).toEqual({ channel: 'sms', to: '+91********45', message: 'Your code is 123456' });
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('9845012345');
  });

  test('the email sender only writes to the log, with the address masked', async () => {
    const logger = fakeLogger();
    const email = createLogEmailSender({ logger });
    await email.send({ to: 'meera@greenfield.example', subject: 'Reset', text: 'Link: /reset/x' });
    expect(email.kind).toBe('log');
    const [fields] = logger.info.mock.calls[0];
    expect(fields).toEqual({
      channel: 'email',
      to: 'm***@greenfield.example',
      subject: 'Reset',
      text: 'Link: /reset/x',
    });
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('meera@');
  });
});

describe('createSenders (AUTH-TC-077)', () => {
  test('development and test get the log-only senders', () => {
    for (const nodeEnv of ['development', 'test']) {
      const senders = createSenders({
        isProduction: nodeEnv === 'production',
        logger: fakeLogger(),
      });
      expect(senders.sms.kind).toBe('log');
      expect(senders.email.kind).toBe('log');
    }
  });

  test('production refuses to start with the log-only senders', () => {
    expect(() => createSenders({ isProduction: true, logger: fakeLogger() })).toThrow(
      /production.*log-only/i,
    );
  });
});

describe('server start in production (AUTH-TC-077)', () => {
  test('node src/server.js with NODE_ENV=production exits 1 before touching the database', () => {
    const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
    // Synthetic values only, so the env schema passes and the senders check is what stops it
    // (the child also loads backend/.env, so every value that could fail validation is given).
    // DB_HOST points nowhere: the process must stop before connecting.
    const result = spawnSync(process.execPath, ['src/server.js'], {
      cwd: backendRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        LOG_LEVEL: 'fatal',
        DB_HOST: '127.0.0.1',
        DB_PORT: '1',
        DB_USER: 'nobody',
        DB_NAME: 'never_used',
        DB_NAME_TEST: 'never_used_test',
        JWT_ACCESS_SECRET: 'a'.repeat(40),
        JWT_REFRESH_SECRET: 'b'.repeat(40),
        TWO_STEP_CODE_SECRET: 'c'.repeat(40),
        // Process env wins over backend/.env: empty means unset, whatever that file says.
        DEFAULT_SCHOOL_SLUG: '',
        APP_BASE_DOMAIN: 'schools.example',
        TRUST_PROXY: 'false',
        COOKIE_SECURE: 'true',
      },
    });
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toMatch(/log-only SMS and email senders/);
    expect(`${result.stdout}${result.stderr}`).not.toMatch(/Database connected/);
  });
});
