# AUTH-006: Protect routes by role and permission, and return /me

- **Status:** done (2026-12-02)
- **Module:** auth
- **Blocked by:** AUTH-005
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-32..35), §Interfaces (middleware contract); db.md permission matrix
- **Figma:** none

## What to build

Every later module protects its API with `authenticate`, `authorize(...roles)` and `requirePermission(...permissions)`, and the frontend knows who is signed in, at which school, with which roles and permissions, through `GET /api/auth/me`. The school always comes from the token, never the request. The frontend hides pages a role may not use; the API is the real check.

## Acceptance criteria

- [x] `authenticate` refuses a missing, malformed or expired access token with 401 and sets `req.user` (id, schoolId, roles) otherwise.
- [x] `authorize(...roles)` returns 403 `FORBIDDEN` when the account holds none of the roles.
- [x] `requirePermission(...permissions)` loads the account's permissions from the database and returns 403 unless it holds every listed one.
- [x] Permissions: for each seeded role, one allowed and one refused permission are tested against the seeded matrix.
- [x] A token whose school does not match the host's school is refused.
- [x] `GET /api/auth/me` returns the contract's `Me` shape (account, school, roles, permissions); never the password hash or tokens.
- [x] Frontend: `ProtectedRoute` sends a signed-out person to /login and hides routes by role; tests use RTL.
- [x] Tests: middleware unit tests; supertest; RTL.

## Out of scope

