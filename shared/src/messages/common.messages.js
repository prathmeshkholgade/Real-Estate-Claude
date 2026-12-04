// Generic user-facing messages. Module messages live in <module>.messages.js.
export const commonMessages = {
  invalidInput: 'Please check the highlighted fields',
  invalidJson: 'The request body is not valid JSON',
  unknownField: 'This field is not allowed',
  invalidValue: 'This value is not allowed',
  routeNotFound: 'The requested resource was not found',
  notFound: 'The requested item was not found',
  conflict: 'This item already exists',
  unauthorized: 'Please log in to continue',
  forbidden: 'You do not have permission to do this',
  tooManyRequests: 'Too many requests, please try again later',
  payloadTooLarge: 'The request is too large',
  internalError: 'Something went wrong, please try again',
  networkError: 'Cannot reach the server, please check your connection',
  page: {
    invalid: 'Page must be a whole number',
    min: 'Page must be 1 or more',
  },
  pageSize: {
    invalid: 'Page size must be a whole number',
    min: 'Page size must be 1 or more',
    max: 'Page size must be at most 100',
  },
  id: {
    invalid: 'ID must be a positive whole number',
  },
  file: {
    required: 'Please choose a file',
    tooLarge: 'The file is too large',
    invalidType: 'This file type is not allowed',
    tooMany: 'Too many files',
  },
};
