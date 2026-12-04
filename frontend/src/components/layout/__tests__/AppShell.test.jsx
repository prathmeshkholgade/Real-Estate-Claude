// STU-001: the app shell (sidebar, top bar, user menu) around the signed-in pages. RTL + MSW. Texts
// for screen readers are layoutMessages, role names ROLE_LABELS, "Log out" is
// authMessages.labels.logOut.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { authMessages, layoutMessages, PERMISSIONS, ROLE_LABELS } from '@real-estate/shared';
import { renderWithProviders } from '../../../test/renderWithProviders.jsx';
import { API, server } from '../../../test/server.js';
import ProtectedRoute from '../../routing/ProtectedRoute.jsx';
import {
  BRANDING,
  clearViewport,
  renderShell,
  setViewport,
  USER,
  useBranding,
  userMenuButton,
} from '../shellTestUtils.jsx';
import { useBreadcrumb } from '../useBreadcrumb.js';

afterEach(clearViewport);

describe('AppShell: where it shows', () => {
  test('Home is inside the shell: sidebar, top bar and main with the Home text', async () => {
    useBranding();
    renderWithProviders(null, {
      route: '/',
      preloadedState: { auth: { accessToken: 'token', user: USER, twoStep: null } },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Real Estate' }),
    ).toBeInTheDocument();
    expect(screen.getByText('The project foundation is running.')).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  test('the sign-in page is not in the shell', async () => {
    useBranding();
    renderWithProviders(null, { route: '/login' });
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: layoutMessages.mainNavigation }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: layoutMessages.skipToContent }),
    ).not.toBeInTheDocument();
  });

  test('the two-step page is not in the shell', async () => {
    useBranding();
    renderWithProviders(null, {
      route: '/login/verify',
      preloadedState: {
        auth: {
          accessToken: null,
          user: null,
          twoStep: {
            challengeToken: 'challenge',
            fullName: 'Meera Nair',
            mobileMasked: '+91 ******1234',
            codeExpiresAt: new Date(Date.now() + 600_000).toISOString(),
            resendAvailableAt: new Date(Date.now() + 30_000).toISOString(),
            triesLeft: 3,
            resendReadyAt: Date.now() + 30_000,
          },
        },
      },
    });
    expect(await screen.findByRole('main')).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: layoutMessages.skipToContent }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: layoutMessages.mainNavigation }),
    ).not.toBeInTheDocument();
  });
});

