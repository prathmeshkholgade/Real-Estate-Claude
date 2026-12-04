import { useId, useRef } from 'react';
import clearIcon from '../../../assets/forms/icon-x.svg';
import searchIcon from '../../../assets/forms/icon-search.svg';
import { useMergedRef } from '../../../lib/mergeRefs.js';
import { Icon } from '../Icon/Icon.jsx';
import { FieldShell, describedBy, inputStyles } from '../Input/FieldShell.jsx';
import styles from './SearchInput.module.css';

/**
 * Figma "Input / Search": a search icon, the text and, once there is text, a clear button.
 * - Controlled: `value` and `onChange(text)` on every keystroke. The component does not debounce:
 *   the page waits before it searches.
 * - Clear: the button at the end, or Escape in the field, sets the value to '' and keeps the focus
 *   in the field. Escape in an empty field is left to the page (a dialog around it can close).
 * - `ref` is the input. `clearLabel` is the accessible name of the clear button; placeholder,
 *   helperText and error are the screen's texts (there is no default wording).
 * - size: 'M' (40 px, the default) or 'L' (48 px).
 */
export function SearchInput({
  label,
  id: idProp,
  name,
  value = '',
  onChange,
  onBlur,
  placeholder,
  helperText,
  error,
  disabled,
  clearLabel,
  size = 'M',
  className,
  ref,
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const inputRef = useRef(null);
  const setInputRef = useMergedRef(inputRef, ref);
  const clear = () => {
    onChange?.('');
    // The clear button is about to leave the page: the focus goes back to the input first.
    inputRef.current?.focus();
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && value !== '') {
      event.preventDefault();
      event.stopPropagation();
      clear();
    }
  };
  return (
    <FieldShell
      id={id}
      label={label}
      helperText={helperText}
      error={error}
      disabled={disabled}
      size={size}
      className={className}
    >
      <Icon
        src={searchIcon}
        className={[styles.leading, disabled && styles.leadingDisabled].filter(Boolean).join(' ')}
      />
      <input
        ref={setInputRef}
        id={id}
        name={name}
        type="search"
        className={`${inputStyles.input} ${styles.input}`}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { error, helperText })}
        onChange={(event) => onChange?.(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {value !== '' && !disabled && (
        <button type="button" className={styles.clear} aria-label={clearLabel} onClick={clear}>
          <Icon src={clearIcon} />
        </button>
      )}
    </FieldShell>
  );
}
