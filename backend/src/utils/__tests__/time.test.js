// formatClockTime: the clock time shown to people in a school's time zone (AUTH-BR-10).
// AUTH-TC-157; the UTC fallback is AUTH-TC-177.
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn() };
jest.unstable_mockModule('../logger.js', () => ({ logger }));
const { formatClockTime } = await import('../time.js');

beforeEach(() => logger.warn.mockReset());

describe('formatClockTime (AUTH-TC-157)', () => {
  test.each([
    ['2026-12-01T05:15:00Z', 'Asia/Kolkata', '10:45 AM'],
    ['2026-12-01T03:35:00Z', 'Asia/Kolkata', '9:05 AM'],
    ['2026-12-01T06:30:00Z', 'Asia/Kolkata', '12:00 PM'],
    ['2026-12-01T18:30:00Z', 'Asia/Kolkata', '12:00 AM'],
    ['2026-12-01T05:15:00Z', 'America/New_York', '12:15 AM'],
    ['2026-07-01T05:15:00Z', 'America/New_York', '1:15 AM'], // summer time
  ])('%s in %s -> %s', (iso, zone, expected) => {
    expect(formatClockTime(new Date(iso), zone)).toBe(expected);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test('uses a plain space before AM/PM (no narrow no-break space)', () => {
    // Only printable ASCII: no narrow no-break space (U+202F) or no-break space (U+00A0).
    expect(formatClockTime(new Date('2026-12-01T05:15:00Z'), 'Asia/Kolkata')).toMatch(/^[ -~]+$/);
  });

  test('roundUp shows a time with seconds as the next minute; a whole minute stays', () => {
    expect(formatClockTime('2026-12-01T05:15:01Z', 'Asia/Kolkata', { roundUp: true })).toBe(
      '10:46 AM',
    );
    expect(formatClockTime('2026-12-01T05:15:00Z', 'Asia/Kolkata', { roundUp: true })).toBe(
      '10:45 AM',
    );
    expect(formatClockTime('2026-12-01T05:15:59Z', 'Asia/Kolkata')).toBe('10:45 AM');
  });
});

describe('formatClockTime falls back to UTC (AUTH-TC-177, review fix 2)', () => {
  test('an invalid zone: the time in UTC and one warning naming only the zone', () => {
    expect(formatClockTime('2026-12-01T05:15:00Z', 'Not/AZone')).toBe('5:15 AM');
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [fields, text] = logger.warn.mock.calls[0];
    expect(fields).toEqual({ timeZone: 'Not/AZone' });
    expect(text).toMatch(/UTC/);
  });

  test.each([[undefined], [null], ['']])(
    'no zone (%p): the time in UTC, with a warning',
    (zone) => {
      expect(formatClockTime('2026-12-01T05:15:00Z', zone)).toBe('5:15 AM');
      expect(logger.warn).toHaveBeenCalledTimes(1);
    },
  );
});
