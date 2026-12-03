# auth: context pack for agents

Read this first; open the full docs only for the detail you need. Updated after every ticket (last: 2026-12-03, all tickets done).

## Boundaries
- Folder `real-estate-claude-auth`, branch `feature/auth` only. Agents never commit or push (the lead does). No sub-agents, no worktrees.
- DB writes only on `real_estate_claude_auth_test` (Jest and the e2e global setup do this). Never read, print or edit `backend/.env`.
- No migration change without the developer (stop and report). No `shared/` schema change without reporting it. No invented UI copy: every message comes from `@real-estate/shared`.
- An undecided business rule, contract or permission: stop and report the question.

## Where things are
| Area | Path | Notes |
| ---- | ---- | ----- |
| Spec, rules, contract | `docs/modules/auth/README.md` (AUTH-BR-01..38, "Interfaces") | The contract is binding |
| DB | `docs/modules/auth/db.md` ("Rules for services", "Notes for stage 4"), migration `backend/src/migrations/20261130120000-create-auth-schema.cjs` | 12 tables, CHECKs, 9 triggers |
| Figma | `docs/modules/auth/figma.md` | file key `xDYOVupqR2rj80pAQUKnfS`; AD-LOG-01 (Login), AD-LOG-02 (Two-step) |
| Shared | `shared/src/schemas/auth.schema.js`, `messages/auth.messages.js` (`alerts`, `errors`), `errors/codes.js`, `constants/auth.js` (`ROLE_CODES`, `TWO_STEP_ROLE_CODES`, `AUTH_RULES`, event types), `limits.js`, `validation/joi.js`, `messages/format.js` (`formatMessage`) | One Joi instance |
| Backend auth | `backend/src/modules/auth/`: `auth.routes/controller/service/repository.js`, `credentials.service.js` (`verifyCredentials`: the ONLY password check, holds lockout), `signIn.service.js` (`buildMe`, `maskMobile`, `prepareSignIn`, `signIn`), `twoStep.service.js` / `twoStep.repository.js` (start, verify, resend), `session.service.js` / `session.repository.js` (refresh, logout), `passwordLink.service.js` / `passwordLink.repository.js` (reusable `setPasswordFromLink`, `newLinkToken`, `buildSchoolLink`), `passwordReset.service.js` (forgot, reset), `invitation.service.js` (`createInvitation` internal, `acceptInvitation`), `auth.testOutbox.js` + `testHooks.routes.js` (test-only code hook), `portal.middleware.js` (`resolvePortal`, `requireSchoolPortal`), `portal.constants.js`, `schools.*` (branding), `auth.senders.js` (log-only SMS/email), `auth.dbErrors.js` (`mapAuthDbError`) | Flat layout, layering routes → controller → service → repository |
| Backend shared | `middlewares/` (`validate`, `authenticate`, `rateLimiter` `authLimiter`/`createRateLimiter`, `errorHandler`), `utils/` (`jwt.js`, `cookies.js`, `password.js`, `time.js` `formatClockTime`, `logger.js` `serializeError`, `AppError`) | |
| Frontend | `frontend/src/modules/auth/` (`api/authApi.js`, `store/authSlice.js` (credentials + pending challenge, memory only), `pages/Login/`, `pages/TwoStepVerification/` (`/login/verify`), `store/session.js` (`restoreSession`, `watchSessionEnd`), `store/pendingLogout.js`, `hooks/useLogout.js`, `components/SchoolBrand/`), `components/ui/` (AuthLayout/AuthCard, BrandLogo, TextInput, PasswordInput, Checkbox, Primary/TertiaryButton, Alert), `services/api/baseApi.js` (refresh only for token-sent requests; `NO_REFRESH_PATHS`), `styles/tokens.css` | Token and user only in Redux memory |
| E2E | `e2e/global-setup.js`, `e2e/fixtures/` (`portal.js`, `reset-greenfield-activity.cjs` resets every fixture school, `seeders/`), `e2e/pages/auth/LoginPage.page.js`, `e2e/tests/auth/*.spec.js` (+ `-snapshots`) | API webServer never reused |
| Tracking | `docs/execution/auth/` board `README.md`, `STATUS.md`, `TEST-CASES.md` (last row AUTH-TC-404), `tickets/`, `screenshots/` | |

## Conventions
- Routes: `authLimiter` → `resolvePortal` → `requireSchoolPortal` (or platform check) → `validate({ body })` → controller. The school comes from the host, never the body.
- Errors: `throw new AppError(CODE, { message?, fields?, details? })`; filled messages via `formatMessage`; DB errors via `mapAuthDbError`.
- Transactions: **lock the `users` row first** (`SELECT … FOR UPDATE` or `UPDATE users` first), then inserts (sessions, tokens, challenges, events). This prevents the FK shared-lock deadlock (AUTH-TC-145).
- Security events: `auth_events` with school, user when known, IP (`req.ip`), user agent; never passwords, codes, tokens or the typed identifier.
- SMS codes and links go only to the server log outside production (log senders); production refuses to start with them.
- Tests: test-first; Jest integration tests create their own `tc-` schools and accounts and clean up; never rely on Greenfield in Jest. Inject clocks and settings (`now`, `lockSettings`) instead of waiting.
- Frontend: react-hook-form + `joiResolver(schema, VALIDATION_OPTIONS)`; `applyServerErrors` for 422 fields (unmatched fields go to the alert); alerts show `error.message` unchanged; focus the first errored field after submit settles.

