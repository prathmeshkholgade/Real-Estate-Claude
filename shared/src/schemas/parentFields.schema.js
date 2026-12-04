// The fields of a parent or guardian, shared by the students and the parents module. Owner: students
// module. Every function returns a new Joi rule, so a module combines them in its own schemas:
//   Joi.object({ fullName: parentFields.fullName(), mobile: parentFields.mobile({ optional: true }) })
// An optional field that is missing, null, empty or only spaces becomes null, as it is stored.
import { Joi } from '../validation/joi.js';
import { parentFieldMessages as m } from '../messages/parentFields.messages.js';
import { LIMITS } from '../limits.js';
import { RELATIONSHIPS } from '../constants/students.js';
import { cleanName, isAcceptableName } from '../text/names.js';

/** Missing, null, '' and only spaces count as "not given" and become null. */
export const optionalField = (rule) => rule.empty(Joi.valid('', null)).default(null);

const finish = (rule, { optional = false }, requiredMessage) =>
  optional
    ? optionalField(rule)
    : rule.required().messages({
        'any.required': requiredMessage,
        'string.empty': requiredMessage,
        'string.base': requiredMessage,
      });

/** A person's name (STU-BR-91): cleaned first, then judged. `messages`: { required, max, invalid }. */
export const personName = (messages, options = {}) =>
  finish(
    Joi.string()
      .trim()
      .custom((value, helpers) => {
        const name = cleanName(value);
        if (name === '') return helpers.error('name.blank');
        if (name.length > LIMITS.auth.fullNameMax) return helpers.error('name.max');
        return isAcceptableName(name) ? name : helpers.error('name.invalid');
      })
      .messages({
        'string.base': messages.invalid,
        'name.blank': messages.required,
        'name.max': messages.max,
        'name.invalid': messages.invalid,
      }),
    options,
    messages.required,
  );

/** Optional free text with a maximum length. */
export const optionalText = (max, message) =>
  optionalField(Joi.string().trim().max(max)).messages({
    'string.base': message,
    'string.max': message,
  });

// "99860 22417", "099860-22417", "91 99860 22417" and "+91 99860 22417" are all +919986022417.
const toMobile = (value, helpers) => {
  const digits = value.replace(/[\s()-]/g, '').replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  if (!/^\d{10}$/.test(digits)) return helpers.error('mobile.invalid');
  return /^[6-9]/.test(digits) ? `+91${digits}` : helpers.error('mobile.start');
};

const emailFormat = Joi.string().email({ tlds: false, allowUnicode: false });

export const parentFields = Object.freeze({
  fullName: (options) => personName(m.fullName, options),
  /** 10 digits, stored as +91 and 10 digits (STU-BR-22). */
  mobile: (options = {}) =>
    finish(
      Joi.string().trim().custom(toMobile).messages({
        'string.base': m.mobile.invalid,
        'mobile.invalid': m.mobile.invalid,
        'mobile.start': m.mobile.start,
      }),
      options,
      m.mobile.required,
    ),
  /** Always optional (V-PAR-03). The format is checked only when the length is fine. */
  email: () =>
    optionalField(
      Joi.string()
        .trim()
        .lowercase()
        .max(LIMITS.auth.emailMax)
        .custom((value, helpers) =>
          value.length > LIMITS.auth.emailMax || !emailFormat.validate(value).error
            ? value
            : helpers.error('string.email'),
        ),
    ).messages({
      'string.base': m.email.invalid,
      'string.max': m.email.max,
      'string.email': m.email.invalid,
    }),
  /** Always optional. */
  occupation: () => optionalText(LIMITS.students.occupationMax, m.occupation.max),
  address: (options = {}) =>
    finish(
      Joi.string()
        .trim()
        .max(LIMITS.students.addressMax)
        .messages({ 'string.base': m.address.max, 'string.max': m.address.max }),
      options,
      m.address.required,
    ),
  /** Belongs to the link between a parent and one student (STU-BR-29). */
  relationship: (options = {}) =>
    finish(
      Joi.string()
        .valid(...RELATIONSHIPS)
        .messages({ 'any.only': m.relationship.required, 'string.base': m.relationship.required }),
      options,
      m.relationship.required,
    ),
});
