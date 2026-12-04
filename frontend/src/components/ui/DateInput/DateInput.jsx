import { useId, useRef, useState } from 'react';
import { formatDate, isRealDate } from '@real-estate/shared';
import calendarIcon from '../../../assets/forms/icon-calendar.svg';
import { clampDate, parseDateText } from '../../../lib/dates.js';
import { useMergedRef } from '../../../lib/mergeRefs.js';
import { Calendar } from '../Calendar/Calendar.jsx';
import { FieldShell, describedBy, inputStyles } from '../Input/FieldShell.jsx';
import { Icon } from '../Icon/Icon.jsx';
import { Popover } from '../Popover/Popover.jsx';
import styles from './DateInput.module.css';

// What the field shows for a value: "14 Mar 2014" for a real date, the text itself otherwise.
const shown = (value) => (isRealDate(value) ? formatDate(value) : (value ?? ''));

/**
 * Figma "Input / Date" with "Date picker / Calendar". A person types the date or picks it in the
 * calendar; the form always works with YYYY-MM-DD.
 * - Controlled: `value` and `onChange(value)`. With react-hook-form use Controller and pass
 *   `{...field}`. `ref` is the input, so a failed submit focuses it.
 * - Typing: "14 Mar 2014", "14 March 2014", "14/03/2014", "14-3-2014" and "2014-03-14" (day first)
 *   all give YYYY-MM-DD. Text that is not a real date is passed on unchanged, so the shared schema
 *   judges it and its message is shown; an empty field gives ''. When the field loses the focus a
 *   real date is shown as "14 Mar 2014".
 * - The calendar opens with the button at the end of the field, Alt+Arrow Down or Arrow Down in the
 *   field. Its days outside [min, max] are disabled; typing is not limited by them (the schema
 *   says what is not allowed).
 * - today, min and max are YYYY-MM-DD texts given by the caller (the school's date, never the
 *   browser's clock or time zone). Without a valid value, the calendar opens on `today`.
 * - labels: { calendar, openCalendar, previousMonth, nextMonth, chooseYear, previousYears,
 *   nextYears }: accessible names for the calendar and its buttons. placeholder, helperText and
 *   error are the screen's texts. There is no default wording.
 * - size: 'M' (40 px, the default) or 'L' (48 px).
 */
export function DateInput({
  label,
  id: idProp,
  name,
  value,
  onChange,
  onBlur,
  today,
  min,
  max,
  placeholder,
  helperText,
  error,
  disabled,
  labels = {},
  size = 'M',
  className,
  ref,
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const calendarId = `${id}-calendar`;
  const inputRef = useRef(null);
  const popoverRef = useRef(null);
  const focusInside = useRef(false); // the focus is in the field or in its calendar
  const setInputRef = useMergedRef(inputRef, ref);
  const [fieldEl, setFieldEl] = useState(null);
  const [open, setOpen] = useState(false);
  // A field that becomes disabled while its calendar is open closes it, and does not open it again
  // when it is enabled again (adjusting the state while rendering, not in an effect).
  if (disabled && open) setOpen(false);
  const [text, setText] = useState(() => shown(value));
  // The text follows the value when the form sets it (reset, a draft, the calendar), not when
  // this field has just sent it.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(shown(value));
  }

  const selected = isRealDate(value) ? value : null;
  const startDate = clampDate(selected ?? today ?? max ?? min ?? '', min, max);
  const canOpenCalendar = !disabled && startDate !== '';

  const emit = (next) => {
    setSeen(next);
    onChange?.(next);
  };
  const onInputChange = (event) => {
    const typed = event.target.value;
    setText(typed);
    if (typed.trim() === '') emit('');
    else emit(parseDateText(typed) ?? typed);
  };
  const pick = (isoDate) => {
    if (disabled) return;
    setText(formatDate(isoDate));
    emit(isoDate);
    setOpen(false);
    inputRef.current?.focus();
  };
  const closeCalendar = ({ restoreFocus = false } = {}) => {
    setOpen(false);
    if (restoreFocus) inputRef.current?.focus();
  };
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown' && canOpenCalendar) {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation(); // a dialog around the field stays open
      setOpen(false);
    }
  };
  // The focus moves between the input, the calendar button and the calendar without leaving the
  // field. The calendar closes by Escape, Tab, a press outside or a chosen day, not by a blur: some
  // browsers give a pressed button no focus, so a blur there would close it before the click.
  const focusStays = (next) =>
    Boolean(next) && (fieldEl?.contains(next) || popoverRef.current?.contains(next));
  // The one place where the field is left: the typed date is shown as "14 Mar 2014", then onBlur.
  // It runs once for each time the focus was in the field: a blur, or a press outside while the
  // focus is in the calendar (which is then removed, and a removed element may give no blur).
  const leaveField = (event) => {
    if (!focusInside.current) return;
    focusInside.current = false;
    const typed = parseDateText(text);
    if (typed) setText(formatDate(typed));
    onBlur?.(event);
  };
  const onBlurInside = (event) => {
    if (!focusStays(event.relatedTarget)) leaveField(event);
  };
  const onFocusInside = () => {
    focusInside.current = true;
  };
  const onOutsidePress = (event) => {
    setOpen(false);
    if (popoverRef.current?.contains(document.activeElement)) leaveField(event);
  };

  return (
    <>
      <FieldShell
        id={id}
        label={label}
        helperText={helperText}
        error={error}
        disabled={disabled}
        size={size}
        className={className}
        fieldRef={setFieldEl}
        fieldProps={{ onFocus: onFocusInside, onBlur: onBlurInside }}
      >
        <input
          ref={setInputRef}
          id={id}
          name={name}
          type="text"
          className={inputStyles.input}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          autoComplete="off"
          aria-haspopup="dialog"
          aria-controls={open ? calendarId : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, { error, helperText })}
          onChange={onInputChange}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className={styles.toggle}
          disabled={!canOpenCalendar}
          aria-label={labels.openCalendar}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? calendarId : undefined}
          onClick={() => setOpen(!open)}
        >
          <Icon src={calendarIcon} />
        </button>
      </FieldShell>
      <Popover
        anchor={fieldEl}
        open={open}
        keepFocus={false}
        popoverRef={popoverRef}
        onOutsidePress={onOutsidePress}
        onFocus={onFocusInside}
        onBlur={onBlurInside}
      >
        <Calendar
          id={calendarId}
          initialDate={startDate}
          selected={selected}
          today={today}
          min={min}
          max={max}
          labels={labels}
          onSelect={pick}
          onClose={closeCalendar}
        />
      </Popover>
    </>
  );
}
