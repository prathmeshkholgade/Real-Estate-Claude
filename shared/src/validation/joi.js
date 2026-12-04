// The one Joi instance of the project, the options every schema is validated with, and the
// mapping from a Joi error to the API's `fields` shape. Backend and frontend import all three from
// @real-estate/shared, so the API, the form and the screen agree on every rule and message
// (.claude/rules/validation.md). Joi refuses to combine schemas built by two different Joi copies,
// so never import 'joi' directly in backend/ or frontend/.
import Joi from 'joi';
import { commonMessages } from '../messages/common.messages.js';

export { Joi };

// abortEarly: false reports every failing field at once. convert: true turns query-string and form
// values into numbers, booleans, trimmed or lower-cased strings as the schema says. Unknown keys
// are refused (never stripped silently), like a strict object.
export const VALIDATION_OPTIONS = Object.freeze({
  abortEarly: false,
  convert: true,
  allowUnknown: false,
  stripUnknown: false,
  errors: { wrap: { label: false } },
});

// Turns a Joi ValidationError into { 'dotted.path': [message] }, one entry per message. An unknown
// key gets the shared unknownField message.
export const joiErrorToFields = (error) => {
  const fields = {};
  for (const detail of error.details) {
    const key = detail.path.join('.');
    const message = detail.type === 'object.unknown' ? commonMessages.unknownField : detail.message;
    fields[key] ??= [];
    if (!fields[key].includes(message)) fields[key].push(message);
  }
  return fields;
};

// Validates with the shared options: { value } when valid, { fields } when not. `context` holds what a
// rule cannot know by itself: { today: 'YYYY-MM-DD' }, the school's date (forms: useForm({ context })).
export const validateWith = (schema, input, context) => {
  const { value, error } = schema.validate(input, { ...VALIDATION_OPTIONS, context });
  return error ? { fields: joiErrorToFields(error) } : { value };
};
