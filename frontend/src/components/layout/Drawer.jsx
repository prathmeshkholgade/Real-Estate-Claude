import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router';
import { authMessages, layoutMessages } from '@real-estate/shared';
import { Avatar, BrandLogo, Icon } from '../ui/index.js';
import closeIcon from '../../assets/shell/icon-x.svg';
import logOutIcon from '../../assets/shell/icon-log-out.svg';
import styles from './Drawer.module.css';

const FOCUSABLE = 'a[href], button:not(:disabled)';

/**
 * Figma "Nav / Drawer": the sidebar on a phone, a modal dialog over a dimmed page. It closes with
 * the close button, Escape, a tap on the backdrop or by choosing an item; the shell then returns
 * the focus to the menu button. While open, Tab stays inside it and the page behind it does not
 * scroll. Render it only while open. Log out stays focusable while it is pending (aria-disabled),
 * so Escape and Tab keep working.
 */
export function Drawer({ items, onClose, onChoose, onLogOut, loggingOut, brand, person }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);

  // The page behind does not scroll while the drawer is open; released when it closes or unmounts.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'Tab') {
        const focusable = [...panelRef.current.querySelectorAll(FOCUSABLE)];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const outside = !panelRef.current.contains(document.activeElement);
        if (event.shiftKey && (document.activeElement === first || outside)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || outside)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className={styles.backdrop} data-testid="drawer-backdrop" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={layoutMessages.mainNavigation}
        className={styles.panel}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.header}>
          <BrandLogo logoUrl={brand.logoUrl} shortName={brand.shortName} onLight />
          <button
            ref={closeRef}
            type="button"
            className={styles.close}
            onClick={onClose}
            aria-label={layoutMessages.closeMenu}
          >
            <img src={closeIcon} alt="" width="24" height="24" />
          </button>
        </div>
        <div className={styles.person}>
          <Avatar initials={person.initials} size="drawer" />
          <div className={styles.personText}>
            <p className={styles.personName}>{person.name}</p>
            <p className={styles.personRole}>{person.roleAndSchool}</p>
          </div>
        </div>
        <nav aria-label={layoutMessages.mainNavigation} className={styles.nav}>
          <ul className={styles.items}>
            {items.map((item) => (
              <li key={item.path}>
                <NavLink to={item.path} className={styles.row} onClick={onChoose}>
                  <Icon src={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <hr className={styles.divider} />
        <button
          type="button"
          className={styles.row}
          aria-disabled={loggingOut || undefined}
          onClick={() => !loggingOut && onLogOut()}
        >
          <img src={logOutIcon} alt="" width="20" height="20" />
          <span>{authMessages.labels.logOut}</span>
        </button>
      </div>
    </div>
  );
}
