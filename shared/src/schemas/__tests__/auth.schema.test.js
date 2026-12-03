import {
  loginSchema,
  twoStepVerifySchema,
  twoStepResendSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptInvitationSchema,
} from '../auth.schema.js';
import { authMessages as m } from '../../messages/auth.messages.js';
import { commonMessages } from '../../messages/common.messages.js';
import { formatMessage } from '../../messages/format.js';
import { LIMITS } from '../../limits.js';
import { ERROR_CODES } from '../../errors/codes.js';
import { validateWith } from '../../validation/joi.js';
import * as authConstants from '../../constants/auth.js';
import * as shared from '../../../index.js';

const L = LIMITS.auth;

// The field errors exactly as the API (error.fields) and the form receive them.
const fieldErrors = (schema, input) => {
  const result = validateWith(schema, input);
  expect(result.fields).toBeDefined();
  return result.fields;
};
const valueOf = (schema, input) => {
  const result = validateWith(schema, input);
  expect(result.fields).toBeUndefined();
  return result.value;
};

const hex = (n, c = 'a') => c.repeat(n);
const TOKEN = hex(64, '0').slice(0, 60) + 'abcd';
const CHALLENGE = hex(64, 'f');
// A well-formed address of exactly n characters: "a@" + DNS labels of at most 50 + ".com".
const emailOfLength = (n) => {
  let domain = '';
  let left = n - 6; // "a@" and ".com"
  while (left > 0) {
    const label = Math.min(50, domain ? left - 1 : left);
    domain += (domain ? '.' : '') + 'b'.repeat(label);
    left = n - 6 - domain.length;
  }
  return `a@${domain}.com`;
};

describe('loginSchema', () => {
  test('valid email login: trims and lower-cases the email, keepLoggedIn defaults to false', () => {
    expect(
      valueOf(loginSchema, { identifier: '  Meera.Nair@Example.COM ', password: ' pw ' }),
    ).toEqual({
      identifier: 'meera.nair@example.com',
      password: ' pw ', // passwords are never trimmed
      keepLoggedIn: false,
    });
  });

  test('valid staff ID login: trims and upper-cases, keepLoggedIn converts "true"', () => {
    expect(
      valueOf(loginSchema, { identifier: ' gis-stf-0042 ', password: 'x', keepLoggedIn: 'true' }),
    ).toEqual({ identifier: 'GIS-STF-0042', password: 'x', keepLoggedIn: true });
  });

  test('boundaries: email of 254 and staff ID of 20 characters pass', () => {
    expect(
      valueOf(loginSchema, { identifier: emailOfLength(L.emailMax), password: 'x' }).identifier,
    ).toHaveLength(254);
    expect(
      valueOf(loginSchema, { identifier: 'A'.repeat(L.staffIdMax), password: 'x' }).identifier,
    ).toHaveLength(20);
    expect(
      valueOf(loginSchema, { identifier: 'a@b.com', password: 'p'.repeat(L.passwordMax) }),
    ).toBeDefined();
  });

  test.each([
    ['missing', undefined, m.identifier.required],
    ['empty', '', m.identifier.required],
    ['whitespace only', '   ', m.identifier.required],
    ['not a string', 123, m.identifier.required],
    ['null', null, m.identifier.required],
    ['email without domain', 'meera@', m.identifier.emailInvalid],
    ['email with two @', 'a@b@c.com', m.identifier.emailInvalid],
    ['non-ASCII email (chk_users_email_ascii)', 'mééra@example.com', m.identifier.emailInvalid],
    ['email of 255 characters', emailOfLength(L.emailMax + 1), m.identifier.emailMax],
    ['staff ID with a space', 'GIS STF', m.identifier.staffIdInvalid],
    ['staff ID with a symbol', 'GIS_STF!', m.identifier.staffIdInvalid],
    ['staff ID of 21 characters', 'A'.repeat(L.staffIdMax + 1), m.identifier.staffIdMax],
  ])('identifier %s → "%s"', (_label, identifier, message) => {
    expect(fieldErrors(loginSchema, { identifier, password: 'x' })).toEqual({
      identifier: [message],
    });
  });

  test.each([
    ['missing', undefined, m.loginPassword.required],
    ['empty', '', m.loginPassword.required],
    ['not a string', 12345678, m.loginPassword.required],
    ['73 characters', 'p'.repeat(L.passwordMax + 1), m.loginPassword.max],
  ])('password %s → "%s"', (_label, password, message) => {
    expect(fieldErrors(loginSchema, { identifier: 'a@b.com', password })).toEqual({
      password: [message],
    });
  });

  test('keepLoggedIn that is not a boolean → keepLoggedIn.invalid', () => {
    expect(
      fieldErrors(loginSchema, { identifier: 'a@b.com', password: 'x', keepLoggedIn: 'yes' }),
    ).toEqual({
      keepLoggedIn: [m.keepLoggedIn.invalid],
    });
  });

  test('an empty body reports both required fields at once', () => {
    expect(fieldErrors(loginSchema, {})).toEqual({
      identifier: [m.identifier.required],
      password: [m.loginPassword.required],
    });
  });

  test('unknown keys (for example schoolId) are refused', () => {
    expect(fieldErrors(loginSchema, { identifier: 'a@b.com', password: 'x', schoolId: 2 })).toEqual(
      {
        schoolId: [commonMessages.unknownField],
      },
    );
  });
});

