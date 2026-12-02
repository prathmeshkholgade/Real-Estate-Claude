# AUTH-009: Sign in the super admin on the platform portal (backend)

- **Status:** done (2026-12-02; backend; frontend pending Figma AUTH-Q-004)
- **Module:** auth
- **Blocked by:** AUTH-004
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-01, 05, 08..18), §Interfaces; DEC-002; AUTH-Q-004
- **Figma:** none yet (platform portal not designed, AUTH-Q-004)

## What to build

On `admin.<domain>` the super admin logs in with email and password through the same credential-verification step as school accounts (AUTH-002), always followed by the SMS code (AUTH-004). School accounts are refused there, and the super admin cannot sign in on a school portal. Lockout applies exactly as for school accounts.

**Frontend: pending Figma approval (AUTH-Q-004).** No platform portal screen is built and no design is invented.

## Acceptance criteria

- [x] On the platform host the lookup uses only super admin accounts (no school); a school account with the right password gets 401 `INVALID_CREDENTIALS`.
- [x] The super admin always gets `two_step_required`, and the right code signs them in with `schoolId` null.
- [x] Lockout: 5 wrong passwords lock the super admin account (423), tested.
- [x] A super admin without a mobile gets 403 `NO_MOBILE`.
- [x] Refresh and /me work for the super admin on the platform host.
- [x] Tests: supertest for every case.

## Out of scope

- The platform portal screen (pending Figma, AUTH-Q-004). Super admin features beyond sign-in.

## Verification

### Backend (2026-12-02)

- Guard `requireSignInPortal` (`portal.middleware.js`) on login, two-step verify/resend, refresh, logout and `/me`; forgot, reset, invitation and branding keep `requireSchoolPortal`. `portal.scope.js` (`signInScopeOf`, `mayUsePortal`, `mayPassTwoStep`, `belongsToPortal`) keeps every account on its own portal in `auth.service.js`, `twoStep.service.js`, `session.service.js` and `middlewares/authenticate.js`. Platform lockout time zone `PLATFORM_TIME_ZONE = 'Asia/Kolkata'` (`portal.constants.js`, developer 2026-12-02). Shared: new message `authMessages.sms.twoStepCodePlatform` (assumed wording). No migration change: `trg_auth_events_same_school` already accepts `school_id` NULL for a super admin (`<=>`), proven by the events of AUTH-TC-363..366.
- Behaviour on `admin.<APP_BASE_DOMAIN>`: login: super admin → `two_step_required` (always), school accounts → 401 `INVALID_CREDENTIALS`, disabled → 403 `ACCOUNT_DISABLED`, no mobile → 403 `NO_MOBILE`, no `super_admin` role → 401 (assumed), 5 wrong → 423 with the unlock time in Asia/Kolkata; verify → `signed_in`, `schoolId` null, `school` null; resend → platform SMS; refresh/logout → work for the super admin, a school cookie gets 401 `SESSION_EXPIRED` / 204 without revoking; `/me` → `Me` with `school: null`, a school token 401. On a school host the super admin's login stays 401, and its challenge, cookie and token are refused (ENDED / SESSION_EXPIRED / UNAUTHORIZED).
- Tests: AUTH-TC-363..371 (`platform.routes.test.js` 31 supertest tests at the first pass on `_test`; unit tests in `auth.service.test.js`, `session.service.test.js`, `twoStep.service.test.js`, `authenticate.test.js`); AUTH-TC-120, 123, 157, 201, 243, 257, 302, 324 changed. `npm test -w backend`: 30 suites, 714 tests pass. `NO_MOBILE` is proven by a unit test only: the DB refuses a platform account without a mobile (`chk_users_platform_identity`).
- Open item: super admin forgot/reset is not in scope (developer 2026-12-02): later.

### Review fixes (backend, 2026-12-02)

1. Safe default: `authenticate` is school-only again; `createAuthenticate({ portals })` with `authenticateAnyPortal` (`['school', 'platform']`) opt-in per route, used only by `GET /api/auth/me`; new `requireSchoolUser` (403 for a super admin) for any-portal routes that serve school data. `authorize()` with no roles on an any-portal route admits the super admin (documented, tested).
2. One source: `portalScopeOf` / `signInScopeOf` (`portal.scope.js`) feed `requireSignInPortal`, the services and `authenticate`.
3. A platform account without `super_admin` (active or disabled) is refused inside `verifyCredentials` before any lockout reset and before the disabled check: the same 401 `INVALID_CREDENTIALS`, and its right password COUNTS as a wrong password (`login_failed`, can lock). Assumption recorded in README AUTH-BR-05.
4. The no-mobile insert asserts `chk_users_platform_identity`.
5. New tests: lock counters stay on their portal both ways, unknown email on the platform (the same 401; one account-less `login_failed` with school NULL is recorded, as for every unknown identifier, AUTH-BR-04), super admin disabled between the password step and verify → ENDED.
6. `readToken` refuses a token without the `schoolId` claim; README AUTH-BR-05/10 and the authorization contract updated; ARCHITECTURE notes same-site subdomain cookies; "superseded by AUTH-009" notes in AUTH-003/005/006.
- Tests: AUTH-TC-372..375 added, 363/369/371 changed; `npm test -w backend`: 30 suites, 730 tests pass.

### Frontend: pending Figma (AUTH-Q-004)

No platform portal screen and no e2e; no design is invented.
