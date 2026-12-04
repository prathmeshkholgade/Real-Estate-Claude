import { useEffect, useRef, useState } from 'react';
import { formatDate } from '@real-estate/shared';
import chevronLeftIcon from '../../../assets/forms/icon-chevron-left.svg';
import chevronRightIcon from '../../../assets/forms/icon-chevron-right.svg';
import {
  WEEKDAY_NAMES,
  addDays,
  addMonths,
  clampDate,
  endOfMonth,
  monthGrid,
  monthTitle,
  partsOf,
  startOfMonth,
  weekdayOf,
} from '../../../lib/dates.js';
import { GhostIconButton } from '../Button/Button.jsx';
import styles from './Calendar.module.css';

// The weekday headings of Figma "Date picker / Calendar" (Monday first).
const WEEKDAY_HEADINGS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const YEARS_PER_PAGE = 12;

const yearsTitle = (isoDate) => {
  const [year] = partsOf(isoDate);
  const start = year - (year % YEARS_PER_PAGE);
  return `${start}–${start + YEARS_PER_PAGE - 1}`;
};
const inRange = (isoDate, min, max) => !(min && isoDate < min) && !(max && isoDate > max);
const chunk = (items, size) =>
  Array.from({ length: items.length / size }, (_, i) => items.slice(i * size, (i + 1) * size));

/**
 * Figma "Date picker / Calendar" (213:135): a month of days with the previous and next month
 * buttons. It is a dialog with an ARIA grid; the focus moves with the arrow keys over a single tab
 * stop (the day that has the focus).
 * - Keys in the grid: Arrow keys move by a day or a week, Home and End go to Monday and Sunday,
 *   Page Up and Page Down change the month, Shift with them the year, Enter or Space chooses the
 *   day, Escape closes. Focus never moves to a day outside [min, max]; such days are disabled.
 * - The month title opens a page of 12 years (Figma does not draw this), so a year of birth is
 *   reached in a few presses: arrow keys move by a year or a row, Page Up and Down by 12 years.
 * - initialDate: the day that has the focus first (the caller keeps it inside [min, max]).
 *   selected: the chosen day, or null. today: its outline. All are YYYY-MM-DD texts; the component
 *   never reads the clock.
 * - labels: { calendar, previousMonth, nextMonth, chooseYear, previousYears, nextYears } are the
 *   accessible names (there is no default wording).
 * - onSelect(isoDate); onClose({ restoreFocus }): Escape, or Tab leaving the calendar.
 */
