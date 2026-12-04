import styles from './Icon.module.css';

/**
 * A Figma icon (an SVG file from assets/) painted in the colour of the surrounding text, so one
 * file serves the navy sidebar (white), the drawer (grey, blue when active) and the top bar.
 * size: 'md' 20 px (default) or 'lg' 24 px. Decorative: the parent carries the accessible name.
 */
export function Icon({ src, size = 'md', className }) {
  const classes = [styles.icon, size === 'lg' && styles.lg, className].filter(Boolean).join(' ');
  return <span className={classes} style={{ '--icon-src': `url("${src}")` }} aria-hidden="true" />;
}
