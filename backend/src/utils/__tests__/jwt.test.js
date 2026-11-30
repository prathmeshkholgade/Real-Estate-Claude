import {
  signAccessToken,
  verifyAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
} from '../jwt.js';
import { hashPassword, verifyPassword } from '../password.js';

describe('jwt utils', () => {
  test('access token round-trips subject and roles', () => {
    const payload = verifyAccessToken(signAccessToken({ userId: 5, roles: ['admin'] }));
    expect(payload.sub).toBe('5');
    expect(payload.roles).toEqual(['admin']);
  });

  test('refresh token has a jti and a future expiry, and is not a valid access token', () => {
    const { token, jti, expiresAt } = signRefreshToken({ userId: 5 });
    expect(verifyRefreshToken(token).jti).toBe(jti);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(() => verifyAccessToken(token)).toThrow();
  });

  test('hashToken is a stable sha256 hex digest that differs from the token', () => {
    const h = hashToken('abc');
    expect(h).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken('abc')).toBe(h);
    expect(h).not.toBe('abc');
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