export function Calendar({
  id,
  initialDate,
  selected,
  today,
  min,
  max,
  labels = {},
  onSelect,
  onClose,
  className,
}) {
  const rootRef = useRef(null);
  const moveFocus = useRef(true); // true on opening: the focus goes to the day
  const [focusDate, setFocusDate] = useState(initialDate);
  const [mode, setMode] = useState('days'); // 'days' | 'years'
  // What the status region says after a month or years button: the new title. The keyboard moves
  // the focus, and the focused day is read, so it must not be said twice.
  const [announcement, setAnnouncement] = useState('');
  const [focusYear] = partsOf(focusDate);
  const yearStart = focusYear - (focusYear % YEARS_PER_PAGE);
  const minYear = min ? partsOf(min)[0] : undefined;
  const maxYear = max ? partsOf(max)[0] : undefined;
  const todayYear = today ? partsOf(today)[0] : undefined;

  // The focus follows the roving day (or year) after the keyboard moved it. A press on a button
  // does not move it, so the focus stays on that button.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const target = mode === 'days' ? `[data-date="${focusDate}"]` : `[data-year="${focusYear}"]`;
    rootRef.current?.querySelector(target)?.focus();
  });

  const goTo = (next) => {
    moveFocus.current = true;
    setAnnouncement('');
    setFocusDate(clampDate(next, min, max));
  };
  // A month or years button: the focus stays on the button and the new title is announced.
  const shiftBy = (months) => {
    // An arrow key that changed nothing (at min or max) left this set: the button keeps the focus.
    moveFocus.current = false;
    const next = clampDate(addMonths(focusDate, months), min, max);
    setFocusDate(next);
    setAnnouncement(mode === 'days' ? monthTitle(next) : yearsTitle(next));
  };
  const toggleYears = () => {
    moveFocus.current = true;
    setAnnouncement('');
    setMode(mode === 'days' ? 'years' : 'days');
  };

  const onDayKeyDown = (event) => {
    const moves = {
      ArrowLeft: addDays(focusDate, -1),
      ArrowRight: addDays(focusDate, 1),
      ArrowUp: addDays(focusDate, -7),
      ArrowDown: addDays(focusDate, 7),
      Home: addDays(focusDate, -weekdayOf(focusDate)),
      End: addDays(focusDate, 6 - weekdayOf(focusDate)),
      PageUp: addMonths(focusDate, event.shiftKey ? -12 : -1),
      PageDown: addMonths(focusDate, event.shiftKey ? 12 : 1),
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    goTo(moves[event.key]);
  };

  const onYearKeyDown = (event) => {
    const step = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -4,
      ArrowDown: 4,
      PageUp: -YEARS_PER_PAGE,
      PageDown: YEARS_PER_PAGE,
    }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      goTo(addMonths(focusDate, step * 12));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const year = event.key === 'Home' ? yearStart : yearStart + YEARS_PER_PAGE - 1;
      goTo(addMonths(focusDate, (year - focusYear) * 12));
    }
  };

  const onRootKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation(); // a dialog around the field stays open
      if (mode === 'years') toggleYears();
      else onClose?.({ restoreFocus: true });
    } else if (event.key === 'Tab') {
      // Tab past the days (any day, also a disabled one that a click focused, is the last stop)
      // or Shift+Tab before the first button (or from the calendar's own box) leaves the calendar.
      const buttons = [...rootRef.current.querySelectorAll('button:not([tabindex="-1"])')];
      const leaves = event.shiftKey
        ? event.target === buttons[0] || event.target === rootRef.current
        : event.target.matches('[data-date], [data-year]');
      if (leaves) onClose?.({ restoreFocus: true });
    }
  };

  const chooseYear = (year) => {
    moveFocus.current = true;
    setAnnouncement('');
    setFocusDate(clampDate(addMonths(focusDate, (year - focusYear) * 12), min, max));
    setMode('days');
  };

  const canGoBack =
    mode === 'days'
      ? !min || min < startOfMonth(focusDate)
      : minYear === undefined || minYear < yearStart;
  const canGoForward =
    mode === 'days'
      ? !max || max > endOfMonth(focusDate)
      : maxYear === undefined || maxYear >= yearStart + YEARS_PER_PAGE;
  const pageBack = () => shiftBy(mode === 'days' ? -1 : -YEARS_PER_PAGE * 12);
  const pageForward = () => shiftBy(mode === 'days' ? 1 : YEARS_PER_PAGE * 12);

  const title = mode === 'days' ? monthTitle(focusDate) : yearsTitle(focusDate);
  return (
    <div
      ref={rootRef}
      id={id}
      role="dialog"
      tabIndex={-1}
      aria-label={labels.calendar}
      className={[styles.calendar, className].filter(Boolean).join(' ')}
      onKeyDown={onRootKeyDown}
    >
      <span role="status" className="visually-hidden">
        {announcement}
      </span>
      <div className={styles.header}>
        <GhostIconButton
          size="M"
          icon={chevronLeftIcon}
          label={mode === 'days' ? labels.previousMonth : labels.previousYears}
          ariaDisabled={!canGoBack}
          onClick={pageBack}
        />
        <button
          type="button"
          className={styles.title}
          title={labels.chooseYear}
          aria-expanded={mode === 'years'}
          onClick={toggleYears}
        >
          {title}
        </button>
        <GhostIconButton
          size="M"
          icon={chevronRightIcon}
          label={mode === 'days' ? labels.nextMonth : labels.nextYears}
          ariaDisabled={!canGoForward}
          onClick={pageForward}
        />
      </div>
      {mode === 'days' ? (
        <div role="grid" aria-label={monthTitle(focusDate)} className={styles.grid}>
          <div role="row" className={styles.row}>
            {WEEKDAY_HEADINGS.map((heading, index) => (
              <span
                key={heading}
                role="columnheader"
                aria-label={WEEKDAY_NAMES[index]}
                className={styles.weekday}
              >
                {heading}
              </span>
            ))}
          </div>
          {chunk(monthGrid(focusDate), 7).map((week) => (
            <div key={week[0]} role="row" className={styles.row}>
              {week.map((date) => {
                const isSelected = date === selected;
                const outOfRange = !inRange(date, min, max);
                const classes = [
                  styles.day,
                  date.slice(0, 7) !== focusDate.slice(0, 7) && styles.dayOutside,
                  date === today && styles.dayToday,
                  isSelected && styles.daySelected,
                  outOfRange && styles.dayDisabled,
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <div key={date} role="gridcell" aria-selected={isSelected}>
                    <button
                      type="button"
                      data-date={date}
                      className={classes}
                      tabIndex={date === focusDate ? 0 : -1}
                      aria-label={formatDate(date)}
                      aria-current={date === today ? 'date' : undefined}
                      aria-disabled={outOfRange || undefined}
                      onKeyDown={onDayKeyDown}
                      onClick={() => {
                        if (!outOfRange) onSelect?.(date);
                      }}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div role="group" aria-label={labels.chooseYear} className={styles.years}>
          {Array.from({ length: YEARS_PER_PAGE }, (_, index) => {
            const year = yearStart + index;
            const outOfRange =
              (minYear !== undefined && year < minYear) ||
              (maxYear !== undefined && year > maxYear);
            const classes = [
              styles.year,
              year === todayYear && styles.dayToday,
              year === focusYear && styles.daySelected,
              outOfRange && styles.dayDisabled,
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={year}
                type="button"
                data-year={year}
                className={classes}
                tabIndex={year === focusYear ? 0 : -1}
                aria-pressed={year === focusYear}
                aria-disabled={outOfRange || undefined}
                onKeyDown={onYearKeyDown}
                onClick={() => {
                  if (!outOfRange) chooseYear(year);
                }}
              >
                {year}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
