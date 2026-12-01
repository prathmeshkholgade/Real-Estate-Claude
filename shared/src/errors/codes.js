import { commonMessages as m } from '../messages/common.messages.js';
import { authMessages } from '../messages/auth.messages.js';

const a = authMessages.errors;

// Every API error code, its HTTP status and default message. A default message never contains a
// {placeholder}; services that know the values send the filled template instead (formatMessage)
// and put the raw values in error.details (docs/modules/auth/README.md, "API contract").
export const ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: { code: 'VALIDATION_ERROR', status: 422, message: m.invalidInput },
  NOT_FOUND: { code: 'NOT_FOUND', status: 404, message: m.notFound },
  CONFLICT: { code: 'CONFLICT', status: 409, message: m.conflict },
  UNAUTHORIZED: { code: 'UNAUTHORIZED', status: 401, message: m.unauthorized },
  FORBIDDEN: { code: 'FORBIDDEN', status: 403, message: m.forbidden },
  TOO_MANY_REQUESTS: { code: 'TOO_MANY_REQUESTS', status: 429, message: m.tooManyRequests },
  PAYLOAD_TOO_LARGE: { code: 'PAYLOAD_TOO_LARGE', status: 413, message: m.payloadTooLarge },
  INTERNAL_ERROR: { code: 'INTERNAL_ERROR', status: 500, message: m.internalError },

  // auth (docs/modules/auth/README.md)
  INVALID_CREDENTIALS: { code: 'INVALID_CREDENTIALS', status: 401, message: a.invalidCredentials },
  ACCOUNT_LOCKED: { code: 'ACCOUNT_LOCKED', status: 423, message: a.accountLocked },
  ACCOUNT_DISABLED: { code: 'ACCOUNT_DISABLED', status: 403, message: a.accountDisabled },
  NOT_STAFF: { code: 'NOT_STAFF', status: 403, message: a.notStaffGeneric },
  NO_MOBILE: { code: 'NO_MOBILE', status: 403, message: a.noMobile },
  TWO_STEP_CODE_WRONG: { code: 'TWO_STEP_CODE_WRONG', status: 401, message: a.codeWrongGeneric },
  TWO_STEP_CODE_EXPIRED: { code: 'TWO_STEP_CODE_EXPIRED', status: 401, message: a.codeExpired },
  TWO_STEP_ATTEMPTS_EXHAUSTED: {
    code: 'TWO_STEP_ATTEMPTS_EXHAUSTED',
    status: 401,
    message: a.attemptsExhausted,
  },
  TWO_STEP_CHALLENGE_ENDED: {
    code: 'TWO_STEP_CHALLENGE_ENDED',
    status: 401,
    message: a.challengeEnded,
  },
  TWO_STEP_RESEND_TOO_EARLY: {
    code: 'TWO_STEP_RESEND_TOO_EARLY',
    status: 429,
    message: a.resendTooEarlyGeneric,
  },
  TWO_STEP_RESEND_LIMIT: { code: 'TWO_STEP_RESEND_LIMIT', status: 429, message: a.resendLimit },
  LINK_INVALID: { code: 'LINK_INVALID', status: 400, message: a.linkInvalid },
  SESSION_EXPIRED: { code: 'SESSION_EXPIRED', status: 401, message: a.sessionExpired },
  SCHOOL_NOT_FOUND: { code: 'SCHOOL_NOT_FOUND', status: 404, message: a.schoolNotFound },
});
