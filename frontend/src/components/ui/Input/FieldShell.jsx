import alertCircleIcon from '../../../assets/auth/icon-alert-circle.svg';
import styles from './Input.module.css';

/**
 * Label, bordered box and helper/error line shared by TextInput and PasswordInput.
 * The error text is shown exactly as given (it comes from shared/ or the API) and is linked to the
 * input through aria-describedby (see describedBy()).
 * size: 'L' (48 px, the default), 'M' (40 px, the size the students pages draw) or 'auto' (the
 * height of the content, for the file upload). fieldRef is the bordered box, so a popup (Select,
 * Date) can be placed under it; fieldProps (mouse and blur handlers) and fieldClassName go on that
 * box. The label has the id `${id}-label`, so a listbox can be named by it.
 */
export function FieldShell({
  id,
  label,
  helperText,
  error,
  disabled,
  size = 'L',
  className,
  fieldRef,
  fieldProps,
  fieldClassName,
  children,
}) {
  const fieldClass = [
    styles.field,
    size === 'M' && styles.fieldM,
    size === 'auto' && styles.fieldAuto,
    error && styles.fieldError,
    disabled && styles.fieldDisabled,
    fieldClassName,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={[styles.root, className].filter(Boolean).join(' ')}>
      <label
        id={`${id}-label`}
        htmlFor={id}
        className={[styles.label, disabled && styles.labelDisabled].filter(Boolean).join(' ')}
      >
        {label}
      </label>
      <div ref={fieldRef} className={fieldClass} {...fieldProps}>
        {children}
      </div>
      {error ? (
        <p id={`${id}-error`} className={`${styles.message} ${styles.error}`}>
          <img src={alertCircleIcon} alt="" width="16" height="16" className={styles.errorIcon} />
          <span>{error}</span>
        </p>
      ) : (
        helperText && (
          <p
            id={`${id}-helper`}
            className={[styles.message, styles.helper, disabled && styles.helperDisabled]
              .filter(Boolean)
              .join(' ')}
          >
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
