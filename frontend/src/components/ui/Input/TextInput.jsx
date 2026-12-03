import { useId } from 'react';
import { FieldShell, describedBy, inputStyles as styles } from './FieldShell.jsx';

/**
 * Figma "Input / Text" (size L). Pass react-hook-form's register(...) props straight through
 * (React 19 passes ref as a prop). `error` is the message to show under the field.
 */
export function TextInput({
  label,
  id: idProp,
  helperText,
  error,
  disabled,
  className,
  type = 'text',
  ...inputProps
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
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
        type={type}
        className={styles.input}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { error, helperText })}
        {...inputProps}
      />
    </FieldShell>
  );
}
