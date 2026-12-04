# STU-001: Show the sidebar, top bar and user menu on signed-in pages

- **Status:** done (2026-12-04)
- **Module:** students
- **Blocked by:** None (can start immediately)
- **Cites:** docs/modules/students/figma.md §App shell; STU-Q-007; AUTH-Q-003
- **Figma:** Nav / Sidebar (216:834), Top bar (217:621), User menu (235:2031), Drawer (218:707), Breadcrumb (217:561), Avatar (246:2084), Dropdown menu (213:78), Button / Ghost-Icon (212:464)

## What to build

Every signed-in school page has the sidebar with the school’s logo and name, and a top bar with the breadcrumb and the signed-in person. The person sees only the modules they may open. On a laptop the sidebar can be collapsed, and on a phone it is a drawer. "Log out" moves from Home into the user menu. The parents module uses the same shell.

## Acceptance criteria

- [x] Home is inside the shell. Sign-in and two-step pages are not.
- [x] A sidebar item shows only when its page exists and the person has its permission: Students with `students.view`. Until the list exists (STU-005) no Students item is shown. A module adds its item with one entry in one list, and this is documented for the parents module.
- [x] The top bar shows the name, role and school, "Principal · Greenfield International School". With several roles it shows the first in the order of `ROLE_CODES`.
- [x] The sidebar is 240 wide, or 72 collapsed, and starts collapsed on laptops. On a phone the drawer opens and closes by button, Escape, the backdrop and choosing an item, and returns the focus.
- [x] The user menu has only "Log out" (STU-Q-007) and works by keyboard. Logging out behaves as before, also when the connection fails.
- [x] Global search, notifications and links to modules that do not exist are not shown.
- [x] Screen-reader names come from `layoutMessages`; "Skip to content" is the first stop of the Tab key.
- [x] The auth tests that used the Home button use the menu: `Home.logout.test.jsx` and the e2e specs `journeys`, `protectedRoute` and `session`. No check in them is removed.
- [x] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [x] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- My profile, Settings and Switch school (not designed for this step).
- The Students item and its pages (STU-005).

## Verification

- Tests: STU-TC-135 to 149 in [TEST-CASES.md](../TEST-CASES.md): 279 frontend tests and 96 e2e tests pass.
- Screenshots next to the Figma frames: `docs/execution/students/screenshots/STU-001/`.
- Reviewed: 12 findings and 7 smaller ones fixed (long names, the phone menu after turning the phone, hover colours, focus ring, protection of pages of other modules).
- For other modules: a sidebar item is one entry in `frontend/src/components/layout/navItems.js`; a page goes into the children of the one AppShell route in `frontend/src/app/routes.jsx`, behind its own `ProtectedRoute`; a page sets its breadcrumb with `useBreadcrumb`.
- Decided here, not drawn in Figma: the top bar stays in view while scrolling; below 768 px the phone menu replaces the sidebar, and its button uses the sidebar icon because Figma has no menu icon.
