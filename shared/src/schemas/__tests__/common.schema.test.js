import { z } from 'zod';
import { paginationQuerySchema, idParamSchema } from '../common.schema.js';
import { commonMessages as m } from '../../messages/common.messages.js';
import { LIMITS } from '../../limits.js';

const fieldErrors = (schema, input) => {
  const r = schema.safeParse(input);
  expect(r.success).toBe(false);
  return z.flattenError(r.error).fieldErrors;
};

describe('paginationQuerySchema', () => {
  test('applies defaults when empty', () => {
    expect(paginationQuerySchema.parse({})).toEqual({
      page: LIMITS.pagination.defaultPage,
      pageSize: LIMITS.pagination.defaultPageSize,
    });
  });

  test('coerces query-string numbers and accepts the max page size', () => {
    expect(
      paginationQuerySchema.parse({ page: '3', pageSize: String(LIMITS.pagination.maxPageSize) }),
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
    expect(fieldErrors(paginationQuerySchema, { [field]: value })[field]).toEqual([message]);
  });

  test('pageSize max message matches the limit', () => {
    expect(m.pageSize.max).toContain(String(LIMITS.pagination.maxPageSize));
  });

  test('rejects unknown keys', () => {
    const r = paginationQuerySchema.safeParse({ foo: '1' });
    expect(r.success).toBe(false);
    expect(r.error.issues[0].code).toBe('unrecognized_keys');
  });
});

describe('idParamSchema', () => {
  test('coerces a positive integer', () => {
    expect(idParamSchema.parse({ id: '42' })).toEqual({ id: 42 });
  });

  test.each([['abc'], ['0'], ['-3'], ['1.5']])('rejects id=%p with the id message', (value) => {
    expect(fieldErrors(idParamSchema, { id: value }).id).toEqual([m.id.invalid]);
  });
});
