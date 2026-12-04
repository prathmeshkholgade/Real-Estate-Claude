import { useEffect, useId, useMemo, useRef, useState } from 'react';
import checkIcon from '../../../assets/forms/icon-check.svg';
import chevronDownIcon from '../../../assets/forms/icon-chevron-down.svg';
import clearIcon from '../../../assets/forms/icon-x.svg';
import { useMergedRef } from '../../../lib/mergeRefs.js';
import { Icon } from '../Icon/Icon.jsx';
import { FieldShell, describedBy, inputStyles } from '../Input/FieldShell.jsx';
import { Popover } from '../Popover/Popover.jsx';
import styles from './Select.module.css';

// A list with more options than this can be searched by typing. A shorter one is only jumped
// through by typing the first letters.
const SEARCHABLE_FROM = 10;
const PAGE_STEP = 10;
const TYPEAHEAD_RESET_MS = 700;

const sameValue = (a, b) => String(a) === String(b);
const isEmpty = (value) => value === undefined || value === null || value === '';

/**
 * Figma "Input / Select" with "Dropdown menu". An ARIA combobox: the input has the focus all the
 * time and the open list is a listbox that it points to with aria-activedescendant.
 * - Controlled: `value` and `onChange(value)`. With react-hook-form use Controller and pass
 *   `{...field}` (value, onChange, onBlur, ref, name). `ref` is the input, so a failed submit
 *   focuses it. An empty value is '' (or null or undefined).
 * - options: [{ value, label, disabled?, disabledReason? }]. A disabled option cannot be chosen
 *   (Enter, Space, a click, Tab and typing never choose it), but the arrow keys reach it, so a
 *   screen reader says that it is unavailable and why: its `disabledReason` is shown in the
 *   option and is part of the option's name after the label ("Grade 2 No seats left").
 * - Keys: Arrow Up/Down open the list and move, Home/End and Page Up/Down jump, Enter chooses,
 *   Escape closes, Tab closes without choosing. Typing: a list longer than 10 options (or
 *   searchable) filters its options by what is typed; a shorter list jumps to the option that
 *   starts with the typed letters.
 * - clearable (for an optional field): a button inside the field sets the value to ''.
 *   `clearLabel` is its accessible name.
 * - placeholder, noResultsText, clearLabel, helperText and error are the screen's texts: there is
 *   no default wording. The error is shown as given.
 * - size: 'M' (40 px, the default) or 'L' (48 px).
 */
