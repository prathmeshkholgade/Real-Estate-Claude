import errorIcon from '../../../assets/auth/icon-alert-error.svg';
import warningIcon from '../../../assets/auth/icon-alert-warning.svg';
import infoIcon from '../../../assets/auth/icon-alert-info.svg';
import successIcon from '../../../assets/auth/icon-alert-success.svg';
import styles from './Alert.module.css';

// Figma "Alert" (250:2601) tones: icon (Icon / alert-circle, info or check, 20 px) and tint.
const TONES = {
  error: { icon: errorIcon, className: styles.error, role: 'alert' },
  warning: { icon: warningIcon, className: styles.warning, role: 'status' },
  info: { icon: infoIcon, className: styles.info, role: 'status' },
  success: { icon: successIcon, className: styles.success, role: 'status' },
};

/**
 * Figma "Alert": inline message inside a page or form. Icon + title + optional body; all text is
 * text/primary on the tint. tone: 'error' | 'warning' | 'info' | 'success'.
 * The texts are shown exactly as given (they come from shared/ or the API).
 * An error alert is announced at once (role="alert"); the other tones use role="status".
 */
export function Alert({ tone = 'info', title, children, className, ...divProps }) {
  const config = TONES[tone] ?? TONES.info;
  return (
    <div
      role={config.role}
      className={[styles.alert, config.className, className].filter(Boolean).join(' ')}
      {...divProps}
    >
      <img src={config.icon} alt="" width="20" height="20" className={styles.icon} />
      <div className={styles.content}>
        {title && <p className={styles.title}>{title}</p>}
        {children && <p className={styles.text}>{children}</p>}
      </div>
    </div>
  );
}
