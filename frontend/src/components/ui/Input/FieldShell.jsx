import alertCircleIcon from '../../../assets/auth/icon-alert-circle.svg';
import styles from './Input.module.css';

/**
 * Label, bordered box and helper/error line shared by TextInput and PasswordInput.
 * The error text is shown exactly as given (it comes from shared/ or the API) and is linked to the
 * input through aria-describedby (see describedBy()).
 */
export function FieldShell({ id, label, helperText, error, disabled, className, children }) {
  const fieldClass = [styles.field, error && styles.fieldError, disabled && styles.fieldDisabled]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={[styles.root, className].filter(Boolean).join(' ')}>
      <label
        htmlFor={id}
        className={[styles.label, disabled && styles.labelDisabled].filter(Boolean).join(' ')}
      >
        {label}
      </label>
      <div className={fieldClass}>{children}</div>
      {error ? (
        <p id={`${id}-error`} className={`${styles.message} ${styles.error}`}>
          <img src={alertCircleIcon} alt="" width="16" height="16" className={styles.errorIcon} />
          <span>{error}</span>
        </p>
      ) : (
        helperText && (
          <p id={`${id}-helper`} className={`${styles.message} ${styles.helper}`}>
            {helperText}
          </p>
        )
      )}
    </div>
  );
}

/** The aria-describedby value for an input inside FieldShell. */
export const describedBy = (id, { error, helperText }) => {
  if (error) return `${id}-error`;
  if (helperText) return `${id}-helper`;
  return undefined;
};

export { styles as inputStyles };
