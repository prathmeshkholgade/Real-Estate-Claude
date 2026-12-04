import { layoutMessages } from '@real-estate/shared';
import { Breadcrumb } from './Breadcrumb.jsx';
import { UserMenu } from './UserMenu.jsx';
import panelLeftIcon from '../../assets/shell/icon-panel-left.svg';
import { Icon } from '../ui/index.js';
import styles from './TopBar.module.css';

/**
 * Figma "Nav / Top bar": breadcrumb on the left, the user menu on the right. Global search and
 * notifications are not shown (not built yet). On a phone the menu button that opens the drawer
 * comes first.
 */
export function TopBar({
  breadcrumb,
  person,
  onLogOut,
  loggingOut,
  isPhone,
  menuButtonRef,
  userButtonRef,
  onOpenMenu,
}) {
  return (
    <header className={styles.topbar}>
      {isPhone && (
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          onClick={onOpenMenu}
          aria-label={layoutMessages.openMenu}
          aria-haspopup="dialog"
        >
          <Icon src={panelLeftIcon} size="lg" />
        </button>
      )}
      <Breadcrumb items={breadcrumb} />
      <div className={styles.user}>
        <UserMenu
          person={person}
          onLogOut={onLogOut}
          loggingOut={loggingOut}
          buttonRef={userButtonRef}
        />
      </div>
    </header>
  );
}
