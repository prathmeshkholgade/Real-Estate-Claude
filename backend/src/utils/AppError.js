import { ERROR_CODES } from '@real-estate/shared';

// throw new AppError('NOT_FOUND') or new AppError('CONFLICT', { fields: { email: [message] } }).
// details: safe, non-secret values the client needs (for example { unlockAt } on ACCOUNT_LOCKED).
// The HTTP status and default message come from ERROR_CODES in shared.
export class AppError extends Error {
  constructor(code, { message, fields, details, cause } = {}) {
    const def = typeof code === 'string' ? ERROR_CODES[code] : code;
    if (!def) throw new TypeError(`Unknown error code: ${code}`);
    super(message ?? def.message, { cause });
    this.name = 'AppError';
    this.code = def.code;
    this.status = def.status;
    this.fields = fields;
    this.details = details;
  }
}
