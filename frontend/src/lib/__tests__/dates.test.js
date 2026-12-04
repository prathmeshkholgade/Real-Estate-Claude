// Calendar arithmetic and the reading of typed dates (STU-002). Pure functions, no clock.
import {
  addDays,
  addMonths,
  clampDate,
  endOfMonth,
  monthGrid,
  monthTitle,
  parseDateText,
  startOfMonth,
  weekdayOf,
} from '../dates.js';

describe('parseDateText', () => {
  test.each([
    ['14 Mar 2014', '2014-03-14'],
    ['14 March 2014', '2014-03-14'],
    ['14 mar 2014', '2014-03-14'],
    ['  1 Sept 2014 ', '2014-09-01'],
    ['14/03/2014', '2014-03-14'],
    ['14-3-2014', '2014-03-14'],
    ['5/6/2014', '2014-06-05'], // day first: 5 June, not 6 May
    ['2014-03-14', '2014-03-14'],
    ['29/02/2016', '2016-02-29'],
  ])('%s is %s', (text, expected) => {
    expect(parseDateText(text)).toBe(expected);
  });

  test.each([
    '',
    '   ',
    'not a date',
    '31/02/2014',
    '2014-02-30',
    '29/02/2015',
    '03/14/2014', // month 14: month first is not read
    '14/03/14', // a two digit year is not guessed
    '14 Foo 2014',
    '14 Ma 2014', // too short to be a month
    '14 March',
  ])('"%s" is not a date', (text) => {
    expect(parseDateText(text)).toBeNull();
  });
});

describe('date arithmetic', () => {
  test('addDays crosses month and year ends', () => {
    expect(addDays('2014-02-28', 1)).toBe('2014-03-01');
    expect(addDays('2014-01-01', -1)).toBe('2013-12-31');
    expect(addDays('2016-02-28', 1)).toBe('2016-02-29');
  });

  test('addMonths keeps the day, or the last day of a shorter month', () => {
    expect(addMonths('2014-03-14', -3)).toBe('2013-12-14');
    expect(addMonths('2014-03-14', 12)).toBe('2015-03-14');
    expect(addMonths('2014-01-31', 1)).toBe('2014-02-28');
    expect(addMonths('2016-01-31', 1)).toBe('2016-02-29');
  });

  test('weekdayOf counts Monday as 0', () => {
    expect(weekdayOf('2014-03-14')).toBe(4); // a Friday
    expect(weekdayOf('2014-03-17')).toBe(0);
    expect(weekdayOf('2014-03-16')).toBe(6);
  });

  test('start and end of a month', () => {
    expect(startOfMonth('2016-02-10')).toBe('2016-02-01');
    expect(endOfMonth('2016-02-10')).toBe('2016-02-29');
    expect(endOfMonth('2014-12-01')).toBe('2014-12-31');
  });

  test('clampDate keeps a date inside the range, open ends allowed', () => {
    expect(clampDate('2014-03-14', '2014-03-20', '2014-03-30')).toBe('2014-03-20');
    expect(clampDate('2014-04-14', '2014-03-20', '2014-03-30')).toBe('2014-03-30');
    expect(clampDate('2014-03-25', '2014-03-20', '2014-03-30')).toBe('2014-03-25');
    expect(clampDate('1900-01-01', undefined, '2014-03-30')).toBe('1900-01-01');
    expect(clampDate('2999-01-01', '2014-03-20', undefined)).toBe('2999-01-01');
  });
});

describe('monthGrid', () => {
  test('March 2014 is six weeks, Monday first, as drawn in Figma', () => {
    const grid = monthGrid('2014-03-14');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2014-02-24');
    expect(grid[5]).toBe('2014-03-01');
    expect(grid[41]).toBe('2014-04-06');
  });

  test('a month that starts on Monday has no days of the month before', () => {
    expect(monthGrid('2014-09-20')[0]).toBe('2014-09-01');
  });

  test('monthTitle names the month in full', () => {
    expect(monthTitle('2014-03-14')).toBe('March 2014');
  });
});
