import loaderIcon from '../../../assets/auth/icon-loader.svg';
import styles from './Button.module.css';

const SIZE_CLASS = { S: styles.sizeS, M: styles.sizeM, L: styles.sizeL };

/**
 * Figma "Button / Primary" and "Button / Tertiary".
 * - variant: 'primary' | 'tertiary'; size: 'S' | 'M' | 'L'.
 * - loading (primary only, as in Figma): a centred spinner replaces the label, the width stays,
 *   the label stays the accessible name, the button is not clickable and has aria-busy.
 */
export function Button({
  variant = 'primary',
  size = 'L',
  fullWidth = false,
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...buttonProps
}) {
  const isLoading = loading && variant === 'primary';
  const classes = [
    styles.button,
    styles[variant],
    SIZE_CLASS[size],
    fullWidth && styles.fullWidth,
    isLoading && styles.loading,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      {...buttonProps}
    >
      <span className={styles.label}>{children}</span>
      {isLoading && (
        <img src={loaderIcon} alt="" width="20" height="20" className={styles.spinner} />
      )}
    </button>
  );
}

export const PrimaryButton = (props) => <Button {...props} variant="primary" />;
export const TertiaryButton = (props) => <Button {...props} variant="tertiary" />;
