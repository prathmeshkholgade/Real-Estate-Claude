import { validateWith } from '@real-estate/shared';
import { AppError } from '../utils/AppError.js';

// validate({ body, params, query }) with Joi schemas from @real-estate/shared, validated with the
// shared VALIDATION_OPTIONS (every error at once, unknown keys refused) and mapped to
// { 'dotted.path': [message] } by the shared joiErrorToFields, so the API reports exactly what the
// form shows. Converted values go to req.validated.{params,query,body} (Express 5 req.query is
// read-only). Any failure becomes one 422 VALIDATION_ERROR with every field of every part.
export const validate =
  (schemas = {}) =>
  (req, _res, next) => {
    const validated = {};
    let fields = {};
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = validateWith(schema, req[part] ?? {});
      if (result.fields) fields = { ...fields, ...result.fields };
      else validated[part] = result.value;
    }
    if (Object.keys(fields).length) return next(new AppError('VALIDATION_ERROR', { fields }));
    req.validated = validated;
    return next();
  };
