import styles from './AuthLayout.module.css';

/**
 * The two-column auth layout from Figma (AD-LOG-01, AD-LOG-02): brand panel on the left with three
 * slots (top: logo, middle: message, bottom: footer note) and the form side on the right.
 */
export function AuthLayout({ brandTop, brandMessage, brandFooter, brandBusy, children }) {
  return (
    <div className={styles.layout}>
      <aside className={styles.brand} aria-busy={brandBusy || undefined}>
        <div className={styles.brandTop}>{brandTop}</div>
        <div className={styles.brandMessage}>{brandMessage}</div>
        <div className={styles.brandFooter}>{brandFooter}</div>
      </aside>
      <main className={styles.formSide}>{children}</main>
    </div>
  );
}

/** The 440 px white card on the form side (Figma "Login card"). */
export function AuthCard({ as: Tag = 'div', className, children, ...props }) {
  return (
    <Tag className={[styles.card, className].filter(Boolean).join(' ')} {...props}>
      {children}
    </Tag>
  );
}