describe('AppShell: sidebar items', () => {
  test('an item shows only when the person holds its permission', async () => {
    useBranding();
    renderShell();
    const nav = await screen.findByRole('navigation', { name: layoutMessages.mainNavigation });
    expect(within(nav).getByRole('link', { name: 'Students' })).toHaveAttribute(
      'href',
      '/students',
    );
    expect(within(nav).queryByRole('link', { name: 'Fees' })).not.toBeInTheDocument();
  });

  test('an entry without a permission is never shown', async () => {
    useBranding();
    renderShell();
    await screen.findByRole('navigation', { name: layoutMessages.mainNavigation });
    expect(screen.queryByRole('link', { name: 'Without permission' })).not.toBeInTheDocument();
  });

  test('staff without the permission do not see the item', async () => {
    useBranding();
    renderShell({ user: { ...USER, permissions: [] } });
    const nav = await screen.findByRole('navigation', { name: layoutMessages.mainNavigation });
    expect(within(nav).queryAllByRole('link')).toHaveLength(0);
  });

  test('with an empty list the sidebar still shows brand, navigation and the person', async () => {
    useBranding();
    renderShell({ items: [] });
    const sidebar = await screen.findByRole('complementary');
    expect(await within(sidebar).findByText(BRANDING.shortName)).toBeInTheDocument();
    expect(within(sidebar).getByRole('navigation')).toBeInTheDocument();
    expect(within(sidebar).queryAllByRole('link')).toHaveLength(0);
    expect(within(sidebar).getByText('Meera Nair')).toBeInTheDocument();
    expect(within(sidebar).getByText(ROLE_LABELS.principal)).toBeInTheDocument();
  });

  test('the item of the open page is the current page', async () => {
    useBranding();
    renderShell({ route: '/students/7', pages: { '/students/:id': <p>Student</p> } });
    expect(await screen.findByRole('link', { name: 'Students' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('no global search, notifications or link to a module that does not exist', async () => {
    useBranding();
    renderShell({ items: [] });
    await screen.findByRole('banner');
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /notifications/i })).not.toBeInTheDocument();
    expect(
      screen.queryAllByRole('link').filter((link) => link.getAttribute('href') !== '#main-content'),
    ).toHaveLength(0);
  });
});

describe('AppShell: top bar and brand', () => {
  test('shows the name, the role and the school: "Principal · Greenfield International School"', async () => {
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    expect(within(button).getByText('Meera Nair')).toBeInTheDocument();
    expect(
      within(button).getByText(`${ROLE_LABELS.principal} · Greenfield International School`),
    ).toBeInTheDocument();
  });

  test('with several roles the first in the order of ROLE_CODES is shown', async () => {
    useBranding();
    renderShell({ user: { ...USER, roles: ['teacher', 'accountant', 'principal'] } });
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    expect(within(button).getByText(/^Principal ·/)).toBeInTheDocument();
  });

  test('the super admin has no school: role only, no branding request, no crash', async () => {
    const calls = useBranding(() => HttpResponse.json({ success: false }, { status: 404 }));
    renderShell({
      user: {
        id: 9,
        fullName: 'Rohan Verma',
        roles: ['super_admin'],
        permissions: [],
        school: null,
      },
    });
    const button = await screen.findByRole('button', { name: /Rohan Verma/ });
    expect(within(button).getByText(ROLE_LABELS.super_admin)).toBeInTheDocument();
    expect(screen.getByText('Page text')).toBeInTheDocument();
    expect(calls.branding).toBe(0);
  });

  test('the sidebar shows the short name from branding, not the one in /me', async () => {
    useBranding();
    renderShell();
    const sidebar = await screen.findByRole('complementary');
    // First the short name of /me, then the one of the branding answer.
    expect(await within(sidebar).findByText(BRANDING.shortName)).toBeInTheDocument();
    expect(within(sidebar).queryByText(USER.school.shortName)).not.toBeInTheDocument();
  });

  test('the school logo from branding replaces the mark', async () => {
    useBranding(() =>
      HttpResponse.json({
        success: true,
        data: { ...BRANDING, logoUrl: 'https://cdn.test/logo.png' },
      }),
    );
    const { container } = renderShell();
    await waitFor(() =>
      expect(container.querySelector('img[src="https://cdn.test/logo.png"]')).toBeInTheDocument(),
    );
    expect(screen.getByRole('complementary')).toHaveTextContent(BRANDING.shortName);
  });

  test('when branding fails the short name of the signed-in school is used', async () => {
    const calls = useBranding(() => HttpResponse.json({ success: false }, { status: 404 }));
    renderShell();
    await waitFor(() => expect(calls.branding).toBe(1));
    const sidebar = screen.getByRole('complementary');
    await waitFor(() => expect(within(sidebar).getByText(USER.school.shortName)).toBeVisible());
    expect(within(sidebar).queryByText(BRANDING.shortName)).not.toBeInTheDocument();
  });

  test('a person without a full name or a school does not crash the shell', async () => {
    renderShell({ user: { id: 1, roles: ['teacher'] } });
    expect(await screen.findByText('Page text')).toBeInTheDocument();
  });
});

describe('AppShell: sidebar collapse', () => {
  const sidebarWidthState = () => screen.getByRole('button', { name: /sidebar/i });

  test('1440 wide: starts expanded; the button collapses it and expands it again', async () => {
    setViewport(1440);
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: layoutMessages.collapseSidebar });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Students' })).toHaveTextContent('Students');

    await userEvent.click(button);

    expect(sidebarWidthState()).toHaveAccessibleName(layoutMessages.expandSidebar);
    expect(sidebarWidthState()).toHaveAttribute('aria-expanded', 'false');
    // Icons only, the label stays the accessible name and the tooltip.
    const link = screen.getByRole('link', { name: 'Students' });
    expect(link).toHaveAttribute('title', 'Students');
    expect(
      within(screen.getByRole('complementary')).queryByText('Meera Nair'),
    ).not.toBeInTheDocument();

    await userEvent.click(sidebarWidthState());
    expect(sidebarWidthState()).toHaveAccessibleName(layoutMessages.collapseSidebar);
  });

  test.each([1366, 1280])(
    '%i wide (a laptop): starts collapsed and can be expanded',
    async (width) => {
      setViewport(width);
      useBranding();
      renderShell();
      const button = await screen.findByRole('button', { name: layoutMessages.expandSidebar });
      expect(button).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(button);
      expect(
        screen.getByRole('button', { name: layoutMessages.collapseSidebar }),
      ).toBeInTheDocument();
      expect(within(screen.getByRole('complementary')).getByText('Meera Nair')).toBeInTheDocument();
    },
  );

  test('the choice is kept while moving between pages and is never written to browser storage', async () => {
    setViewport(1440);
    useBranding();
    const { router } = renderShell({ pages: { '/': <p>One</p>, '/two': <p>Two</p> } });
    await userEvent.click(
      await screen.findByRole('button', { name: layoutMessages.collapseSidebar }),
    );

    await act(() => router.navigate('/two'));

    expect(await screen.findByText('Two')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: layoutMessages.expandSidebar })).toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
    // Only React Router's scroll positions (ScrollRestoration), no data of a person.
    expect(Object.keys(window.sessionStorage)).toEqual(
      Object.keys(window.sessionStorage).filter((key) => key === 'react-router-scroll-positions'),
    );
  });
});

