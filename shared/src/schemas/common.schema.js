import { Joi } from '../validation/joi.js';
import { commonMessages as m } from '../messages/common.messages.js';
import { LIMITS } from '../limits.js';

const P = LIMITS.pagination;

// A whole number that may arrive as a string (query string, form input). Every Joi error code the
// rule can produce maps to a shared message, so no Joi default text ever reaches a user.
const wholeNumber = (invalid) =>
  Joi.number().integer().messages({
    'number.base': invalid,
    'number.integer': invalid,
    'number.unsafe': invalid,
    'number.infinity': invalid,
  });

// List query: ?page=&pageSize=. Modules extend it with their filters and sort allow-list
// (paginationQuerySchema.keys({...})). Unknown keys are refused (VALIDATION_OPTIONS).
export const paginationQuerySchema = Joi.object({
  page: wholeNumber(m.page.invalid)
    .min(1)
    .default(P.defaultPage)
    .messages({ 'number.min': m.page.min }),
  pageSize: wholeNumber(m.pageSize.invalid)
    .min(1)
    .max(P.maxPageSize)
    .default(P.defaultPageSize)
    .messages({ 'number.min': m.pageSize.min, 'number.max': m.pageSize.max }),
});

// Route params: /:id
export const idParamSchema = Joi.object({
  id: wholeNumber(m.id.invalid)
    .positive()
    .required()
    .messages({ 'number.positive': m.id.invalid, 'any.required': m.id.invalid }),
});
