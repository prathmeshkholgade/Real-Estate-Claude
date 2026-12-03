import { useId } from 'react';
import checkIcon from '../../../assets/auth/icon-check.svg';
import checkDisabledIcon from '../../../assets/auth/icon-check-disabled.svg';
import alertCircleIcon from '../../../assets/auth/icon-alert-circle.svg';
import styles from './Checkbox.module.css';

/**
 * Figma "Checkbox" with "Icon / check". A native checkbox (keyboard and screen readers) drawn as
 * the Figma box (disabled: grey box and grey check, Figma "State=Disabled"). Pass react-hook-form's register(...) props through; `error` is shown under it.
 */
export function Checkbox({ label, id: idProp, error, disabled, className, ...inputProps }) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const errorId = `${id}-error`;
  return (
    <div className={[styles.root, className].filter(Boolean).join(' ')}>
      <label
        htmlFor={id}
        className={[styles.row, disabled && styles.rowDisabled].filter(Boolean).join(' ')}
      >
        <input
          id={id}
          type="checkbox"
          className={styles.input}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...inputProps}
        />
        <span className={[styles.box, error && styles.boxError].filter(Boolean).join(' ')}>
          <img
            src={disabled ? checkDisabledIcon : checkIcon}
            alt=""
            width="16"
            height="16"
            className={styles.check}
          />
        </span>
        <span>{label}</span>
      </label>
      {error && (
        <p id={errorId} className={styles.error}>
          <img src={alertCircleIcon} alt="" width="16" height="16" className={styles.errorIcon} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
