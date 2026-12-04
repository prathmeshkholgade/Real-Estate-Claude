import loaderIcon from '../../../assets/auth/icon-loader.svg';
import { Icon } from '../Icon/Icon.jsx';
import styles from './Button.module.css';

const SIZE_CLASS = { S: styles.sizeS, M: styles.sizeM, L: styles.sizeL };
const GHOST_SIZE_CLASS = { S: styles.ghostS, M: styles.ghostM, L: styles.ghostL };

/**
 * Figma "Button / Primary", "Button / Secondary", "Button / Destructive" and "Button / Tertiary".
 * - variant: 'primary' | 'secondary' | 'destructive' | 'tertiary'; size: 'S' | 'M' | 'L'.
 * - loading (every variant except tertiary, as in Figma): a centred spinner replaces the label, the
 *   width stays, the label stays the accessible name, the button does nothing and has aria-busy.
 *   Primary becomes `disabled` (what the auth pages rely on). The other variants stay focusable
 *   (aria-disabled, the click is dropped), so keyboard focus is not lost when a button that has the
 *   focus starts loading.
 */
export function Button({
  variant = 'primary',
  size = 'L',
  fullWidth = false,
  loading = false,
  disabled,
  type = 'button',
  className,
  onClick,
  children,
  ...buttonProps
}) {
  const isLoading = loading && variant !== 'tertiary';
  const staysFocusable = isLoading && variant !== 'primary';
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
  const handleClick = (event) => {
    if (staysFocusable) event.preventDefault();
    else onClick?.(event);
  };
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || (isLoading && !staysFocusable)}
      aria-busy={isLoading || undefined}
      aria-disabled={staysFocusable || undefined}
      onClick={handleClick}
      {...buttonProps}
    >
      <span className={styles.label}>{children}</span>
      {isLoading && <Icon src={loaderIcon} className={styles.spinner} />}
    </button>
  );
}

export const PrimaryButton = (props) => <Button {...props} variant="primary" />;
export const SecondaryButton = (props) => <Button {...props} variant="secondary" />;
export const DestructiveButton = (props) => <Button {...props} variant="destructive" />;
export const TertiaryButton = (props) => <Button {...props} variant="tertiary" />;

/**
 * Figma "Button / Ghost-Icon": an icon-only action, 32 / 40 / 48 px square (size S, M, L).
 * - icon: the SVG file (assets/); it takes the colour of the button.
 * - label: required. It is the accessible name and the tooltip, so the caller gives the words.
 * - loading: the spinner replaces the icon; the button stays focusable and does nothing.
 * - ariaDisabled: looks disabled and does nothing, but keeps the focus (use it for a button that
 *   may have the focus when it becomes unavailable). `disabled` is the plain disabled button.
 */
export function GhostIconButton({
  icon,
  label,
  size = 'M',
  loading = false,
  disabled,
  ariaDisabled = false,
  type = 'button',
  className,
  onClick,
  ...buttonProps
}) {
  const blocked = loading || ariaDisabled;
  const classes = [styles.ghost, GHOST_SIZE_CLASS[size], loading && styles.loading, className]
    .filter(Boolean)
    .join(' ');
  const handleClick = (event) => {
    if (blocked) event.preventDefault();
    else onClick?.(event);
  };
  return (
    <button
      type={type}
      className={classes}
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-busy={loading || undefined}
      aria-disabled={blocked || undefined}
      onClick={handleClick}
      {...buttonProps}
    >
      <Icon src={loading ? loaderIcon : icon} className={styles.glyph} />
    </button>
  );
}
