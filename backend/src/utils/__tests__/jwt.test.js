import {
  signAccessToken,
  verifyAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  signInSessionExpiresAt,
  hashToken,
  hashTwoStepCode,
} from '../jwt.js';
import { refreshCookieOptions, clearRefreshCookieOptions } from '../cookies.js';
import { hashPassword, verifyPassword } from '../password.js';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

const HOUR = 60 * 60 * 1000;
const inHours = (h) => new Date(Date.now() + h * HOUR);

describe('jwt utils', () => {
  test('verifyAccessToken refuses a token without a numeric exp (AUTH-TC-326)', () => {
    const noExp = jwt.sign({ schoolId: 2, roles: [], sid: 1 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: '5',
    });
    expect(() => verifyAccessToken(noExp)).toThrow();
  });

  test('access token carries subject, schoolId, roles and the session id sid (AUTH-TC-056, AUTH-TC-305)', () => {
    const payload = verifyAccessToken(
      signAccessToken({ userId: 5, schoolId: 2, roles: ['teacher'], sessionId: 900 }),
    );
    expect(payload.sub).toBe('5');
    expect(payload.schoolId).toBe(2);
    expect(payload.roles).toEqual(['teacher']);
    expect(payload.sid).toBe(900);
  });

  test.each([undefined, null, 0, -1, 1.5, 'abc'])(
    'an access token without a valid session id (%p) is never issued (AUTH-TC-305)',
    (sessionId) => {
      expect(() => signAccessToken({ userId: 5, schoolId: 2, roles: [], sessionId })).toThrow(
        TypeError,
      );
    },
  );

  test('a super admin access token has schoolId null (AUTH-TC-056)', () => {
    const payload = verifyAccessToken(
      signAccessToken({ userId: 1, roles: ['super_admin'], sessionId: 1 }),
    );
    expect(payload.schoolId).toBeNull();
  });

  test('refresh token expires exactly at the given session end, has a jti, and is not an access token (AUTH-TC-057)', () => {
    const sessionEnd = inHours(12);
    const { token, jti, expiresAt } = signRefreshToken({ userId: 5, expiresAt: sessionEnd });
    const payload = verifyRefreshToken(token);
    expect(payload.jti).toBe(jti);
    expect(payload.sub).toBe('5');
    expect(payload.exp).toBe(Math.floor(sessionEnd.getTime() / 1000));
    expect(expiresAt.getTime()).toBe(payload.exp * 1000);
    expect(() => verifyAccessToken(token)).toThrow();
  });

  test('two refresh tokens of one session share the end but not the jti (AUTH-TC-057)', () => {
    const sessionEnd = inHours(24 * 30);
    const a = signRefreshToken({ userId: 5, expiresAt: sessionEnd });
    const b = signRefreshToken({ userId: 5, expiresAt: sessionEnd });
    expect(a.expiresAt).toEqual(b.expiresAt);
    expect(a.jti).not.toBe(b.jti);
  });

  test.each([
    ['missing', undefined],
    ['in the past', new Date(Date.now() - 1000)],
    ['not a Date', '2030-01-01'],
    ['invalid Date', new Date('nope')],
  ])('signRefreshToken refuses an expiresAt that is %s (AUTH-TC-057)', (_label, expiresAt) => {
    expect(() => signRefreshToken({ userId: 5, expiresAt })).toThrow(TypeError);
  });

  test('sign-in session lasts 12 hours, or 30 days with keepLoggedIn (AUTH-TC-058, AUTH-BR-20)', () => {
    const now = new Date('2026-12-01T00:00:00.000Z');
    expect(signInSessionExpiresAt({ keepLoggedIn: false, now })).toEqual(
      new Date('2026-12-01T12:00:00.000Z'),
    );
    expect(signInSessionExpiresAt({ keepLoggedIn: true, now })).toEqual(
      new Date('2026-12-31T00:00:00.000Z'),
    );
  });

  test('hashToken is a stable sha256 hex digest that differs from the token', () => {
    const h = hashToken('abc');
    expect(h).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken('abc')).toBe(h);
    expect(h).not.toBe('abc');
  });

  test('hashTwoStepCode is a keyed HMAC, not the plain sha256 of the code (AUTH-TC-062)', () => {
    const h = hashTwoStepCode('123456');
    expect(h).toMatch(/^[a-f0-9]{64}$/);
    expect(hashTwoStepCode('123456')).toBe(h);
    expect(h).not.toBe(hashToken('123456'));
    expect(hashTwoStepCode('123457')).not.toBe(h);
  });
});

describe('refresh cookie options (AUTH-TC-058, AUTH-BR-20)', () => {
  test('keepLoggedIn: persistent cookie ending with the session', () => {
    const expiresAt = inHours(24 * 30);
    expect(refreshCookieOptions({ keepLoggedIn: true, expiresAt })).toEqual({
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'strict',
      path: '/api/auth',
      expires: expiresAt,
    });
  });

  test('not kept: browser-session cookie (no expires), even if an expiry is passed', () => {
    const options = refreshCookieOptions({ keepLoggedIn: false, expiresAt: inHours(12) });
    expect(options).not.toHaveProperty('expires');
    expect(options).not.toHaveProperty('maxAge');
    expect(options).not.toHaveProperty('domain'); // host-only
    expect(options.httpOnly).toBe(true);
  });

  test('keepLoggedIn without an expiry is a programming error', () => {
    expect(() => refreshCookieOptions({ keepLoggedIn: true })).toThrow(TypeError);
  });

  test('clear options match the path and flags, without an expiry', () => {
    expect(clearRefreshCookieOptions()).toEqual({
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'strict',
      path: '/api/auth',
    });
  });
});

describe('password utils', () => {
  test('hash verifies only the right password', async () => {
    const hash = await hashPassword('Correct horse 1');
    expect(hash).not.toContain('Correct horse 1');
    await expect(verifyPassword('Correct horse 1', hash)).resolves.toBe(true);
    await expect(verifyPassword('wrong', hash)).resolves.toBe(false);
  });
});