## Decisions and assumptions so far
- Branding route `GET /api/schools/current/branding`; `logoUrl` is null until uploads are served; school colour not applied (Figma fixed navy).
- `TRUST_PROXY` off by default; a proxy must overwrite Host/X-Forwarded-Host. `DEFAULT_SCHOOL_SLUG` only outside production.
- Login (AUTH-002): same 401 for unknown/wrong/no-password/other school/super admin; refusals (disabled, not staff, no mobile) only after the right password; dummy bcrypt for unknown accounts; roles loaded after the password matches. Admin roles stop at `two_step_required` (no session, no token) until AUTH-004 fills `challengeToken`, `codeExpiresAt`, `resendAvailableAt`, `triesLeft`.
- Lockout (AUTH-003): inside `verifyCredentials`; 5th wrong → 423 with `details { unlockAt, unlockTime, lockMinutes, threshold }`; unlock time in the school's zone rounded up to the minute; no bcrypt during the lock; disabled and password-less accounts lock too; platform portal time in UTC until AUTH-009; invalid/missing school zone falls back to UTC; settings bounded (threshold 1–20, minutes 1–1440); unknown identifiers run the same transaction shape as wrong passwords (timing); right password with nothing to reset skips the lock transaction. Frontend unlocks after `unlockAt` measured against the response `Date` header (fallback `lockMinutes`), or when the normalized identifier changes; Enter is blocked and focus goes to the identifier while locked.
- Two-step (AUTH-004): challenge token SHA-256, code HMAC (`TWO_STEP_CODE_SECRET`), timing-safe compare; new login supersedes the pending attempt (plain read after the users-row lock, update by id: avoids the gap-lock deadlock; retry once on 1213); a 6th resend ends the attempt (`resend_limit`); verify prepares tokens first and writes attempt `passed` + session in one transaction; SMS sent inside the transaction (failure leaves nothing). Developer decisions 2026-12-02: no per-account code-guessing limit (accepted risk), a lock after the password step does not block the right code (`LOCK_ENDS_TWO_STEP` switch), "1 minutes" title left.
- Test hook: `GET /api/test/two-step/latest-code/:mobile` only with `NODE_ENV=test` AND `ENABLE_TEST_HOOKS=true`, loopback only; a test process refuses a real `APP_BASE_DOMAIN`.
- Sessions (AUTH-005): refresh rotates one-time tokens (second use = reuse → session revoked, event always recorded); logout revokes only that session, 204 idempotent; a login with an older cookie of the same account revokes that session. Frontend: refresh/logout under the `auth-refresh` Web Lock (needs HTTPS outside localhost), 10 s bounds, startup restore (skipped on /login pages), sign-out ONLY on 401 `SESSION_EXPIRED`, `auth.pendingLogout` flag retries a failed logout on next start. Developer decisions: shared per-IP limiter for refresh/logout and login (accepted risk), no grace window (accepted risk), "Log out" label `authMessages.labels.logOut` on Home + `success.loggedOut` notice.
- Authorization (AUTH-006, developer 2026-12-02): the access token carries `sid` (sign-in session id) from login, two-step verify and refresh; `signAccessToken` refuses to sign without it. `authenticate` (resolves the portal itself if needed) reads session + account + roles in one PK statement and answers 401 `UNAUTHORIZED` for a bad token, no `sid`, revoked/ended/foreign session, another school's token, non-school host, disabled account or no staff role. `req.user = { id, schoolId, roles, sessionId }`, roles fresh from the DB (token roles ignored). `requirePermission` reads `role_permissions` once per request (`req.user.permissions`); unknown codes throw at route build. Frontend: a signed-in person on a page their role may not use goes to Home.
- Authorization (AUTH-006): access token `{ sub, schoolId, roles, sid }` (HS256, `exp` required); `authenticate` (case-insensitive Bearer) reads session + account + roles in one lock-free PK statement (`findSessionForAccess`), 401 `UNAUTHORIZED` for revoked/ended sessions, other-school tokens, disabled or non-staff accounts; roles come from the DB, not the token; `authorize(...roles)` any-of, `requirePermission(...codes)` every-of, unknown codes throw at route build; `/me` behind `requireSchoolPortal`. Frontend `ProtectedRoute` (`roles`/`permissions` props; signed out → /login with `state.from` {pathname, search} validated by `returnPath.js`; no access → Home); `restoreStatus` pending/idle/failed with retries 1/2/4/8 s on non-401 restore failures, then /login with `restoreFailed` which retries a refresh. Developer decisions 2026-12-02: session check per request; no-access → Home.
- Platform (AUTH-009): `portal.scope.js` (`portalScopeOf`, `signInScopeOf`) is the one portal rule; `requireSignInPortal` on login, two-step, refresh, logout, `/me`; forgot/reset/invitation/branding stay `requireSchoolPortal`. `authenticate` is school-only by default; `authenticateAnyPortal` opt-in (only `/me`); `requireSchoolUser` (403 when `schoolId` null) for school-data routes. Platform accounts without `super_admin` count as a wrong password. Platform unlock time Asia/Kolkata.
- Sessions: 12 h browser-session cookie, or 30 days with "Keep me logged in"; cookie `refresh_token`, httpOnly, `SameSite=Strict`, path `/api/auth`.

