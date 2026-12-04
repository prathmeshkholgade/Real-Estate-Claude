import { NavLink } from 'react-router';
import { layoutMessages } from '@real-estate/shared';
import { Avatar, BrandLogo, Icon } from '../ui/index.js';
import panelLeftIcon from '../../assets/shell/icon-panel-left.svg';
import styles from './Sidebar.module.css';

export const SIDEBAR_ID = 'app-sidebar';

/**
 * Figma "Nav / Sidebar": navy, 240 px wide or 72 px collapsed (icons only, the label as tooltip and
 * accessible name). School logo and name at the top, the visible items (navItems.js), the signed-in
 * person at the bottom.
 */
export function Sidebar({ items, collapsed, onToggle, brand, person }) {
  const classes = [styles.sidebar, collapsed && styles.collapsed].filter(Boolean).join(' ');
  return (
    <aside id={SIDEBAR_ID} className={classes}>
      <div className={styles.header}>
        <BrandLogo
          logoUrl={brand.logoUrl}
          shortName={brand.shortName}
          showWordmark={!collapsed}
          className={styles.brand}
        />
        <button
          type="button"
          className={styles.toggle}
          onClick={onToggle}
          aria-label={collapsed ? layoutMessages.expandSidebar : layoutMessages.collapseSidebar}
          aria-expanded={!collapsed}
          aria-controls={SIDEBAR_ID}
        >
          <Icon src={panelLeftIcon} />
        </button>
      </div>
      <nav aria-label={layoutMessages.mainNavigation} className={styles.nav}>
        <ul className={styles.items}>
          {items.map((item) => (
            <li key={item.path}>
              <NavLink
                to={item.path}
                className={styles.item}
                title={collapsed ? item.label : undefined}
              >
                <Icon src={item.icon} />
                <span className={collapsed ? 'visually-hidden' : undefined}>{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className={styles.person}>
        <Avatar initials={person.initials} />
        {!collapsed && (
          <div className={styles.personText}>
            <p className={styles.personName}>{person.name}</p>
            <p className={styles.personRole}>{person.role}</p>
          </div>
        )}
      </div>
    </aside>
  );
}