export function Select({
  label,
  id: idProp,
  name,
  value,
  onChange,
  onBlur,
  options,
  placeholder,
  helperText,
  error,
  disabled,
  clearable = false,
  clearLabel,
  searchable,
  noResultsText,
  size = 'M',
  className,
  ref,
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const listId = `${id}-listbox`;
  const isSearchable = searchable ?? options.length > SEARCHABLE_FROM;
  const inputRef = useRef(null);
  const clearRef = useRef(null);
  const popoverRef = useRef(null);
  const typeahead = useRef({ text: '', timer: 0 });
  const setInputRef = useMergedRef(inputRef, ref);
  const [fieldEl, setFieldEl] = useState(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(null); // what is typed to search; null when nothing is
  const [activeValue, setActiveValue] = useState(null);

  // A field that becomes disabled while its list is open closes it, and does not open it again
  // when it is enabled again (adjusting the state while rendering, not in an effect).
  if (disabled && (open || query !== null)) {
    setOpen(false);
    setQuery(null);
  }

  const entries = useMemo(
    () => options.map((option, index) => ({ option, key: `${id}-option-${index}` })),
    [options, id],
  );
  const selected = isEmpty(value)
    ? undefined
    : entries.find((e) => sameValue(e.option.value, value));
  const visible = useMemo(() => {
    const text = (query ?? '').trim().toLowerCase();
    if (!isSearchable || !text) return entries;
    return entries.filter((e) => e.option.label.toLowerCase().includes(text));
  }, [entries, isSearchable, query]);
  const enabled = visible.filter((e) => !e.option.disabled);
  // The arrow keys also reach a disabled option, so its reason is heard; it cannot be chosen.
  const active = visible.find((e) => sameValue(e.option.value, activeValue)) ?? enabled[0];
  const activeKey = open && active ? active.key : undefined;

  // The active option stays in view while the arrow keys move through a long list.
  useEffect(() => {
    if (activeKey) document.getElementById(activeKey)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeKey]);

  // The typed letters and their timer must not outlive the component.
  useEffect(() => {
    const state = typeahead.current;
    return () => window.clearTimeout(state.timer);
  }, []);

  const openList = () => {
    if (disabled) return;
    setOpen(true);
    setActiveValue(selected && !selected.option.disabled ? selected.option.value : null);
    // The text is selected, so what the person types replaces it.
    if (isSearchable) inputRef.current?.select();
  };
  // Letters typed before a choice or a close are not part of the next typing.
  const clearTyped = () => {
    const state = typeahead.current;
    window.clearTimeout(state.timer);
    state.text = '';
  };
  const closeList = () => {
    clearTyped();
    setOpen(false);
    setQuery(null);
  };
  const choose = (entry) => {
    if (disabled || !entry || entry.option.disabled) return;
    onChange?.(entry.option.value);
    closeList();
    inputRef.current?.focus();
  };
  // The clear button is about to leave the page: the focus goes back to the input first.
  const clear = () => {
    if (disabled) return;
    onChange?.('');
    closeList();
    inputRef.current?.focus();
  };
  const moveTo = (entry) => {
    if (entry) setActiveValue(entry.option.value);
  };
  const moveBy = (step) => {
    const at = visible.indexOf(active);
    const next = at < 0 ? (step > 0 ? 0 : visible.length - 1) : at + step;
    moveTo(visible[Math.min(Math.max(next, 0), visible.length - 1)]);
  };

  // Typed letters, kept for 700 ms: "grade 1" jumps to the option that starts with all of it. The
  // same letter again and again (no option starts with "gg") goes on to the next option with it.
  // Disabled options are not jumped to.
  const jumpToTyped = (letter) => {
    const state = typeahead.current;
    window.clearTimeout(state.timer);
    state.text += letter.toLowerCase();
    state.timer = window.setTimeout(() => {
      state.text = '';
    }, TYPEAHEAD_RESET_MS);
    const startsWith = (text) =>
      enabled.filter((e) => e.option.label.toLowerCase().startsWith(text));
    let match = startsWith(state.text)[0];
    if (!match && [...state.text].every((char) => char === state.text[0])) {
      const same = startsWith(state.text[0]);
      match = same[(same.indexOf(active) + 1) % same.length];
    }
    if (!match) return;
    if (!open) openList();
    moveTo(match);
  };

  const onKeyDown = (event) => {
    if (disabled || event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (open) moveBy(key === 'ArrowDown' ? 1 : -1);
      else openList();
    } else if (key === 'PageDown' || key === 'PageUp') {
      event.preventDefault();
      if (open) moveBy(key === 'PageDown' ? PAGE_STEP : -PAGE_STEP);
      else openList();
    } else if ((key === 'Home' || key === 'End') && !isSearchable) {
      event.preventDefault();
      if (!open) openList();
      moveTo(key === 'Home' ? visible[0] : visible[visible.length - 1]);
    } else if (key === 'Enter') {
      // Never submits the form: it opens the list, or chooses the active option.
      event.preventDefault();
      if (open) choose(active);
      else openList();
    } else if (key === ' ' && !isSearchable) {
      event.preventDefault();
      // While letters are being typed, the space is one of them ("grade 1").
      if (typeahead.current.text) jumpToTyped(key);
      else if (open) choose(active);
      else openList();
    } else if (key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation(); // a dialog around the field stays open
        closeList();
      }
    } else if (key === 'Tab') {
      if (open) closeList();
    } else if (
      !isSearchable &&
      key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      jumpToTyped(key);
    }
  };

  const onInputChange = (event) => {
    setQuery(event.target.value);
    setOpen(true);
    setActiveValue(null);
  };
  const onInputClick = () => {
    if (!open) openList();
    else if (!isSearchable) closeList();
  };
  // A press anywhere in the box (the arrow, the padding) acts like a press on the input.
  const onFieldMouseDown = (event) => {
    if (disabled) return;
    if (event.target === inputRef.current || clearRef.current?.contains(event.target)) return;
    event.preventDefault();
    inputRef.current?.focus();
    if (open) closeList();
    else openList();
  };
  // The focus moves between the input and the clear button without leaving the field.
  const onFieldBlur = (event) => {
    const next = event.relatedTarget;
    if (next && (fieldEl?.contains(next) || popoverRef.current?.contains(next))) return;
    closeList();
    onBlur?.(event);
  };

  const inputValue = query ?? selected?.option.label ?? '';
  const showClear = clearable && Boolean(selected) && !disabled;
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
        fieldProps={{ onMouseDown: onFieldMouseDown, onBlur: onFieldBlur }}
      >
        <input
          ref={setInputRef}
          id={id}
          name={name}
          role="combobox"
          className={`${inputStyles.input} ${styles.input}`}
          value={inputValue}
          readOnly={!isSearchable}
          disabled={disabled}
          placeholder={placeholder}
          autoComplete="off"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open && visible.length > 0 ? listId : undefined}
          aria-activedescendant={activeKey}
          aria-autocomplete={isSearchable ? 'list' : 'none'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, { error, helperText })}
          onChange={onInputChange}
          onKeyDown={onKeyDown}
          onClick={onInputClick}
        />
        {showClear && (
          <button
            ref={clearRef}
            type="button"
            className={styles.clear}
            aria-label={clearLabel}
            onClick={clear}
          >
            <Icon src={clearIcon} />
          </button>
        )}
        <Icon src={chevronDownIcon} className={styles.chevron} />
      </FieldShell>
      <Popover anchor={fieldEl} open={open} matchWidth popoverRef={popoverRef}>
        {visible.length > 0 ? (
          <ul id={listId} role="listbox" aria-labelledby={`${id}-label`} className={styles.list}>
            {visible.map((entry) => {
              const { option, key } = entry;
              const hasReason = Boolean(option.disabled && option.disabledReason);
              const classes = [
                styles.option,
                entry === active && styles.optionActive,
                entry === selected && styles.optionSelected,
                option.disabled && styles.optionDisabled,
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <li
                  key={key}
                  id={key}
                  role="option"
                  className={classes}
                  aria-selected={entry === selected}
                  aria-disabled={option.disabled || undefined}
                  aria-labelledby={hasReason ? `${key}-label ${key}-reason` : undefined}
                  onClick={() => choose(entry)}
                  onMouseMove={() => {
                    if (!option.disabled && entry !== active) moveTo(entry);
                  }}
                >
                  <span className={styles.optionText}>
                    <span id={`${key}-label`}>{option.label}</span>
                    {hasReason && (
                      <span id={`${key}-reason`} className={styles.reason}>
                        {option.disabledReason}
                      </span>
                    )}
                  </span>
                  {entry === selected && <Icon src={checkIcon} className={styles.check} />}
                </li>
              );
            })}
          </ul>
        ) : (
          <div role="status" className={styles.empty}>
            {noResultsText}
          </div>
        )}
      </Popover>
    </>
  );
}
