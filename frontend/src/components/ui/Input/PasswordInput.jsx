import { useId, useState } from 'react';
import eyeIcon from '../../../assets/auth/icon-eye.svg';
import eyeDisabledIcon from '../../../assets/auth/icon-eye-disabled.svg';
import { FieldShell, describedBy, inputStyles as styles } from './FieldShell.jsx';

/**
 * Figma "Input / Password" (size L): masked value with a Show password toggle (eye icon, 44 x 44
 * tap area). Paste is never blocked. The toggle is a toggle button: its accessible name stays
 * "Show password" and aria-pressed tells whether the password is shown (a label that changes as
 * well as aria-pressed would announce a double state). Figma has only the eye icon (no eye-off),
 * so the same icon is used in both states. Disabled (Figma "State=Disabled"): the grey eye.
 */
export function PasswordInput({
  label,
  id: idProp,
  helperText,
  error,
  disabled,
  className,
  autoComplete = 'current-password',
  ...inputProps
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const [visible, setVisible] = useState(false);
  return (
    <FieldShell
      id={id}
      label={label}
      helperText={helperText}
      error={error}
      disabled={disabled}
      className={className}
    >
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className={styles.input}
        disabled={disabled}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { error, helperText })}
        {...inputProps}
      />
      <button
        type="button"
        className={styles.toggle}
        aria-label="Show password"
        aria-pressed={visible}
        aria-controls={id}
        disabled={disabled}
        onClick={() => setVisible((v) => !v)}
      >
        <img
          src={disabled ? eyeDisabledIcon : eyeIcon}
          alt=""
          width="20"
          height="20"
          className={styles.toggleIcon}
        />
      </button>
    </FieldShell>
  );
}
