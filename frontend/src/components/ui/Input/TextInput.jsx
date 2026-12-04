import { useId } from 'react';
import { FieldShell, describedBy, inputStyles as styles } from './FieldShell.jsx';

/**
 * Figma "Input / Text" (size L). Pass react-hook-form's register(...) props straight through
 * (React 19 passes ref as a prop). `error` is the message to show under the field.
 * size: 'L' (48 px, the default) or 'M' (40 px).
 */
export function TextInput({
  label,
  id: idProp,
  helperText,
  error,
  disabled,
  size,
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
      size={size}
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
