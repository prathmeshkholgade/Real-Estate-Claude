import { commonMessages } from '@real-estate/shared';
import { AppError } from '../utils/AppError.js';

// Turns Zod issues into { 'dotted.path': [message] }. Unknown keys get the shared unknownField message.
export const issuesToFields = (issues) => {
  const fields = {};
  const add = (key, message) => {
    fields[key] ??= [];
    if (!fields[key].includes(message)) fields[key].push(message);
  };
  for (const issue of issues) {
    const base = issue.path.join('.');
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) add(base ? `${base}.${key}` : key, commonMessages.unknownField);
    } else {
      add(base, issue.message);
    }
  }
  return fields;
};

// validate({ body, params, query }) with schemas from @real-estate/shared.
// Parsed values go to req.validated.{params,query,body} (Express 5 req.query is read-only).
export const validate =
  (schemas = {}) =>
  (req, _res, next) => {
    const validated = {};
    let fields = {};
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) validated[part] = result.data;
      else fields = { ...fields, ...issuesToFields(result.error.issues) };
    }
    if (Object.keys(fields).length) return next(new AppError('VALIDATION_ERROR', { fields }));
    req.validated = validated;
    return next();
  };
