/**
 * The sidebar's items: ONE ENTRY PER MODULE, in the order shown. A module adds its entry here, in
 * the same change that adds its first page and route. Example:
 *   { label: 'Students', icon: studentsIcon, path: '/students',
 *     permission: PERMISSIONS.STUDENTS_VIEW },
 * - label: the text (the tooltip and the accessible name when the sidebar is collapsed).
 * - icon: an SVG file imported from assets/ (painted in the text colour, ui/Icon).
 * - path: the page the item opens; it stays active on every page below that path.
 * - permission: a code from PERMISSIONS in @real-estate/shared. The item shows only to a person who
 *   holds it; an entry without one is never shown.
 */
export const NAV_ITEMS = [
  // One entry per line, in the order of the sidebar. The comment lines below are slots: add your
  // entry right under your own slot line and leave the other slot lines unchanged, so two branches
  // that each add a line do not conflict. A new module adds its own slot line above the last one.
  // students:
  // parents:
  // (end of the list)
];

/** The items a person may open: the entries whose permission they hold. */
export const visibleNavItems = (items, permissions) =>
  items.filter((item) => Boolean(item.permission) && (permissions ?? []).includes(item.permission));