- Per-module permission checks and teacher/parent record filtering (each module's services).

## Verification

### Backend (developer, 2026-12-02)

- Developer decision (2026-12-02): `authenticate` also checks the sign-in session. The access token carries `sid` (`sign_in_sessions.id`) from every issue point (login and two-step verify: signed inside the sign-in transaction right after the session insert, `writeSignIn` → `onSessionCreated`; refresh: the session's own id). `authenticate` reads the session, the account and its roles in ONE lock-free statement by primary key (`findSessionForAccess`) and refuses with 401 `UNAUTHORIZED` a missing/malformed/expired token, a token without `sid`, an unknown, foreign, revoked or ended session, another school's token on this host, an unknown host, the platform portal (until AUTH-009; superseded by AUTH-009: `authenticate` stays school-only by default, `authenticateAnyPortal` admits a super admin token on the platform host, used by `/me`), a disabled account and an account without a staff role. Logout and refresh token reuse therefore take effect on the next request.
- Roles: `req.user.roles` come fresh from the database in that same statement (not from the token), so `authorize` sees a role change at once. `requirePermission` reads `role_permissions` for those roles once per request (`req.user.permissions`) and needs every listed code; unknown codes in `authorize`/`requirePermission` throw when the route is built.
- Disabled account: 401, decided by the README (AUTH-BR-06 cannot log in; AUTH-BR-22 disabling revokes every session; AUTH-BR-23), checked directly too.
- `GET /api/auth/me`: `resolvePortal` → `authenticate` → `Me` (no `authLimiter`).
- Tests: AUTH-TC-300..311 in [TEST-CASES.md](../TEST-CASES.md) (40 unit tests in `backend/src/middlewares/__tests__/authenticate.test.js`, 43 supertest tests in `backend/src/modules/auth/__tests__/authorization.routes.test.js`, `sid` checks in `jwt.test.js`, `twoStep.routes.test.js`, `auth.service.test.js`, `session.service.test.js`). AUTH-TC-060 and SETUP-TC-015..018 (token-only checks) replaced. `npm test -w backend`: 25 suites, 541 tests pass.
- Contract updated: README "Common rules" (token payload `sid`), endpoints table (`/me`), "Authorization contract for other modules".
- Frontend criterion (`ProtectedRoute`, RTL) is the frontend pass.

### Review fixes (backend) (developer, 2026-12-02)

- `/me` is `resolvePortal` → `requireSchoolPortal` → `authenticate`: an unknown, inactive or platform host is 404 `SCHOOL_NOT_FOUND` like every auth route (no pointless refresh). Other modules' routes with `authenticate` alone still answer 401 there (AUTH-TC-324).
- No answer without an access token: `writeSignIn` refuses (before any write) when `onSessionCreated` is missing, and `signIn` / `verifyTwoStep` check the token was set (`assertAccessToken`) (AUTH-TC-325).
- `verifyAccessToken` requires a numeric `exp`; the `Bearer` scheme is case-insensitive; a string `schoolId` is refused (AUTH-TC-326).
- `getMe` tested for an account deleted (or moved) after `authenticate` (AUTH-TC-327); the seeded-matrix test asserts the codes exist and sorts a copy.
- Not done (optional item 5): folding the account columns into `findSessionForAccess`. It would carry name, email and mobile on every request's `req.user` for one saved PK read on `/me` only.
- Docs: README (`/me` 404, token checks), db.md (`password_changed_at` note, the per-request read in "Rules for services"), setup TEST-CASES (SETUP-TC-020, 033..035, totals), TEST-CASES AUTH-TC-324..327. `npm test -w backend`: 25 suites, 556 tests pass; `npm run check` passes.

### Frontend (ui-implementer, 2026-12-02)

- No Figma frame and no new copy. `frontend/src/components/routing/ProtectedRoute.jsx`: `roles` (any one is enough) and/or `permissions` (every one needed), codes from `@real-estate/shared` `ROLE_CODES` / `PERMISSIONS` (an unknown code throws `TypeError`); reads `user.roles` / `user.permissions` of the auth slice (the `Me` from login, two-step verify and refresh). Developer decisions (2026-12-02): signed out -> `/login` (replace, the page asked for in `location.state.from`); signed in without the role or a permission -> Home, no message. Works as a layout route (`<Outlet />`) or wrapping children.
- Waits for the startup restore: new `auth.restoring` flag (`sessionRestoreStarted` / `sessionRestoreSettled`), set by `restoreSession` while its refresh (or pending-logout retry) runs and always cleared in `finally`; while it is set and no token is held, nothing is shown. main.jsx already renders only after the restore, so this is a second guard for any render during a restore.
- Home (`/`) is protected in `app/routes.jsx` (any signed-in person; the API refuses non-staff accounts). No `getMe` endpoint added: the roles and permissions already come with every token (login, two-step, refresh).
- Tests: AUTH-TC-312..320 in [TEST-CASES.md](../TEST-CASES.md): `ProtectedRoute.test.jsx` 3 -> 14 RTL/MSW tests, 4 in `session.test.js`; `Home.logout.test.jsx` and `pages.test.jsx` adjusted for the protected Home (AUTH-TC-274, 276, SETUP-TC-024 changed). `npm test -w frontend`: 11 suites, 173 tests pass (was 158).

### E2E (ui-implementer, 2026-12-02)

- `e2e/tests/auth/protectedRoute.spec.js` (2 tests): signed out, `/` ends on /login (startup refresh 401, Home never shown, the redirect replaces `/`); a kept session reloaded on `/` stays on Home and never passes /login (new fixture account `E2E_STAFF_PROTECTED`, teacher, in `e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs`). After a logout, `/` ends on /login: the two logout tests of `session.spec.js` (AUTH-TC-280, 298 changed); the smoke test now expects /login for a signed-out `/` (SETUP-TC-036 changed). AUTH-TC-321..323.
- Role and permission gating is covered by RTL only: no product page is gated by a role or permission yet, and no test-only route was added to the app.
- Runs: the AUTH-006 specs (`protectedRoute`, `session`, `smoke`) once: 9/9 pass; then the full suite twice in a row: 49/49 and 49/49 pass. Servers started by Playwright were stopped (ports 5110/5274 free).

### Review fixes (frontend/e2e) (ui-implementer, 2026-12-02)

- Fix 1, a failed startup restore no longer sends a kept session to /login (developer rule 2026-12-02: only 401 `SESSION_EXPIRED` signs out). `restoreSession` (`store/session.js`) tries the refresh; any other failure (429, 5xx, 404 `SCHOOL_NOT_FOUND`, network, timeout) is retried after 1, 2, 4 and 8 s (`RESTORE_RETRY_DELAYS_MS`). A retry stops if a token arrived or the status changed (a sign-in or a logout). The pending-logout retry is never repeated. main.jsx still renders after the first attempt, so the retries run while the app is shown. The state is `auth.restoreStatus`: 'pending' while trying, so `ProtectedRoute` shows nothing (no redirect, no text); 'idle' once restored, signed out or skipped; 'failed' when every retry failed, so `ProtectedRoute` opens /login with `state.restoreFailed`. On /login, `useRestoreAfterFailedStart` (`modules/auth/hooks/`) sends one refresh when that flag is set, and again on each reload, because the history state survives a reload. Log in is disabled while that refresh runs, so a sign-in cannot race a refresh whose 401 would sign the new session out. 200 opens the page asked for; 401 drops the flag (a reload asks no more); another failure keeps the flag. No "retrying" text is shown: none is designed and there is no shared message, so nothing was added. If one is wanted, it needs copy from the developer.
- Fix 2, back to the page asked for: `ProtectedRoute` keeps `state.from = { pathname, search }` only. Login opens it after `signed_in`, and passes it to /login/verify on `two_step_required`. The two-step page opens it after Verify, and keeps it when it sends the person back to /login. The check is `store/returnPath.js` (`returnFromOf` / `returnPathOf`): the path must start with `/`, must not start with `//`, and must have no backslash and no control character; the search must be empty or start with `?`; the public auth pages are refused (no loop). Anything else goes to Home, so there is no open redirect.
- Fix 3, `restoring` flag: replaced by `restoreStatus`. It now matters, because the retries run after main.jsx renders, so it stays. Its comments say why.
- Assumptions: after the retries give up, /login is shown (not an endless empty page; the checklist says rendering is never blocked forever). The total wait before /login is about 15 s plus the bounded request times. A 404 `SCHOOL_NOT_FOUND` on refresh is retried like the other failures; Login then shows its school-not-found page from branding.
- Notes for CONTEXT.md: the startup restore retries non-`SESSION_EXPIRED` failures (1/2/4/8 s; `auth.restoreStatus` pending/idle/failed); `ProtectedRoute` waits while it is pending; /login retries once on `state.restoreFailed`. The page asked for travels in `state.from` (`{ pathname, search }`, checked by `returnPathOf`) through /login and /login/verify. E2E accounts `E2E_STAFF_PROTECTED`, `E2E_STAFF_RESTORE_RETRY` and `E2E_STAFF_RESTORE_GIVE_UP` were added.
- Tests: AUTH-TC-328..335 in [TEST-CASES.md](../TEST-CASES.md), with 312, 317 and 318 changed. `npm test -w frontend`: 13 suites, 214 tests pass (was 173). E2E: 2 new tests in `e2e/tests/auth/protectedRoute.spec.js`, with 2 new fixture accounts.
- Runs: the AUTH-006 specs (`protectedRoute`, `session`, `smoke`) once: 11/11 pass. Then the full suite twice in a row: pass: specs 11/11; full suite 51/51 twice (2026-12-02). The servers Playwright started were stopped.