## Decided in advance for AUTH-007..009 (developer, 2026-12-02)
- AUTH-007: links built as `http(s)://<slug>.<APP_BASE_DOMAIN>[:APP_PUBLIC_PORT]/…` (https in production; `APP_PUBLIC_PORT` optional, unset in production); forgot ALWAYS answers the generic 200, also when the email fails (failure logged, nothing kept, sending after commit); email subject/text kept as "assumed".
- AUTH-008: only active accounts with a staff role can accept an invitation; parent/student invitations get `LINK_INVALID` until their modules define a flow.
- AUTH-009: super admin forgot/reset is NOT in scope (later; record as an open item). Platform-portal lockout unlock time is shown in `Asia/Kolkata`.

## Test helpers and accounts
- Backend: `backend/src/test/` (global setup migrates the `_test` DB, `testEnv.js` sets `AUTH_RATE_LIMIT_MAX=10000`); `createApp({ trustProxy })`; `createAuthRouter({ limiter })`.
- E2E servers: API 5110, web 5274 (`.env.worktree` ports). Greenfield is the default school; `e2e-no-session` has no academic session.
- E2E Greenfield accounts (`e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs`), one per journey: `E2E_STAFF` (teacher, email success), `E2E_STAFF_BY_ID` (office staff, staff-ID success), `E2E_STAFF_FAILURES` (wrong passwords, server parity, Loading), `E2E_STAFF_LOCKOUT` (lockout only), plus `E2E_STAFF_RELOAD`, `E2E_STAFF_TWO_TABS`, `E2E_STAFF_LOGOUT`, `E2E_STAFF_LOGOUT_RETRY` (AUTH-005), plus four admin accounts for the two-step journeys (own mobiles +919000000111..114, see the seeder). Tests that change lock state call `resetLockState()` (`e2e/fixtures/accountLock.js`) first, so CI retries start clean. Add a new account for each new journey that changes account state (two-step, refresh, logout).

## Checklist before you hand back (what the reviews kept finding)
- Locks: users row locked FIRST in every write transaction; never a locking read or UPDATE by a non-unique index that may match no row (gap-lock deadlock) — plain read after the users-row lock, then write by primary key. Concurrency test with the SAME account and with DIFFERENT fresh accounts.
- Inside an open transaction every query passes `{ transaction }`: a read without it needs a second pool connection, and as many requests as the pool has (5) then block each other (AUTH-TC-399).
- Failure after commit: prepare everything that can fail (reads, tokens, permissions, sending) BEFORE the commit, or inside the same transaction; a 500 must never leave a half-done state (used code, session without cookie).
- Fresh clock: take `now` after slow steps (bcrypt, row lock) unless injected.
- Timing: known vs unknown accounts do the same work (same queries/transactions) before answering.
- Read roles and status inside the lock, not before it.
- Env settings that feed DB columns are bounded to the column range.
- Frontend: sign out only on 401 `SESSION_EXPIRED`; every request or lock wait has a timeout; never block rendering forever; never invent copy (stop and ask); focus moves to the right field after an error; disable conflicting actions while a request is in flight.
- Server time, not browser time, for countdowns and unlock times (response `Date` header).
- E2E: one fixture account per state-changing journey; reset its state before each attempt (CI retries); clean every fixture school's activity in global setup.
- Every TEST-CASES row is proven by its test; list what is not tested and why.

- AUTH-010 adds one account per cross-ticket journey, `restoreAccount()` (seeded password back) and `e2e/fixtures/create-invitation.mjs` (calls the real `createInvitation`, `_test` only).
- Event types and revoke reasons: use `AUTH_EVENTS` / `REVOKE_REASONS` from `@real-estate/shared`, never string literals.

## Known gotchas
See `docs/execution/wiki/gotchas.md`. Most relevant: DATETIME has whole seconds; Windows CRLF vs Prettier (format only your own files); baselines are `-chromium-win32`; only one agent runs integration/e2e tests against the `_test` DB at a time; e2e global setup must delete fixture rows' activity before undoing seeders.

## Process per ticket (faster flow, approved 2026-12-02)
Backend pass (developer: `/implement`, `/tdd`, `/express-module`, `/jest-testing`) → frontend + e2e pass (ui-implementer: `/figma-to-module`, `/playwright-e2e`; only the ticket's own specs once) → qa-reviewer and `/code-review` in parallel (read-only) → fixes by the building agent → full e2e twice → `npm run check` → TEST-CASES, ticket Verification, STATUS, board, this file → commit `feat(auth): AUTH-00X <title>` and push.