describe('twoStepVerifySchema', () => {
  test('valid: trims the code', () => {
    expect(valueOf(twoStepVerifySchema, { challengeToken: CHALLENGE, code: ' 012345 ' })).toEqual({
      challengeToken: CHALLENGE,
      code: '012345',
    });
  });

  test.each([
    ['missing', undefined, m.code.required],
    ['empty', '', m.code.required],
    ['whitespace only', '   ', m.code.required],
    ['5 digits', '12345', m.code.invalid],
    ['7 digits', '1234567', m.code.invalid],
    ['letters', '12a456', m.code.invalid],
    ['inner space', '123 456', m.code.invalid],
    ['a number, not a string', 123456, m.code.invalid],
  ])('code %s → "%s"', (_label, code, message) => {
    expect(fieldErrors(twoStepVerifySchema, { challengeToken: CHALLENGE, code })).toEqual({
      code: [message],
    });
  });

  test.each([
    ['missing', undefined],
    ['empty', ''],
    ['63 characters', hex(63)],
    ['65 characters', hex(65)],
    ['upper-case hex', hex(64, 'A')],
    ['not hex', hex(64, 'g')],
    ['not a string', 42],
  ])('challengeToken %s → challengeToken.invalid', (_label, challengeToken) => {
    expect(fieldErrors(twoStepVerifySchema, { challengeToken, code: '123456' })).toEqual({
      challengeToken: [m.challengeToken.invalid],
    });
  });

  test('unknown keys are refused', () => {
    expect(
      fieldErrors(twoStepVerifySchema, { challengeToken: CHALLENGE, code: '123456', userId: 1 }),
    ).toEqual({
      userId: [commonMessages.unknownField],
    });
  });
});

describe('twoStepResendSchema', () => {
  test('valid', () => {
    expect(valueOf(twoStepResendSchema, { challengeToken: CHALLENGE })).toEqual({
      challengeToken: CHALLENGE,
    });
  });

  test('missing token, and a code is not accepted here', () => {
    expect(fieldErrors(twoStepResendSchema, { code: '123456' })).toEqual({
      challengeToken: [m.challengeToken.invalid],
      code: [commonMessages.unknownField],
    });
  });
});

describe('forgotPasswordSchema', () => {
  test('valid email and staff ID are normalized like the login', () => {
    expect(valueOf(forgotPasswordSchema, { identifier: ' A@B.com ' })).toEqual({
      identifier: 'a@b.com',
    });
    expect(valueOf(forgotPasswordSchema, { identifier: 'gis-1' })).toEqual({ identifier: 'GIS-1' });
  });

  test.each([
    ['', m.identifier.required],
    ['x@', m.identifier.emailInvalid],
    ['GIS 1', m.identifier.staffIdInvalid],
    [emailOfLength(L.emailMax + 1), m.identifier.emailMax],
    ['A'.repeat(L.staffIdMax + 1), m.identifier.staffIdMax],
  ])('identifier %p → "%s"', (identifier, message) => {
    expect(fieldErrors(forgotPasswordSchema, { identifier })).toEqual({ identifier: [message] });
  });

  test('missing identifier and unknown key', () => {
    expect(fieldErrors(forgotPasswordSchema, { email: 'a@b.com' })).toEqual({
      identifier: [m.identifier.required],
      email: [commonMessages.unknownField],
    });
  });
});

