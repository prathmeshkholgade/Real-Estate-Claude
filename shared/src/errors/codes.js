import { commonMessages as m } from '../messages/common.messages.js';

// Every API error code, its HTTP status and default message.
export const ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: { code: 'VALIDATION_ERROR', status: 422, message: m.invalidInput },
  NOT_FOUND: { code: 'NOT_FOUND', status: 404, message: m.notFound },
  CONFLICT: { code: 'CONFLICT', status: 409, message: m.conflict },
  UNAUTHORIZED: { code: 'UNAUTHORIZED', status: 401, message: m.unauthorized },
  FORBIDDEN: { code: 'FORBIDDEN', status: 403, message: m.forbidden },
  TOO_MANY_REQUESTS: { code: 'TOO_MANY_REQUESTS', status: 429, message: m.tooManyRequests },
  PAYLOAD_TOO_LARGE: { code: 'PAYLOAD_TOO_LARGE', status: 413, message: m.payloadTooLarge },
  INTERNAL_ERROR: { code: 'INTERNAL_ERROR', status: 500, message: m.internalError },
});
