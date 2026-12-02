import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { PLATFORM_LABEL, RESERVED_SLUGS, SLUG_PATTERN } from './portal.constants.js';
import { signInScopeOf } from './portal.scope.js';
import { findActiveSchoolBySlug } from './schools.repository.js';

// Which portal a request is for, from its host (DEC-002, AUTH-BR-29, docs/modules/auth/README.md
// "Common rules"):
//   <slug>.<APP_BASE_DOMAIN>  -> that school's portal (if the school exists and is active)
//   admin.<APP_BASE_DOMAIN>   -> the platform portal (super admin, no school)
//   <APP_BASE_DOMAIN>         -> DEFAULT_SCHOOL_SLUG, outside production only
//   anything else             -> no school (unknown, malformed, reserved, IP, other domain)
//
// The host is Express's req.host, so it follows the app's `trust proxy` setting (TRUST_PROXY,
// default off): with it off only the Host header counts and X-Forwarded-Host is ignored, so a
// client cannot pick another school's portal by adding a header. With it on, Express takes
// X-Forwarded-Host whenever the connecting peer is trusted, and uses its FIRST comma-separated
// value as sent: unlike req.ip / X-Forwarded-For it does not walk the hops, so the value a client
// put first wins if a proxy appends to the header. A proxy in front of the API must therefore
// OVERWRITE Host and X-Forwarded-Host with the host it received, never append
// (docs/ARCHITECTURE.md "Portal resolution"; pinned by a test in schools.routes.test.js).
// Links in messages (reset, invitation) are built from school.slug + APP_BASE_DOMAIN, never from
// req.host.

const NONE = Object.freeze({ kind: 'none' });

// "Greenfield.localhost:5173" -> "greenfield.localhost". IPv6 literals ("[::1]:5000") are kept
// with their brackets, so they never match a base domain.
const hostnameOf = (hostHeader) => {
  const host = String(hostHeader ?? '')
    .trim()
    .toLowerCase();
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.replace(/:\d*$/, '').replace(/\.$/, '');
};

const isSchoolSlug = (slug) => SLUG_PATTERN.test(slug) && !RESERVED_SLUGS.includes(slug);

/**
 * parsePortalHost(hostHeader, { baseDomain, defaultSlug, isProduction })
 * -> { kind: 'school', slug } | { kind: 'platform' } | { kind: 'none' }. No database access.
 */
export const parsePortalHost = (hostHeader, { baseDomain, defaultSlug, isProduction }) => {
  const host = hostnameOf(hostHeader);
  const base = String(baseDomain).toLowerCase();
  if (!host) return NONE;

  if (host === base) {
    if (isProduction || !defaultSlug || !isSchoolSlug(defaultSlug)) return NONE;
    return { kind: 'school', slug: defaultSlug };
  }

  const suffix = `.${base}`;
  if (!host.endsWith(suffix)) return NONE;
  const label = host.slice(0, -suffix.length);
  if (label === PLATFORM_LABEL) return { kind: 'platform' };
  if (label.includes('.') || !isSchoolSlug(label)) return NONE;
  return { kind: 'school', slug: label };
};

/**
 * createPortalResolver(options) -> Express middleware that sets
 *   req.portal = { kind: 'school', school } | { kind: 'platform', school: null }
 *              | { kind: 'none', school: null }
 * `school` is the active School row (plain object). An unknown or inactive school is 'none'.
 * It never refuses the request itself: each route decides (branding answers 404 SCHOOL_NOT_FOUND).
 */
export const createPortalResolver = ({
  baseDomain = env.APP_BASE_DOMAIN,
  defaultSlug = env.DEFAULT_SCHOOL_SLUG,
  isProduction = env.isProduction,
  findSchoolBySlug = findActiveSchoolBySlug,
} = {}) =>
  async function resolvePortal(req, _res, next) {
    const parsed = parsePortalHost(req.host, { baseDomain, defaultSlug, isProduction });
    if (parsed.kind === 'platform') {
      req.portal = { kind: 'platform', school: null };
    } else if (parsed.kind === 'school') {
      const school = await findSchoolBySlug(parsed.slug);
      req.portal = school ? { kind: 'school', school } : { kind: 'none', school: null };
    } else {
      req.portal = { kind: 'none', school: null };
    }
    next();
  };

// The app's resolver, configured from backend/.env.
export const resolvePortal = createPortalResolver();

/**
 * After resolvePortal: lets the request through only on a school portal (an active school from the
 * host); anything else (unknown, inactive, platform, no host) -> 404 SCHOOL_NOT_FOUND.
 */
export const requireSchoolPortal = (req, _res, next) => {
  if (req.portal?.kind !== 'school' || !req.portal.school) throw new AppError('SCHOOL_NOT_FOUND');
  next();
};

/**
 * After resolvePortal (AUTH-009): lets the request through on a school portal OR the platform
 * portal (admin.<APP_BASE_DOMAIN>, the super admin). Used by the sign-in routes: login, two-step
 * verify and resend, refresh, logout and /me. Forgot, reset, invitation and branding stay behind
 * requireSchoolPortal. Anything else (unknown, inactive, no host) -> 404 SCHOOL_NOT_FOUND.
 */
export const requireSignInPortal = (req, _res, next) => {
  signInScopeOf(req.portal); // throws 404 SCHOOL_NOT_FOUND for any other host
  next();
};