describe.each([
  ['resetPasswordSchema', resetPasswordSchema],
  ['acceptInvitationSchema', acceptInvitationSchema],
])('%s (AUTH-BR-07, AUTH-BR-27, AUTH-BR-38)', (_name, schema) => {
  const valid = { token: TOKEN, password: 'Greenfield2026', confirmPassword: 'Greenfield2026' };
  const withPassword = (password) => ({ token: TOKEN, password, confirmPassword: password });

  test('valid input is returned unchanged (passwords are never trimmed)', () => {
    expect(valueOf(schema, valid)).toEqual(valid);
    expect(valueOf(schema, withPassword(' abcdef1 '))).toEqual(withPassword(' abcdef1 '));
  });

  test('boundaries: 8 and 72 characters pass; any alphabet counts as a letter', () => {
    expect(valueOf(schema, withPassword('abcdefg1'))).toBeDefined();
    expect(valueOf(schema, withPassword(`${'a'.repeat(71)}1`))).toBeDefined();
    expect(valueOf(schema, withPassword('пароль12'))).toBeDefined();
  });

  test.each([
    ['missing', undefined, [m.password.required]],
    ['empty', '', [m.password.required]],
    ['not a string', 12345678, [m.password.required]],
    ['7 characters', 'abcdef1', [m.password.min]],
    ['73 characters', `${'a'.repeat(72)}1`, [m.password.max]],
    ['72 characters but more than 72 bytes', `${'é'.repeat(71)}1`, [m.password.maxBytes]],
    ['no letter', '12345678', [m.password.letter]],
    ['no number', 'abcdefgh', [m.password.number]],
    ['short and no number', 'abc', [m.password.min, m.password.number]],
  ])('password %s', (_label, password, messages) => {
    const fields = fieldErrors(schema, {
      token: TOKEN,
      password,
      confirmPassword: 'Greenfield2026',
    });
    expect(fields.password).toEqual(messages);
  });

  test.each([
    ['missing', undefined, m.confirmPassword.required],
    ['empty', '', m.confirmPassword.required],
    ['not a string', 1, m.confirmPassword.required],
    ['different', 'Greenfield2027', m.confirmPassword.mismatch],
    ['different by case', 'greenfield2026', m.confirmPassword.mismatch],
  ])('confirmPassword %s → "%s" (error on confirmPassword)', (_label, confirmPassword, message) => {
    expect(fieldErrors(schema, { ...valid, confirmPassword })).toEqual({
      confirmPassword: [message],
    });
  });

  test.each([
    ['missing', undefined],
    ['empty', ''],
    ['63 characters', hex(63)],
    ['65 characters', hex(65)],
    ['upper-case hex', hex(64, 'A')],
    ['not hex', hex(64, 'z')],
  ])('token %s → linkToken.invalid', (_label, token) => {
    expect(fieldErrors(schema, { ...valid, token })).toEqual({ token: [m.linkToken.invalid] });
  });

  test('unknown keys are refused (for example userId)', () => {
    expect(fieldErrors(schema, { ...valid, userId: 3 })).toEqual({
      userId: [commonMessages.unknownField],
    });
  });

  test('the "differs from current" rule is a service rule: only its message exists', () => {
    expect(m.password.sameAsCurrent).toEqual(expect.any(String));
    expect(valueOf(schema, valid)).toBeDefined();
  });
});

describe('auth messages and limits', () => {
  test('length messages state the shared limits', () => {
    expect(m.identifier.emailMax).toContain(String(L.emailMax));
    expect(m.identifier.staffIdMax).toContain(String(L.staffIdMax));
    expect(m.loginPassword.max).toContain(String(L.passwordMax));
    expect(m.password.max).toContain(String(L.passwordMax));
    expect(m.password.min).toContain(String(L.passwordMin));
    expect(m.code.required).toContain(String(L.twoStepCodeLength));
    expect(m.code.invalid).toContain(String(L.twoStepCodeLength));
  });

  test('every auth message is a non-empty string', () => {
    const walk = (node) =>
      Object.values(node).flatMap((v) => (typeof v === 'string' ? [v] : walk(v)));
    for (const text of walk(m)) expect(text.trim().length).toBeGreaterThan(0);
  });

  test('formatMessage fills placeholders and keeps unknown ones', () => {
    expect(formatMessage(m.errors.codeWrong, { n: 2 })).toBe(
      "That code doesn't match. You have 2 tries left.",
    );
    expect(formatMessage(m.alerts.lockedText, { count: 5, time: '10:45 AM' })).toBe(
      'There were 5 wrong passwords in a row. Try again at 10:45 AM, or reset your password to unlock now.',
    );
    expect(formatMessage(m.errors.notStaff, {})).toBe(m.errors.notStaff);
  });
});

