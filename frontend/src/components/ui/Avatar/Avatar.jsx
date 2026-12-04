import styles from './Avatar.module.css';

/** Two initials of a full name: first and last word ("Meera Nair" gives "MN"). */
export const initialsOf = (fullName) => {
  const words = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const letters = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return letters.map((word) => word.charAt(0).toUpperCase()).join('');
};

/**
 * Figma "Avatar", type Initials. size: 'M' 32 px (default; Figma sizes are S 24, M 32, L 48, XL 56)
 * or 'drawer' 40 px with 14 px initials: the size the drawer's user card draws, which is not one
 * of the Figma Avatar sizes.
 */
export function Avatar({ initials, size = 'M', className }) {
  const classes = [styles.avatar, size === 'drawer' && styles.drawer, className]
    .filter(Boolean)
    .join(' ');
  return (
    <span className={classes} aria-hidden="true">
      {initials}
    </span>
  );
}