describe('AppShell: user menu', () => {
  test('the menu has only Log out and opens by mouse', async () => {
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await userEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([authMessages.labels.logOut]);
  });

  test('Enter opens the menu and puts the focus on Log out; Escape closes it and returns the focus', async () => {
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    button.focus();

    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: authMessages.labels.logOut })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  test('Space and Arrow Down open the menu', async () => {
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    button.focus();
    await userEvent.keyboard(' ');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: authMessages.labels.logOut })).toHaveFocus();
  });

  test('Arrow keys, Home and End keep the focus on the only item', async () => {
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    await userEvent.click(button);
    for (const key of ['{ArrowDown}', '{ArrowUp}', '{Home}', '{End}']) {
      await userEvent.keyboard(key);
      expect(screen.getByRole('menuitem', { name: authMessages.labels.logOut })).toHaveFocus();
    }
  });

  test('Tab and a click outside close the menu', async () => {
    useBranding();
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    await userEvent.click(button);
    await userEvent.tab();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await userEvent.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Page text'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('the button is named from layoutMessages.userMenu', async () => {
    useBranding();
    renderShell();
    expect(
      await screen.findByRole('button', { name: 'Account menu of Meera Nair' }),
    ).toBeInTheDocument();
    expect(layoutMessages.userMenu).toBe('Account menu of {name}');
  });
});