describe('auth error codes', () => {
  test.each([
    ['INVALID_CREDENTIALS', 401, m.errors.invalidCredentials],
    ['ACCOUNT_LOCKED', 423, m.errors.accountLocked],
    ['ACCOUNT_DISABLED', 403, m.errors.accountDisabled],
    ['NOT_STAFF', 403, m.errors.notStaffGeneric],
    ['NO_MOBILE', 403, m.errors.noMobile],
    ['TWO_STEP_CODE_WRONG', 401, m.errors.codeWrongGeneric],
    ['TWO_STEP_CODE_EXPIRED', 401, m.errors.codeExpired],
    ['TWO_STEP_ATTEMPTS_EXHAUSTED', 401, m.errors.attemptsExhausted],
    ['TWO_STEP_CHALLENGE_ENDED', 401, m.errors.challengeEnded],
    ['TWO_STEP_RESEND_TOO_EARLY', 429, m.errors.resendTooEarlyGeneric],
    ['TWO_STEP_RESEND_LIMIT', 429, m.errors.resendLimit],
    ['LINK_INVALID', 400, m.errors.linkInvalid],
    ['SESSION_EXPIRED', 401, m.errors.sessionExpired],
    ['SCHOOL_NOT_FOUND', 404, m.errors.schoolNotFound],
  ])('%s → %i with its shared message', (code, status, message) => {
    expect(ERROR_CODES[code]).toEqual({ code, status, message });
  });

  test('no default error message contains a placeholder', () => {
    for (const def of Object.values(ERROR_CODES)) expect(def.message).not.toMatch(/\{\w+\}/);
  });
});

describe('auth constants', () => {
  test('lists are frozen', () => {
    for (const value of Object.values(authConstants)) {
      if (typeof value === 'object') expect(Object.isFrozen(value)).toBe(true);
    }
  });

  test('staff and two-step roles are seeded roles; super_admin is not a staff role', () => {
    const all = authConstants.ALL_ROLE_CODES;
    expect(all).toHaveLength(9);
    for (const code of [...authConstants.STAFF_ROLE_CODES, ...authConstants.TWO_STEP_ROLE_CODES]) {
      expect(all).toContain(code);
    }
    expect(authConstants.STAFF_ROLE_CODES).not.toContain('super_admin');
  });

  test('permission codes fit permissions.code and its CHECK format', () => {
    for (const code of authConstants.PERMISSION_CODES) {
      expect(code.length).toBeLessThanOrEqual(L.permissionCodeMax);
      expect(code).toMatch(/^[a-z][a-z_]{1,29}[.][a-z][a-z_]{1,28}$/);
    }
    for (const code of authConstants.ALL_ROLE_CODES) {
      expect(code.length).toBeLessThanOrEqual(L.roleCodeMax);
      expect(code).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
    }
  });

  test('toIdentifierLookup follows AUTH-BR-03', () => {
    expect(authConstants.toIdentifierLookup('a@b.com')).toEqual({ email: 'a@b.com' });
    expect(authConstants.toIdentifierLookup('GIS-STF-1')).toEqual({ staffId: 'GIS-STF-1' });
  });

  test('the package entry exports the auth schemas, messages and constants', () => {
    expect(shared.loginSchema).toBe(loginSchema);
    expect(shared.authMessages).toBe(m);
    expect(shared.AUTH_EVENT_TYPES).toBe(authConstants.AUTH_EVENT_TYPES);
    expect(shared.AUTH_EVENTS).toBe(authConstants.AUTH_EVENTS);
    expect(shared.REVOKE_REASONS).toBe(authConstants.REVOKE_REASONS);
    expect(shared.formatMessage).toBe(formatMessage);
  });

  // AUTH-TC-393: the keyed constants are derived from the ENUM lists (one source of truth).
  test('AUTH_EVENTS and REVOKE_REASONS key every ENUM value by its upper-case name, frozen', () => {
    const { AUTH_EVENTS, AUTH_EVENT_TYPES, REVOKE_REASONS, SIGN_IN_SESSION_REVOKE_REASONS } =
      authConstants;
    expect(Object.values(AUTH_EVENTS)).toEqual([...AUTH_EVENT_TYPES]);
    expect(Object.values(REVOKE_REASONS)).toEqual([...SIGN_IN_SESSION_REVOKE_REASONS]);
    for (const [key, value] of [...Object.entries(AUTH_EVENTS), ...Object.entries(REVOKE_REASONS)])
      expect(key).toBe(value.toUpperCase());
    expect(AUTH_EVENTS.LOGIN_FAILED).toBe('login_failed');
    expect(REVOKE_REASONS.LOGOUT).toBe('logout');
    expect(Object.isFrozen(AUTH_EVENTS)).toBe(true);
    expect(Object.isFrozen(REVOKE_REASONS)).toBe(true);
  });
});
