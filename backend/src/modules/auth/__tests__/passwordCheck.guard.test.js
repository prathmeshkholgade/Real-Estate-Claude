// AUTH-002 acceptance criterion 1: one credential-verification service, no other code checks
// passwords. Scans backend/src and fails when a password comparison appears anywhere but
// credentials.service.js (the one check) and utils/password.js (where verifyPassword is defined).
// Tests (__tests__ folders, src/test) are allowed to mock or call it. AUTH-TC-148.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from '@jest/globals';

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ALLOWED = new Set(['modules/auth/credentials.service.js', 'utils/password.js']);
const isTestPath = (relative) =>
  relative.split('/').includes('__tests__') || relative.startsWith('test/');

const sourceFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(c|m)?js$/.test(entry.name) ? [full] : [];
  });

// verifyPassword anywhere, or a bcrypt compare (bcrypt.compare, compareSync, a destructured
// `compare`) in a file that uses bcrypt / bcryptjs.
const passwordCheckIn = (code) => {
  if (/\bverifyPassword\b/.test(code)) return 'verifyPassword';
  if (/\bbcrypt(js)?\b/.test(code) && /\bcompare(Sync)?\b/.test(code)) return 'bcrypt compare';
  return null;
};

describe('only credentials.service.js checks passwords (AUTH-TC-148)', () => {
  test('the detector finds the forms a password check can take', () => {
    expect(passwordCheckIn('await verifyPassword(p, h)')).toBe('verifyPassword');
    expect(passwordCheckIn("import bcrypt from 'bcryptjs'; bcrypt.compare(p, h)")).toBe(
      'bcrypt compare',
    );
    expect(passwordCheckIn("const { compareSync } = require('bcryptjs')")).toBe('bcrypt compare');
    expect(passwordCheckIn("import bcrypt from 'bcryptjs'; bcrypt.hash(p, 12)")).toBeNull();
  });

  test('no file in backend/src outside the allowed ones compares a password', () => {
    const offenders = sourceFiles(srcRoot)
      .map((file) => path.relative(srcRoot, file).split(path.sep).join('/'))
      .filter((relative) => !ALLOWED.has(relative) && !isTestPath(relative))
      .map((relative) => [
        relative,
        passwordCheckIn(readFileSync(path.join(srcRoot, relative), 'utf8')),
      ])
      .filter(([, found]) => found)
      .map(([relative, found]) => `${relative}: ${found}`);
    expect(offenders).toEqual([]);
  });

  test('the allowed files exist (the guard would pass vacuously otherwise)', () => {
    for (const relative of ALLOWED) {
      expect(passwordCheckIn(readFileSync(path.join(srcRoot, relative), 'utf8'))).not.toBeNull();
    }
  });
});
