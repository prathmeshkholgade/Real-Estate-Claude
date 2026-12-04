// Calendar dates (YYYY-MM-DD) and times as people read them. One place for the API's messages, the
// exported list and the screens. Dates are shown as "14 Mar 2014" (docs/PROJECT.md, "Constraints").

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const partsIn = (instant, timeZone, options) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, ...options })
      .formatToParts(new Date(instant))
      .map(({ type, value }) => [type, value]),
  );

/** The calendar date of an instant in a time zone, as YYYY-MM-DD. "Today" is the school's date. */
export const dateInZone = (instant, timeZone) => {
  const { year, month, day } = partsIn(instant, timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return `${year}-${month}-${day}`;
};

/** Whether the text is YYYY-MM-DD and that day exists (2014-02-30 does not). */
export const isRealDate = (text) => {
  const match = typeof text === 'string' && ISO_DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Years 0 to 99 mean 1900 to 1999 in Date.UTC, so they fail this comparison too.
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

/** '2014-03-14' -> '14 Mar 2014' */
export const formatDate = (isoDate) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};

/** An instant -> '3 Dec 2026 at 2:05 PM' in the time zone */
export const formatDateTime = (instant, timeZone) => {
  const { hour, minute } = partsIn(instant, timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const hours = Number(hour);
  const time = `${hours % 12 || 12}:${minute} ${hours < 12 ? 'AM' : 'PM'}`;
  return `${formatDate(dateInZone(instant, timeZone))} at ${time}`;
};
