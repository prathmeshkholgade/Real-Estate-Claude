import styles from './SchoolBrand.module.css';

/**
 * The portal description with the current academic session, as in Figma AD-LOG-01:
 * "School administration portal for ... and transport — session 2026–2027."
 * - description + session: the description's final full stop moves after the session label.
 * - description only (no current session, AUTH-BR-31): the description unchanged, no session label.
 * - no description: no description line at all, even with a session (Figma has no copy for that
 *   case; design question in docs/modules/auth/figma.md).
 */
export const portalDescriptionText = (portalDescription, currentSession) => {
  const description = portalDescription?.trim() || '';
  const session = currentSession?.name?.trim() || '';
  if (!description) return '';
  if (!session) return description;
  return `${description.replace(/\.$/, '')} — session ${session}.`;
};

/** School name + portal description (brand panel middle). Empty while the branding loads. */
export function SchoolBrandMessage({ branding }) {
  if (!branding) return null;
  const description = portalDescriptionText(branding.portalDescription, branding.currentSession);
  return (
    <div className={styles.message}>
      <p className={styles.name}>{branding.name}</p>
      {description && <p className={styles.description}>{description}</p>}
    </div>
  );
}

/** Access note (brand panel bottom). */
export function SchoolAccessNote({ branding }) {
  if (!branding?.accessNote) return null;
  return <p className={styles.note}>{branding.accessNote}</p>;
}
