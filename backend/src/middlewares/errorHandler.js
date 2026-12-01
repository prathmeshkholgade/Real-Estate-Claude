import { ERROR_CODES, commonMessages } from '@real-estate/shared';
import { AppError } from '../utils/AppError.js';
import { sendError } from '../utils/response.js';
import { logger } from '../utils/logger.js';

// The single place that formats every error response (see .claude/rules/validation.md).
// Never sends raw error messages or stacks to the client.
export const errorHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    return sendError(res, {
      status: err.status,
      code: err.code,
      message: err.message,
      fields: err.fields,
      details: err.details,
    });
  }
  if (err?.type === 'entity.parse.failed') {
    return sendError(res, { ...ERROR_CODES.VALIDATION_ERROR, message: commonMessages.invalidJson });
  }
  if (err?.type === 'entity.too.large') {
    return sendError(res, ERROR_CODES.PAYLOAD_TOO_LARGE);
  }
  (req.log ?? logger).error({ err }, 'Unhandled error');
  return sendError(res, ERROR_CODES.INTERNAL_ERROR);
};
