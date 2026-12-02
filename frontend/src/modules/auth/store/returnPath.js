import { PUBLIC_AUTH_PAGES } from './session.js';

export const HOME_PAGE = '/';

// Control characters (tabs and newlines are dropped by browsers, so "/\t/x" would become "//x").
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const isSafePathname = (pathname) =>
  typeof pathname === 'string' &&
  pathname.startsWith('/') &&
  !pathname.startsWith('//') &&
  !pathname.includes('\\') &&
  !CONTROL_CHARS.test(pathname) &&
  !PUBLIC_AUTH_PAGES.includes(pathname);

const isSafeSearch = (search) =>
  search === undefined ||
  search === '' ||
  (typeof search === 'string' && search.startsWith('?') && !CONTROL_CHARS.test(search));

/**
 * The page to return to after sign-in (AUTH-006 review), kept in location.state.from by
 * ProtectedRoute and carried from /login to /login/verify. Only { pathname, search } of a path of
 * this app: it must start with "/" but not "//" (and has no backslash or control character), so
 * it can never send the person to another site (no open redirect); a public auth page is refused
 * too (no loop). -> { pathname, search } | null
 */
export const returnFromOf = (from) => {
  if (!from || typeof from !== 'object') return null;
  const { pathname, search } = from;
  if (!isSafePathname(pathname) || !isSafeSearch(search)) return null;
  return { pathname, search: search ?? '' };
};

/** The path to open after sign-in: the safe page asked for, or Home. */
export const returnPathOf = (from) => {
  const safe = returnFromOf(from);
  return safe ? `${safe.pathname}${safe.search}` : HOME_PAGE;
};
