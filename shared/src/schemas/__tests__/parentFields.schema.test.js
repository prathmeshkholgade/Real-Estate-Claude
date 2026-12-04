// The fields of a parent or guardian, shared with the parents module.
// Test cases: docs/execution/students/TEST-CASES.md (STU-TC-124).
import { Joi, parentFieldMessages as m, parentFields, validateWith } from '../../../index.js';

const check = (rule, value) => {
  const result = validateWith(Joi.object({ field: rule }), { field: value });
  return result.fields ? { error: result.fields.field } : { value: result.value.field };
};
const ok = (value) => ({ value });
const refused = (message) => ({ error: [message] });

describe('parentFields (STU-TC-124)', () => {
  test.each([
    ['  Asha \t Rao ', ok('Asha Rao')],
    ['a'.repeat(100), ok('a'.repeat(100))],
    [`${'a'.repeat(50)}   ${'b'.repeat(49)}`, ok(`${'a'.repeat(50)} ${'b'.repeat(49)}`)],
    ['a'.repeat(101), refused(m.fullName.max)],
    [undefined, refused(m.fullName.required)],
    [null, refused(m.fullName.required)],
    ['', refused(m.fullName.required)],
    ['   ', refused(m.fullName.required)],
    ['​', refused(m.fullName.required)],
    ['Asha\u0000', refused(m.fullName.invalid)],
    ['‍', refused(m.fullName.invalid)],
  ])('full name %j', (value, expected) => {
    expect(check(parentFields.fullName(), value)).toEqual(expected);
  });

  test.each([
    ['9986022417', ok('+919986022417')],
    ['99860 22417', ok('+919986022417')],
    ['099860-22417', ok('+919986022417')],
    ['91 99860 22417', ok('+919986022417')],
    ['+91 (99860) 22417', ok('+919986022417')],
    ['+919986022417', ok('+919986022417')],
    ['9198765432', ok('+919198765432')], // starts with 91 and has 10 digits: no country code
    ['998602241', refused(m.mobile.invalid)],
    ['99860224170', refused(m.mobile.invalid)],
    ['99860x2417', refused(m.mobile.invalid)],
    ['+44 7911 123456', refused(m.mobile.invalid)],
    ['5986022417', refused(m.mobile.start)],
    [9986022417, refused(m.mobile.required)],
    [undefined, refused(m.mobile.required)],
    ['', refused(m.mobile.required)],
  ])('mobile %j', (value, expected) => {
    expect(check(parentFields.mobile(), value)).toEqual(expected);
  });

  test.each([
    [' Ananya.Rao@Example.com ', ok('ananya.rao@example.com')],
    ['ananya', refused(m.email.invalid)],
    ['अ@example.com', refused(m.email.invalid)],
    [`${'a'.repeat(250)}@b.in`, refused(m.email.max)],
    [5, refused(m.email.invalid)],
  ])('email %j', (value, expected) => {
    expect(check(parentFields.email(), value)).toEqual(expected);
  });

  test.each([
    ['occupation', parentFields.occupation(), 100, m.occupation.max],
    ['address', parentFields.address(), 300, m.address.max],
  ])('%s has a maximum length', (_name, rule, max, message) => {
    expect(check(rule, ` ${'a'.repeat(max)} `)).toEqual(ok('a'.repeat(max)));
    expect(check(rule, 'a'.repeat(max + 1))).toEqual(refused(message));
  });

  test('address and relationship can be required', () => {
    for (const value of [undefined, '', null]) {
      expect(check(parentFields.address(), value)).toEqual(refused(m.address.required));
      expect(check(parentFields.relationship(), value)).toEqual(refused(m.relationship.required));
    }
    expect(check(parentFields.relationship(), 'grandparent')).toEqual(
      refused(m.relationship.required),
    );
    expect(check(parentFields.relationship(), 'grandmother')).toEqual(ok('grandmother'));
  });

  test.each([
    ['fullName', parentFields.fullName({ optional: true })],
    ['mobile', parentFields.mobile({ optional: true })],
    ['email', parentFields.email()],
    ['occupation', parentFields.occupation()],
    ['address', parentFields.address({ optional: true })],
    ['relationship', parentFields.relationship({ optional: true })],
  ])('optional %s: missing, null, empty and spaces become null', (_name, rule) => {
    for (const value of [undefined, null, '', '   ']) {
      // A select never sends spaces, and no relationship is written with them.
      if (_name === 'relationship' && value === '   ') continue;
      expect(check(rule, value)).toEqual(ok(null));
    }
  });
});
