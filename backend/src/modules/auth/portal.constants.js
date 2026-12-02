// School slug rules of the portal host (DEC-002), shared by the portal resolver
// (portal.middleware.js) and the env config (config/env.js, DEFAULT_SCHOOL_SLUG). Same rule as the
// DB CHECKs chk_schools_slug_format and chk_schools_slug_reserved (migration
// 20261130120000-create-auth-schema.cjs). No imports: config/env.js loads this before anything else.

export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

// admin.<APP_BASE_DOMAIN> is the platform portal, not a school.
export const PLATFORM_LABEL = 'admin';

// Host labels that are never a school.
export const RESERVED_SLUGS = Object.freeze([PLATFORM_LABEL, 'www', 'api']);

// The time zone of times shown on the platform portal (no school), for example the unlock time of
// a locked super admin (developer, 2026-12-02, AUTH-009).
export const PLATFORM_TIME_ZONE = 'Asia/Kolkata';
