import { authMessages, formatMessage, layoutMessages } from '@real-estate/shared';

// The app shell of every signed-in page (STU-001): sidebar, top bar with the user menu, drawer on a
// phone. Locators by role and by the shared texts.
export class AppShellPage {
  constructor(page) {
    this.page = page;
    this.sidebar = page.getByRole('complementary');
    this.topBar = page.getByRole('banner');
    this.main = page.getByRole('main');
    this.nav = page.getByRole('navigation', { name: layoutMessages.mainNavigation });
    this.skipLink = page.getByRole('link', { name: layoutMessages.skipToContent });
    // The accessible name is "Account menu of <name>": matched by its fixed start.
    this.userMenuButton = page.getByRole('button', {
      name: formatMessage(layoutMessages.userMenu, { name: '' }).trim(),
    });
    this.logOutItem = page.getByRole('menuitem', { name: authMessages.labels.logOut });
    this.collapseButton = page.getByRole('button', { name: layoutMessages.collapseSidebar });
    this.expandButton = page.getByRole('button', { name: layoutMessages.expandSidebar });
    this.openMenuButton = page.getByRole('button', { name: layoutMessages.openMenu });
    this.drawer = page.getByRole('dialog');
  }

  /** Opens the user menu and presses Log out. */
  async logOut() {
    await this.userMenuButton.click();
    await this.logOutItem.click();
  }

  /** True when the page does not scroll sideways. */
  hasNoHorizontalScroll() {
    return this.page.evaluate(
      // eslint-disable-next-line no-undef
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
  }
}
