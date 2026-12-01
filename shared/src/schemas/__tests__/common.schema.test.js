import { paginationQuerySchema, idParamSchema } from '../common.schema.js';
import { commonMessages as m } from '../../messages/common.messages.js';
import { LIMITS } from '../../limits.js';
import { Joi, VALIDATION_OPTIONS, joiErrorToFields, validateWith } from '../../validation/joi.js';

// The field errors exactly as the API (error.fields) and the form receive them.
const fieldErrors = (schema, input) => {
  const result = validateWith(schema, input);
  expect(result.fields).toBeDefined();
  return result.fields;
};
const valueOf = (schema, input) => {
  const result = validateWith(schema, input);
  expect(result.fields).toBeUndefined();
  return result.value;
};

describe('paginationQuerySchema', () => {
  test('applies defaults when empty', () => {
    expect(valueOf(paginationQuerySchema, {})).toEqual({
      page: LIMITS.pagination.defaultPage,
      pageSize: LIMITS.pagination.defaultPageSize,
    });
  });

  test('coerces query-string numbers and accepts the max page size', () => {
    expect(
      valueOf(paginationQuerySchema, {
        page: '3',
        pageSize: String(LIMITS.pagination.maxPageSize),
      }),
    ).toEqual({
      page: 3,
      pageSize: LIMITS.pagination.maxPageSize,
    });
  });

  test.each([
    ['page', 'abc', m.page.invalid],
    ['page', '1.5', m.page.invalid],
    ['page', '0', m.page.min],
    ['page', '-1', m.page.min],
    ['pageSize', 'abc', m.pageSize.invalid],
    ['pageSize', '2.5', m.pageSize.invalid],
    ['pageSize', '0', m.pageSize.min],
    ['pageSize', String(LIMITS.pagination.maxPageSize + 1), m.pageSize.max],
  ])('rejects %s=%p with "%s"', (field, value, message) => {
    expect(fieldErrors(paginationQuerySchema, { [field]: value })).toEqual({ [field]: [message] });
  });

  test('pageSize max message matches the limit', () => {
    expect(m.pageSize.max).toContain(String(LIMITS.pagination.maxPageSize));
  });

  test('reports every failing field at once (abortEarly: false)', () => {
    expect(fieldErrors(paginationQuerySchema, { page: '0', pageSize: '101' })).toEqual({
      page: [m.page.min],
      pageSize: [m.pageSize.max],
    });
  });

  test('rejects unknown keys with the unknownField message', () => {
    expect(fieldErrors(paginationQuerySchema, { foo: '1', bar: '2' })).toEqual({
      foo: [m.unknownField],
      bar: [m.unknownField],
    });
  });
});

describe('idParamSchema', () => {
  test('coerces a positive integer', () => {
    expect(valueOf(idParamSchema, { id: '42' })).toEqual({ id: 42 });
  });

  test.each([['abc'], ['0'], ['-3'], ['1.5']])('rejects id=%p with the id message', (value) => {
    expect(fieldErrors(idParamSchema, { id: value })).toEqual({ id: [m.id.invalid] });
  });

  test('a missing id gets the id message', () => {
    expect(fieldErrors(idParamSchema, {})).toEqual({ id: [m.id.invalid] });
  });
});

describe('shared Joi helpers', () => {
  test('VALIDATION_OPTIONS report every error and refuse unknown keys', () => {
    expect(VALIDATION_OPTIONS).toMatchObject({
      abortEarly: false,
      convert: true,
      allowUnknown: false,
      stripUnknown: false,
    });
    expect(Object.isFrozen(VALIDATION_OPTIONS)).toBe(true);
  });

  test('joiErrorToFields uses dotted paths for nested fields and lists each message once', () => {
    const schema = Joi.object({
      address: Joi.object({ city: Joi.string().required().messages({ 'any.required': 'City!' }) }),
    });
    const { error } = schema.validate({ address: {}, extra: 1 }, VALIDATION_OPTIONS);
    expect(joiErrorToFields(error)).toEqual({
      'address.city': ['City!'],
      extra: [m.unknownField],
    });
  });

  test('validateWith returns the converted value when valid', () => {
    expect(validateWith(paginationQuerySchema, { page: '2' })).toEqual({
      value: { page: 2, pageSize: LIMITS.pagination.defaultPageSize },
    });
  });
});
