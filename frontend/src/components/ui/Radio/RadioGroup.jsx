import { useId } from 'react';
import alertCircleIcon from '../../../assets/auth/icon-alert-circle.svg';
import { inputStyles } from '../Input/FieldShell.jsx';
import styles from './RadioGroup.module.css';

/**
 * Figma "Radio" as a group of 2 to 5 choices: a fieldset (an ARIA radiogroup) with the question as
 * its legend. Native radio buttons, so the arrow keys move between them and Tab enters and leaves
 * the group once.
 * - options: [{ value, label, disabled? }]; a disabled option keeps its place and its reason can
 *   be part of the label (the page's text).
 * - react-hook-form with text values ('male', 'female'): spread register('name') on the group
 *   (name, onChange, onBlur, ref). `ref` then goes to each radio button, as register needs. Its
 *   value is the text of the checked radio button, and register can only check a radio button whose
 *   value is the same text.
 * - Any other value (a number such as an id, a boolean) needs Controller, because a radio button's
 *   value is always text: pass `value={field.value}`, `onBlur={field.onBlur}`, `ref={field.ref}`
 *   and `onChange={(event, optionValue) => field.onChange(optionValue)}`. `optionValue` is the
 *   value of the option as it is in `options` (the number), so nothing is converted back. The
 *   checked radio button is the option whose value is the same text as `value`. Give the field a
 *   default value ('' for nothing chosen). When `value` is given, `ref` goes only to the first
 *   option that is not disabled, so a failed submit focuses that one.
 * - onChange(event, optionValue) in both cases; the event is the change event.
 * - `error` is shown as given under the group and linked to it with aria-describedby (the group has
 *   aria-invalid); a failed submit focuses the first radio button.
 * - direction: 'row' (the default; wraps on a narrow screen) or 'column'.
 */
export function RadioGroup({
  legend,
  id: idProp,
  name,
  options,
  value,
  onChange,
  onBlur,
  error,
  disabled,
  direction = 'row',
  className,
  ref,
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const errorId = `${id}-error`;
  const firstEnabled = options.findIndex((option) => !option.disabled);
  const optionsClass = [styles.options, direction === 'column' && styles.column]
    .filter(Boolean)
    .join(' ');
  return (
    <fieldset
      role="radiogroup"
      className={[styles.group, className].filter(Boolean).join(' ')}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend className={styles.legend}>{legend}</legend>
      <div className={optionsClass}>
        {options.map((option, index) => (
          <label
            key={String(option.value)}
            className={[styles.option, option.disabled && styles.optionDisabled]
              .filter(Boolean)
              .join(' ')}
          >
            <input
              ref={value === undefined || index === firstEnabled ? ref : undefined}
              type="radio"
              name={name ?? id}
              value={option.value}
              className={[styles.control, error && styles.controlError].filter(Boolean).join(' ')}
              disabled={option.disabled}
              checked={value === undefined ? undefined : String(option.value) === String(value)}
              onChange={(event) => onChange?.(event, option.value)}
              onBlur={onBlur}
            />
            <span className={styles.text}>{option.label}</span>
          </label>
        ))}
      </div>
      {error && (
        <p id={errorId} className={`${inputStyles.message} ${inputStyles.error} ${styles.error}`}>
          <img
            src={alertCircleIcon}
            alt=""
            width="16"
            height="16"
            className={inputStyles.errorIcon}
          />
          <span>{error}</span>
        </p>
      )}
    </fieldset>
  );
}
