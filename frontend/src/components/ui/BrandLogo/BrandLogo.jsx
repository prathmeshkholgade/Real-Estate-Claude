import { useState } from 'react';
import styles from './BrandLogo.module.css';

/**
 * Figma "Brand / Logo" (On dark): the school's logo image when it has one, otherwise the Figma
 * placeholder mark (first letter of the short name), followed by the short name as wordmark.
 * The logo image is never recoloured (Figma component note). If the image fails to load, the
 * placeholder mark is shown instead (never a broken image).
 */
export function BrandLogo({ logoUrl, shortName, className }) {
  const initial = shortName ? shortName.trim().charAt(0).toUpperCase() : '';
  // The URL whose image failed; a new logoUrl is tried again.
  const [failedUrl, setFailedUrl] = useState(null);
  const showImage = Boolean(logoUrl) && failedUrl !== logoUrl;
  return (
    <div className={[styles.root, className].filter(Boolean).join(' ')}>
      {showImage ? (
        <img src={logoUrl} alt="" className={styles.image} onError={() => setFailedUrl(logoUrl)} />
      ) : (
        <span className={styles.mark} aria-hidden="true">
          {initial}
        </span>
      )}
      {shortName && <span className={styles.wordmark}>{shortName}</span>}
    </div>
  );
}