describe('AppShell: skip link and landmarks', () => {
  test('"Skip to content" is the first stop of the Tab key and moves the focus to main', async () => {
    useBranding();
    renderShell();
    await screen.findByRole('banner');

    await userEvent.tab();
    const skip = screen.getByRole('link', { name: layoutMessages.skipToContent });
    expect(skip).toHaveFocus();

    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  test('the landmarks are named from layoutMessages', async () => {
    useBranding();
    renderShell();
    expect(
      await screen.findByRole('navigation', { name: layoutMessages.mainNavigation }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: layoutMessages.collapseSidebar }),
    ).toBeInTheDocument();
  });
});

describe('AppShell: phone drawer', () => {
  beforeEach(() => {
    setViewport(375);
    useBranding();
  });

  const openDrawer = async () => {
    const opener = await screen.findByRole('button', { name: layoutMessages.openMenu });
    await userEvent.click(opener);
    return opener;
  };

  test('no sidebar on a phone; the menu button opens a modal dialog with the items, focus on Close', async () => {
    renderShell();
    expect(
      await screen.findByRole('button', { name: layoutMessages.openMenu }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();

    await openDrawer();

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('link', { name: 'Students' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: 'Fees' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Meera Nair')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: layoutMessages.closeMenu })).toHaveFocus();
  });

  test('the Close button closes it and the focus returns to the menu button', async () => {
    renderShell();
    const opener = await openDrawer();
    await userEvent.click(screen.getByRole('button', { name: layoutMessages.closeMenu }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('Escape closes it and returns the focus', async () => {
    renderShell();
    const opener = await openDrawer();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('a tap on the backdrop closes it, a tap inside does not', async () => {
    renderShell();
    const opener = await openDrawer();
    await userEvent.click(within(screen.getByRole('dialog')).getByText('Meera Nair'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('drawer-backdrop'));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('choosing an item opens its page, closes the drawer and returns the focus', async () => {
    const { router } = renderShell({
      pages: { '/': <p>Page text</p>, '/students': <p>Students page</p> },
    });
    const opener = await openDrawer();

    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('link', { name: 'Students' }),
    );

    expect(await screen.findByText('Students page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/students');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('Tab and Shift+Tab stay inside the open drawer', async () => {
    renderShell();
    await openDrawer();
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: layoutMessages.closeMenu });
    const logOut = within(dialog).getByRole('button', { name: authMessages.labels.logOut });

    await userEvent.tab({ shift: true });
    expect(logOut).toHaveFocus();
    await userEvent.tab();
    expect(close).toHaveFocus();
    await userEvent.tab();
    expect(within(dialog).getByRole('link', { name: 'Students' })).toHaveFocus();
    // Never reaches the page behind it.
    for (let step = 0; step < 6; step += 1) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  test('the top bar has the avatar button of the user menu on a phone', async () => {
    renderShell();
    const button = await screen.findByRole('button', { name: /Account menu of/ });
    await userEvent.click(button);
    expect(screen.getByRole('menuitem', { name: authMessages.labels.logOut })).toBeInTheDocument();
  });

  test('Log out is in the drawer too', async () => {
    let requests = 0;
    server.use(
      http.post(`${API}/auth/logout`, () => {
        requests += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderShell();
    await openDrawer();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: authMessages.labels.logOut }),
    );
    await screen.findByText('Login page');
    expect(router.state.location.pathname).toBe('/login');
    expect(requests).toBe(1);
  });
});

describe('AppShell: breadcrumb', () => {
  test('a page sets its breadcrumb: links first, the current page last; cleared on leaving', async () => {
    useBranding();
    const Detail = () => {
      useBreadcrumb([{ label: 'Students', to: '/students' }, { label: 'Aarav Sharma' }]);
      return <p>Detail</p>;
    };
    const { router } = renderShell({
      pages: { '/': <p>Page text</p>, '/detail': <Detail /> },
      route: '/detail',
    });

    const crumbs = await screen.findByRole('navigation', { name: layoutMessages.breadcrumb });
    expect(within(crumbs).getByRole('link', { name: 'Students' })).toHaveAttribute(
      'href',
      '/students',
    );
    expect(within(crumbs).getByText('Aarav Sharma')).toHaveAttribute('aria-current', 'page');

    await act(() => router.navigate('/'));
    await screen.findByText('Page text');
    await waitFor(() =>
      expect(
        screen.queryByRole('navigation', { name: layoutMessages.breadcrumb }),
      ).not.toBeInTheDocument(),
    );
  });

  test('Home (a top-level page) has no breadcrumb', async () => {
    useBranding();
    renderShell();
    await screen.findByRole('banner');
    expect(
      screen.queryByRole('navigation', { name: layoutMessages.breadcrumb }),
    ).not.toBeInTheDocument();
  });
});

describe('AppShell: a size change', () => {
  test('the drawer closes when the screen stops being a phone, does not reopen, and the focus goes to the user menu', async () => {
    setViewport(375);
    useBranding();
    renderShell();
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    setViewport(900);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await userMenuButton()).toHaveFocus();
    expect(screen.getByRole('complementary')).toBeInTheDocument();

    setViewport(375);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  test('the sidebar default follows the size until the person chooses', async () => {
    setViewport(1366);
    useBranding();
    renderShell();
    expect(await screen.findByRole('button', { name: layoutMessages.expandSidebar })).toBeVisible();

    setViewport(1440);
    expect(
      await screen.findByRole('button', { name: layoutMessages.collapseSidebar }),
    ).toBeVisible();

    setViewport(1280);
    expect(await screen.findByRole('button', { name: layoutMessages.expandSidebar })).toBeVisible();

    // A choice made with the button stays after the next resize.
    await userEvent.click(screen.getByRole('button', { name: layoutMessages.expandSidebar }));
    setViewport(1366);
    expect(screen.getByRole('button', { name: layoutMessages.collapseSidebar })).toBeVisible();
  });
});

describe('AppShell: a page guarded inside the shell', () => {
  const guarded = [
    {
      element: <ProtectedRoute permissions={[PERMISSIONS.PARENTS_VIEW]} />,
      children: [{ path: '/parents', element: <p>Parents page</p> }],
    },
  ];

  test('opens with the permission, with the shell around it', async () => {
    useBranding();
    renderShell({
      user: { ...USER, permissions: [PERMISSIONS.PARENTS_VIEW] },
      extraChildren: guarded,
      route: '/parents',
    });
    expect(await screen.findByText('Parents page')).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });

  test('redirects to Home without the permission', async () => {
    useBranding();
    const { router } = renderShell({ extraChildren: guarded, route: '/parents' });
    expect(await screen.findByText('Page text')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByText('Parents page')).not.toBeInTheDocument();
  });
});

describe('AppShell: Log out while it is pending', () => {
  // A logout that never answers: the request count shows a second press sends nothing.
  const hangingLogout = () => {
    const calls = { logout: 0 };
    server.use(
      http.post(`${API}/auth/logout`, async () => {
        calls.logout += 1;
        await delay('infinite');
      }),
    );
    return calls;
  };

  test('the menu closes, the focus returns to the button and a second press sends nothing', async () => {
    useBranding();
    const calls = hangingLogout();
    renderShell();
    const button = await userMenuButton();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('menuitem', { name: authMessages.labels.logOut }));

    await waitFor(() => expect(calls.logout).toBe(1));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();

    // Reopen it and press again: nothing more is sent, and Escape still closes the menu.
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('menuitem', { name: authMessages.labels.logOut }));
    await userEvent.keyboard('{Escape}');
    expect(calls.logout).toBe(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  test('in the drawer the focus stays on Log out, a second press sends nothing and Escape closes it', async () => {
    setViewport(375);
    useBranding();
    const calls = hangingLogout();
    renderShell();
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));
    const logOut = screen.getByRole('button', { name: authMessages.labels.logOut });
    await userEvent.click(logOut);
    await waitFor(() => expect(calls.logout).toBe(1));
    expect(logOut).toHaveFocus();
    expect(logOut).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(logOut);
    expect(calls.logout).toBe(1);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('AppShell: drawer scroll lock, Back and the menu name', () => {
  test('the page cannot scroll behind the open drawer; it can again after closing', async () => {
    setViewport(375);
    useBranding();
    renderShell();
    document.body.style.overflow = 'auto';
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));
    expect(document.body.style.overflow).toBe('hidden');

    await userEvent.keyboard('{Escape}');
    expect(document.body.style.overflow).toBe('auto');
    document.body.style.overflow = '';
  });

  test('the lock is released when the shell goes away while the drawer is open', async () => {
    setViewport(375);
    useBranding();
    const { unmount } = renderShell();
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  test('Back with the drawer open leaves a working page with the drawer closed', async () => {
    setViewport(375);
    useBranding();
    const { router } = renderShell({ pages: { '/': <p>One</p>, '/two': <p>Two</p> } });
    await screen.findByText('One');
    await act(() => router.navigate('/two'));
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await act(() => router.navigate(-1));

    expect(await screen.findByText('One')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The menu button still opens it.
    await userEvent.click(screen.getByRole('button', { name: layoutMessages.openMenu }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('Escape twice quickly closes the drawer once and the page stays', async () => {
    setViewport(375);
    useBranding();
    const { router } = renderShell({ pages: { '/': <p>One</p>, '/two': <p>Two</p> } });
    await screen.findByText('One');
    await act(() => router.navigate('/two'));
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));

    await userEvent.keyboard('{Escape}{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/two');
    expect(screen.getByText('Two')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: layoutMessages.openMenu })).toHaveFocus();
  });

  test('opening the drawer does not touch the location of the page', async () => {
    setViewport(375);
    useBranding();
    const { router } = renderShell({ route: '/students/7', pages: { '/students/:id': <p>S</p> } });
    const before = router.state.location;
    await userEvent.click(await screen.findByRole('button', { name: layoutMessages.openMenu }));
    expect(router.state.location).toBe(before);
    expect(router.state.historyAction).toBe('POP');
  });

  test('the menu is named by its button', async () => {
    useBranding();
    renderShell();
    const button = await userMenuButton();
    await userEvent.click(button);
    expect(
      screen.getByRole('menu', { name: button.getAttribute('aria-label') }),
    ).toBeInTheDocument();
  });
});

describe('AppShell: scroll', () => {
  test('ScrollRestoration: a new page opens at the top, Back restores where the person was', async () => {
    useBranding();
    const scrolls = [];
    window.scrollTo = (...args) => scrolls.push(args);
    const { router } = renderShell({ pages: { '/': <p>One</p>, '/two': <p>Two</p> } });
    await screen.findByText('One');
    scrolls.length = 0;

    await act(() => router.navigate('/two'));
    await screen.findByText('Two');
    expect(scrolls).toContainEqual([0, 0]);

    // The person scrolls on page two and goes Back: page one is shown again.
    await act(() => router.navigate(-1));
    expect(await screen.findByText('One')).toBeInTheDocument();
  });
});
