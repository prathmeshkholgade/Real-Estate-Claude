import { useId } from 'react';
import styles from './ProgressBar.module.css';

/**
 * Figma "Progress / Bar": determinate progress of an import or an upload.
 * - label says what is happening; metaText is the count at its right ("2,170 of 3,500"). Both are
 *   the page's words.
 * - value of max (default 100) is the fill. state: 'progress' (blue, the default), 'complete'
 *   (green) or 'error' (red); in 'error' the `errorText` (where it stopped) is shown instead of
 *   the count, as given, under the label.
 * - The track is role="progressbar" with aria-valuenow, named by the label; its value text is
 *   `valueText` (or metaText), and in 'error' the error text describes it.
 */
export function ProgressBar({
  label,
  metaText,
  valueText,
  value,
  max = 100,
  state = 'progress',
  errorText,
  id: idProp,
  className,
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const isError = state === 'error';
  const percent = max > 0 ? Math.min(Math.max((value / max) * 100, 0), 100) : 0;
  const classes = [styles.bar, isError && styles.stacked, className].filter(Boolean).join(' ');
  const fillClass = [styles.fill, state === 'complete' && styles.complete, isError && styles.failed]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes}>
      <div className={styles.labels}>
        <p id={`${id}-label`} className={styles.label}>
          {label}
        </p>
        {isError ? (
          <p id={`${id}-error`} className={`${styles.meta} ${styles.errorText}`}>
            {errorText}
          </p>
        ) : (
          <p className={`${styles.meta} ${styles.count}`}>{metaText}</p>
        )}
      </div>
      <div
        role="progressbar"
        className={styles.track}
        aria-labelledby={`${id}-label`}
        aria-describedby={isError ? `${id}-error` : undefined}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(Math.max(value, 0), max)}
        aria-valuetext={valueText ?? metaText}
      >
        <div className={fillClass} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
