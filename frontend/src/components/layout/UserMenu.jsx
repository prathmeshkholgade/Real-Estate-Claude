import { useEffect, useId, useRef, useState } from 'react';
import { authMessages, formatMessage, layoutMessages } from '@real-estate/shared';
import { Avatar } from '../ui/index.js';
import chevronDownIcon from '../../assets/shell/icon-chevron-down.svg';
import styles from './UserMenu.module.css';

/**
 * Figma "Nav / User menu": the signed-in person's button in the top bar. It opens a menu with only
 * "Log out" (STU-Q-007). Keyboard: Enter, Space or Arrow Down opens it on the first item; Arrow
 * Up/Down, Home and End move; Escape closes it and returns the focus to the button; Tab or a click
 * outside closes it. Pressing Log out closes the menu and returns the focus to the button.
 * `buttonRef` is the shell's handle on the button (it moves the focus there).
 */
export function UserMenu({ person, onLogOut, loggingOut, buttonRef }) {
  const [open, setOpen] = useState(false);
  const buttonId = useId();
  const menuRef = useRef(null);

  useEffect(() => {
    if (open) menuRef.current?.querySelector('[role="menuitem"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!menuRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open, buttonRef]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  };

  const logOut = () => {
    if (loggingOut) return;
    close();
    onLogOut();
  };

  // On the whole root, so Escape works from the button and from the menu.
  const onKeyDown = (event) => {
    if (!open) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }
    const entries = [...menuRef.current.querySelectorAll('[role="menuitem"]')];
    const index = entries.indexOf(document.activeElement);
    const moves = {
      ArrowDown: entries[(index + 1) % entries.length],
      ArrowUp: entries[(index - 1 + entries.length) % entries.length],
      Home: entries[0],
      End: entries[entries.length - 1],
    };
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      setOpen(false);
    } else if (moves[event.key]) {
      event.preventDefault();
      moves[event.key]?.focus();
    }
  };

  return (
    <div className={styles.root} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        className={styles.button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={formatMessage(layoutMessages.userMenu, { name: person.name })}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar initials={person.initials} />
        <span className={styles.text}>
          <span className={styles.name}>{person.name}</span>
          <span className={styles.role}>{person.roleAndSchool}</span>
        </span>
        <img src={chevronDownIcon} alt="" width="16" height="16" className={styles.chevron} />
      </button>
      {open && (
        <div ref={menuRef} role="menu" aria-labelledby={buttonId} className={styles.menu}>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={styles.option}
            aria-disabled={loggingOut || undefined}
            onClick={logOut}
          >
            {authMessages.labels.logOut}
          </button>
        </div>
      )}
    </div>
  );
}
