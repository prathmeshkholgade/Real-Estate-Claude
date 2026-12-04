// Calendar arithmetic on YYYY-MM-DD texts. Everything is computed in UTC from the numbers of the
// text, never from the browser's time zone or clock: "today" is always given by the caller.
import { isRealDate } from '@real-estate/shared';

const pad = (number, width = 2) => String(number).padStart(width, '0');

/** [year, month, day] of a YYYY-MM-DD text */
export const partsOf = (isoDate) => isoDate.split('-').map(Number);

export const isoOf = (year, month, day) => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

const fromUtc = (date) => isoOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());

export const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export const addDays = (isoDate, days) => {
  const [year, month, day] = partsOf(isoDate);
  return fromUtc(new Date(Date.UTC(year, month - 1, day + days)));
};

/** Same day number in another month; a day that the month does not have becomes its last day. */
export const addMonths = (isoDate, months) => {
  const [year, month, day] = partsOf(isoDate);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (index % 12) + 1;
  return isoOf(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)));
};

/** 0 for Monday to 6 for Sunday */
export const weekdayOf = (isoDate) => {
  const [year, month, day] = partsOf(isoDate);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
};

export const startOfMonth = (isoDate) => `${isoDate.slice(0, 7)}-01`;
export const endOfMonth = (isoDate) => {
  const [year, month] = partsOf(isoDate);
  return isoOf(year, month, daysInMonth(year, month));
};

/** Keeps a date inside [min, max]; either end may be missing. YYYY-MM-DD texts compare as dates. */
export const clampDate = (isoDate, min, max) => {
  if (min && isoDate < min) return min;
  if (max && isoDate > max) return max;
  return isoDate;
};

/** The six weeks (Monday first) of the month that the date is in: 42 dates. */
export const monthGrid = (isoDate) => {
  const first = startOfMonth(isoDate);
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
};

const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });
const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });

export const MONTH_NAMES = Array.from({ length: 12 }, (_, index) =>
  monthFormat.format(new Date(Date.UTC(2001, index, 1))),
);

/** Monday to Sunday, in full ("Monday"); for the abbreviation of a column header */
export const WEEKDAY_NAMES = Array.from({ length: 7 }, (_, index) =>
  weekdayFormat.format(new Date(Date.UTC(2001, 0, 1 + index))),
);

/** '2014-03-14' -> 'March 2014' */
export const monthTitle = (isoDate) => {
  const [year, month] = partsOf(isoDate);
  return `${MONTH_NAMES[month - 1]} ${year}`;
};

const monthNumber = (name) => {
  const lower = name.toLowerCase();
  if (lower.length < 3) return 0;
  const index = MONTH_NAMES.findIndex((month) => month.toLowerCase().startsWith(lower));
  return index + 1;
};

const toIso = (year, month, day) => {
  const isoDate = isoOf(year, month, day);
  return isRealDate(isoDate) ? isoDate : null;
};

/**
 * What a person types in a date field (day first) as YYYY-MM-DD, or null if it is not a real date:
 * "14 Mar 2014", "14 March 2014", "14/03/2014", "14-3-2014", "2014-03-14".
 */
export const parseDateText = (text) => {
  const value = String(text ?? '').trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (match) return toIso(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (match) return toIso(Number(match[3]), Number(match[2]), Number(match[1]));
  match = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(value);
  if (match) {
    const month = monthNumber(match[2]);
    return month ? toIso(Number(match[3]), month, Number(match[1])) : null;
  }
  return null;
};
