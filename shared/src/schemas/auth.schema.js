import { Joi } from '../validation/joi.js';
import { authMessages as m } from '../messages/auth.messages.js';
import { LIMITS } from '../limits.js';

const L = LIMITS.auth;

// Email: trimmed and lower-cased BEFORE the format check (db.md "Notes for stage 4", DB-8), ASCII
// only so it agrees with chk_users_email_ascii, at most 254 characters (users.email). The format is
// checked only when the length is fine, so a too-long address gets one message, not two.
const emailFormat = Joi.string().email({ tlds: false, allowUnicode: false });
const email = Joi.string()
  .trim()
  .lowercase()
  .max(L.emailMax)
  .custom((value, helpers) =>
    value.length > L.emailMax || !emailFormat.validate(value).error
      ? value
      : helpers.error('string.email'),
  )
  .messages({
    'string.base': m.identifier.required,
    'string.empty': m.identifier.required,
    'string.max': m.identifier.emailMax,
    'string.email': m.identifier.emailInvalid,
  });

// Staff ID: trimmed and upper-cased (stored upper-case, chk_users_staff_id_format), 1-20 of
// A-Z, 0-9 and "-".
const staffId = Joi.string()
  .trim()
  .uppercase()
  .max(L.staffIdMax)
  .pattern(/^[A-Z0-9-]+$/)
  .messages({
    'string.base': m.identifier.required,
    'string.empty': m.identifier.required,
    'string.max': m.identifier.staffIdMax,
    'string.pattern.base': m.identifier.staffIdInvalid,
  });

// "Email or staff ID" (AUTH-BR-03): with "@" it is an email, otherwise a staff ID. The validated
// value is the normalized string; toIdentifierLookup (constants/auth.js) turns it into the
// { email } or { staffId } argument of User.findByIdentifier.
const identifier = Joi.alternatives()
  .conditional(Joi.string().pattern(/@/), { then: email, otherwise: staffId })
  .required()
  .messages({
    'any.required': m.identifier.required,
    'alternatives.any': m.identifier.required,
    'alternatives.match': m.identifier.required,
    'alternatives.types': m.identifier.required,
  });

// The password typed at login: never trimmed, only required (V-LOG-02); the 72 limit stops huge
// bodies reaching bcrypt. A wrong or weak password is the service's INVALID_CREDENTIALS.
const loginPassword = Joi.string().max(L.passwordMax).required().messages({
  'any.required': m.loginPassword.required,
  'string.base': m.loginPassword.required,
  'string.empty': m.loginPassword.required,
  'string.max': m.loginPassword.max,
});

// bcrypt reads only the first 72 BYTES: a 72-character password with non-ASCII letters is longer.
const utf8Bytes = (value) => new TextEncoder().encode(value).length;

// A password being set (reset, invitation): AUTH-BR-07, 8-72 characters (and at most 72 UTF-8
// bytes), at least one letter (any alphabet) and one digit 0-9. Never trimmed. Each failed rule is
// reported (abortEarly: false), so "abc" gets both the min and the number message.
const newPassword = Joi.string()
  .min(L.passwordMin)
  .max(L.passwordMax)
  .custom((value, helpers) => {
    if (value.length <= L.passwordMax && utf8Bytes(value) > L.passwordMax)
      return helpers.error('password.maxBytes');
    if (!/\p{L}/u.test(value)) return helpers.error('password.letter');
    if (!/[0-9]/.test(value)) return helpers.error('password.number');
    return value;
  })
  .required()
  .messages({
    'any.required': m.password.required,
    'string.base': m.password.required,
    'string.empty': m.password.required,
    'string.min': m.password.min,
    'string.max': m.password.max,
    'password.maxBytes': m.password.maxBytes,
    'password.letter': m.password.letter,
    'password.number': m.password.number,
  });

// Must equal `password` (the error lands on confirmPassword).
const confirmPassword = Joi.any()
  .required()
  .custom((value, helpers) => {
    if (typeof value !== 'string' || value === '') return helpers.error('confirm.required');
    const { password } = helpers.state.ancestors[0];
    return value === password ? value : helpers.error('confirm.mismatch');
  })
  .messages({
    'any.required': m.confirmPassword.required,
    'confirm.required': m.confirmPassword.required,
    'confirm.mismatch': m.confirmPassword.mismatch,
  });

const hexToken = (length, message) =>
  Joi.string()
    .trim()
    .length(length)
    .pattern(/^[0-9a-f]+$/)
    .required()
    .messages({
      'any.required': message,
      'string.base': message,
      'string.empty': message,
      'string.length': message,
      'string.pattern.base': message,
    });

const challengeToken = hexToken(L.challengeTokenLength, m.challengeToken.invalid);
const linkToken = hexToken(L.resetTokenLength, m.linkToken.invalid);

// POST /api/auth/login (AD-LOG-01)
export const loginSchema = Joi.object({
  identifier,
  password: loginPassword,
  keepLoggedIn: Joi.boolean().default(false).messages({ 'boolean.base': m.keepLoggedIn.invalid }),
});

// POST /api/auth/two-step/verify (AD-LOG-02)
export const twoStepVerifySchema = Joi.object({
  challengeToken,
  code: Joi.string()
    .trim()
    .pattern(new RegExp(`^[0-9]{${L.twoStepCodeLength}}$`))
    .required()
    .messages({
      'any.required': m.code.required,
      'string.base': m.code.invalid,
      'string.empty': m.code.required,
      'string.pattern.base': m.code.invalid,
    }),
});

// POST /api/auth/two-step/resend
export const twoStepResendSchema = Joi.object({ challengeToken });

// POST /api/auth/password/forgot
export const forgotPasswordSchema = Joi.object({ identifier });

// POST /api/auth/password/reset
export const resetPasswordSchema = Joi.object({
  token: linkToken,
  password: newPassword,
  confirmPassword,
});

// POST /api/auth/invitation/accept (first password, AUTH-BR-38): same rules as a reset
export const acceptInvitationSchema = Joi.object({
  token: linkToken,
  password: newPassword,
  confirmPassword,
});
