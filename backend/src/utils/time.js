import { logger } from './logger.js';

// Clock times shown to people, in a school's time zone (AUTH-BR-10: "Try again at 10:45 AM").

const MINUTE_MS = 60_000;
const FALLBACK_ZONE = 'UTC';
// Every Unicode space separator; ICU puts a narrow no-break space before AM/PM.
const SPACE_SEPARATOR = /\p{Zs}/gu;

const formatterFor = (timeZone) =>
  new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone });

// The formatter of `timeZone`, or of UTC when the zone is missing or not a valid IANA name, so a
// bad school row never turns an answer (for example a 423 after the lock is committed) into a 500.
// The warning names only the zone, never the account or the school's people.
const safeFormatter = (timeZone) => {
  if (timeZone) {
    try {
      return formatterFor(timeZone);
    } catch {
      // RangeError: invalid time zone; fall through to UTC.
    }
  }
  logger.warn({ timeZone: timeZone ?? null }, `Unknown time zone, clock time shown in UTC`);
  return formatterFor(FALLBACK_ZONE);
};

// "10:45 AM" (12-hour, no leading zero, plain space before AM/PM) for `date` in the IANA zone
// `timeZone` (UTC when it is missing or invalid). Every space separator becomes a normal space, so
// the text equals the README examples and the frontend can show it unchanged.
// roundUp: a time with seconds is shown as the next whole minute, so that trying again at the
// shown time works (used for unlock times).
export const formatClockTime = (date, timeZone, { roundUp = false } = {}) => {
  const ms = new Date(date).getTime();
  const shown = roundUp ? Math.ceil(ms / MINUTE_MS) * MINUTE_MS : ms;
  return safeFormatter(timeZone).format(new Date(shown)).replace(SPACE_SEPARATOR, ' ');
};
