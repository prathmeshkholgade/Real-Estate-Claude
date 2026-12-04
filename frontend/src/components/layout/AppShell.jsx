import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { layoutMessages, ROLE_CODES, ROLE_LABELS } from '@real-estate/shared';
import { useGetBrandingQuery } from '../../modules/auth/api/authApi.js';
import { useLogout } from '../../modules/auth/hooks/useLogout.js';
import { selectCurrentUser } from '../../modules/auth/store/authSlice.js';
import { initialsOf } from '../ui/index.js';
import { Drawer } from './Drawer.jsx';
import { NAV_ITEMS, visibleNavItems } from './navItems.js';
import { Sidebar } from './Sidebar.jsx';
import { TopBar } from './TopBar.jsx';
import { BreadcrumbContext } from './useBreadcrumb.js';
import { useMediaQuery } from './useMediaQuery.js';
import styles from './AppShell.module.css';

// The first role the person holds, in the order of ROLE_CODES.
const roleLabelOf = (roles) => {
  const code = Object.values(ROLE_CODES).find((value) => (roles ?? []).includes(value));
  return code ? ROLE_LABELS[code] : '';
};

/**
 * The signed-in shell: sidebar (a drawer on a phone), a sticky top bar with the breadcrumb and the
 * user menu, and the page. It is a LAYOUT ROUTE: a page gets the shell by being a child of the ONE
 * AppShell route in app/routes.jsx (never a second AppShell, never outside ProtectedRoute). Add the
 * page to that route's children; a guarded page gets its own nested ProtectedRoute, for example the
 * parents module adds:
 *   { element: <ProtectedRoute permissions={[PERMISSIONS.PARENTS_VIEW]} />,
 *     children: [{ path: '/parents', element: <Parents /> }] }
 * The page sets its breadcrumb with useBreadcrumb([{ label, to }, ..., { label }]); its sidebar
 * item comes from navItems.js. Sign-in pages stay outside the shell. `items` is for tests.
 */
export default function AppShell({ items = NAV_ITEMS }) {
  const user = useSelector(selectCurrentUser);
  const [logOut, { isLoading: loggingOut }] = useLogout();
  // The super admin portal has no school: no branding request (it would answer 404).
  const { data: branding } = useGetBrandingQuery(undefined, { skip: !user?.school });
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isWide = useMediaQuery('(min-width: 1440px)', true);
  // null = the default of the screen: expanded from 1440, collapsed on laptops. A choice made with
  // the button is kept while the shell stays open, in memory only.
  const [collapsedChoice, setCollapsedChoice] = useState(null);
  const collapsed = collapsedChoice ?? !isWide;
  const [breadcrumb, setBreadcrumb] = useState([]);
  const menuButtonRef = useRef(null);
  const userButtonRef = useRef(null);
  const mainRef = useRef(null);
  const loggingOutNow = useRef(false);

  // The drawer is plain state: open for the location it was opened on, so any change of location
  // closes it (Back closes it, and choosing an item opens the page with the drawer closed). The
  // shell puts the focus back on the menu button. When the screen stops being a phone the state is
  // cleared, so the drawer does not come back at the next phone size.
  const location = useLocation();
  const [drawerKey, setDrawerKey] = useState(null);
  if (drawerKey !== null && (!isPhone || drawerKey !== location.key)) setDrawerKey(null);
  const drawerOpen = isPhone && drawerKey === location.key;
  const closeDrawer = useCallback(() => {
    menuButtonRef.current?.focus({ preventScroll: true });
    setDrawerKey(null);
  }, []);
  const drawerWasOpen = useRef(false);
  useEffect(() => {
    if (drawerWasOpen.current && !isPhone) userButtonRef.current?.focus({ preventScroll: true });
    drawerWasOpen.current = drawerOpen;
  });

  // One logout request at a time: a second press while the first is pending sends nothing.
  const logOutOnce = useCallback(async () => {
    if (loggingOutNow.current) return;
    loggingOutNow.current = true;
    try {
      await logOut();
    } finally {
      loggingOutNow.current = false;
    }
  }, [logOut]);

  const roleLabel = roleLabelOf(user?.roles);
  const schoolName = user?.school?.name;
  const person = {
    name: user?.fullName ?? '',
    initials: initialsOf(user?.fullName),
    role: roleLabel,
    roleAndSchool: [roleLabel, schoolName].filter(Boolean).join(' · '),
  };
  const brand = {
    logoUrl: branding?.logoUrl ?? null,
    shortName: branding?.shortName ?? user?.school?.shortName ?? '',
  };
  const navItems = visibleNavItems(items, user?.permissions);

  const skipToContent = (event) => {
    event.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <BreadcrumbContext.Provider value={setBreadcrumb}>
      <div className={[styles.shell, collapsed && styles.collapsed].filter(Boolean).join(' ')}>
        <a href="#main-content" className={styles.skip} onClick={skipToContent}>
          {layoutMessages.skipToContent}
        </a>
        {!isPhone && (
          <Sidebar
            items={navItems}
            collapsed={collapsed}
            onToggle={() => setCollapsedChoice(!collapsed)}
            brand={brand}
            person={person}
          />
        )}
        <div className={styles.column}>
          <TopBar
            breadcrumb={breadcrumb}
            person={person}
            onLogOut={logOutOnce}
            loggingOut={loggingOut}
            isPhone={isPhone}
            menuButtonRef={menuButtonRef}
            userButtonRef={userButtonRef}
            onOpenMenu={() => setDrawerKey(location.key)}
          />
          <main id="main-content" ref={mainRef} tabIndex={-1} className={styles.main}>
            <Outlet />
          </main>
        </div>
        {drawerOpen && (
          <Drawer
            items={navItems}
            onClose={closeDrawer}
            onChoose={closeDrawer}
            onLogOut={logOutOnce}
            loggingOut={loggingOut}
            brand={brand}
            person={person}
          />
        )}
        <ScrollRestoration />
      </div>
    </BreadcrumbContext.Provider>
  );
}
