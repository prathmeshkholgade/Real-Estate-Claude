// STU-BR-91, STU-BR-05. Test cases: docs/execution/students/TEST-CASES.md (STU-TC-095).
import { cleanName, isAcceptableName } from '../../../index.js';

const char = (code) => String.fromCodePoint(code);
const hex = (code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

const SPACES = [
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004,
  0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x200b, 0x2028, 0x2029, 0x202f, 0x205f, 0x2060,
  0x3000, 0xfeff,
];
const REFUSED = [
  0x00, 0x01, 0x08, 0x0e, 0x1b, 0x1f, 0x7f, 0x80, 0x9f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e,
  0x2066, 0x2067, 0x2068, 0x2069,
];

describe('names of people (STU-TC-095)', () => {
  it.each(SPACES.map((code) => [hex(code), code]))(
    '%s becomes one normal space, and goes at the ends',
    (title, code) => {
      const space = char(code);
      expect(cleanName(`Asha${space}Rao`)).toBe('Asha Rao');
      expect(cleanName(`${space}Asha${space} ${space}Rao${space}${space}`)).toBe('Asha Rao');
      expect(cleanName(space)).toBe('');
    },
  );

  it.each(REFUSED.map((code) => [hex(code), code]))(
    '%s is not a space and is refused',
    (title, code) => {
      const name = cleanName(`Asha${char(code)}Rao`);
      expect(name).toBe(`Asha${char(code)}Rao`);
      expect(isAcceptableName(name)).toBe(false);
    },
  );

  it.each([
    ['Hindi, ZWJ', 'क्\u200Dषमा शर्मा'],
    ['Hindi, ZWNJ', 'क्\u200Cषमा शर्मा'],
    ['Marathi, ZWJ', 'दर्\u200Dया पाटील'],
    ['Malayalam, ZWJ', 'രാജന്\u200D മേനോന്\u200D'],
    ['Urdu, ZWNJ', 'خان\u200Cزادہ'],
    ['Bengali, ZWJ', 'র\u200D্যাচেল বসু'],
    ['Latin', "Zoë D’Souza-O'Brien Jr."],
  ])('%s: a real name is kept as it is', (title, name) => {
    expect(cleanName(name)).toBe(name);
    expect(isAcceptableName(name)).toBe(true);
  });

  it.each([
    ['nothing', ''],
    ['only joiners', '\u200D\u200C'],
    ['joiners around a space', '\u200D \u200C'],
    ['a soft hyphen', '\u00AD'],
    ['a Hangul filler', '\u3164'],
    ['a variation selector', '\uFE0F'],
  ])('%s: a name without a visible character is empty', (title, name) => {
    expect(isAcceptableName(cleanName(name))).toBe(false);
  });

  it('cleaning a clean name changes nothing', () => {
    for (const name of ['\tAsha\u00A0\nRao ', ' क्\u200Dषमा\u3000शर्मा\uFEFF']) {
      expect(cleanName(cleanName(name))).toBe(cleanName(name));
      expect(isAcceptableName(cleanName(name))).toBe(true);
    }
  });
});
