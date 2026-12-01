# AUTH-002: Sign in staff with email or staff ID

- **Status:** done (2026-12-01)
- **Module:** auth
- **Blocked by:** AUTH-001
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-03..07, 13, 19, 20, 36, 38), §Interfaces; DEC-002, DEC-003; db.md "Rules for services"
- **Figma:** AD-LOG-01 Login / Default (263:2), / Field error (289:15225), / Error (263:56), / Loading (263:114)

## What to build

A staff member types their email or staff ID and password on their school's login page. This ticket builds the one common credential-verification flow for school accounts: find the account in the host's school, check the password, then decide what happens next. A staff member without an admin role is signed in and lands on Home. An account with an admin role (principal, school_admin) is never signed in by the password alone: the flow stops at the "two-step required" decision point, which AUTH-004 completes with the SMS code. Lockout (AUTH-003), two-step (AUTH-004) and the platform portal (AUTH-009) reuse this same verification step; password checking is written once.

## Acceptance criteria

- [x] One credential-verification service is used by every password login (school portal now, platform portal in AUTH-009); no other code checks passwords.
- [x] A non-admin staff account with the right password is signed in: a sign-in session is created, the access token (with `schoolId`) is returned in the body, the refresh token is set only as the httpOnly cookie and stored hashed; the session lasts 12 h (browser-session cookie) or 30 days with "Keep me logged in".
- [x] An admin-role account with the right password receives no tokens and no session from this ticket (tested); the response follows the contract's two-step branch once AUTH-004 adds the challenge.
- [x] Errors: unknown identifier and wrong password both return 401 `INVALID_CREDENTIALS` with the same message (AUTH-BR-04); an account without a password yet (invitation pending) gets the same 401.
- [x] Errors: after the right password, disabled returns 403 `ACCOUNT_DISABLED`, no staff role returns 403 `NOT_STAFF` (with the school short name), admin without mobile returns 403 `NO_MOBILE`.
- [x] An account of another school, or a super admin, cannot sign in on a school portal (401 `INVALID_CREDENTIALS`).
- [x] Validation: identifier and password reject empty, too long and malformed input with the shared messages; the API `error.fields` and the form show the same text.
- [x] The sign-in routes have the per-IP `authLimiter` from AUTH-001 (`AUTH_RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW_MS`, key `req.ip` following `TRUST_PROXY`); exceeding it returns 429 `TOO_MANY_REQUESTS` with the shared body (supertest on the login route).
- [x] Security events are recorded for success, failure and each refusal, with school, IP and browser; never the password.
- [x] UI: the AD-LOG-01 Default, Field error, Error and Loading states match Figma; refusal messages use the Error alert (assumed in figma.md); access token and user kept only in the Redux auth slice; success opens Home.
- [x] Tests: shared schema tests exist (stage 4); service unit tests; supertest for every case above; RTL with MSW; Playwright for the happy path and one validation-message parity check.

## Out of scope

- Lockout (AUTH-003), the two-step challenge and screen (AUTH-004), refresh and logout (AUTH-005), Forgot password link target (AUTH-007, frontend pending Figma).

## Verification

### Backend (2026-12-01, not committed yet; criteria not ticked: frontend and e2e parts remain)

- Code: `backend/src/modules/auth/credentials.service.js` (`verifyCredentials`, the one password check; AUTH-003 adds the lockout inside it, AUTH-009 calls it with the platform portal), `auth.service.js` (`login` decisions, `signIn`, `startTwoStep`, `buildMe`, `maskMobile`), `auth.repository.js`, `auth.controller.js`, `auth.routes.js` (`createAuthRouter`; `POST /api/auth/login` with `authLimiter`, `resolvePortal`, `requireSchoolPortal`, `validate({ body: loginSchema })`); one line in `backend/src/routes/index.js`.
- Tests: `backend/src/modules/auth/__tests__/auth.routes.test.js` (38 supertest tests on `real_estate_claude_auth_test`, own schools and accounts) and `auth.service.test.js` (20 unit tests, repository mocked): AUTH-TC-113..124 in [TEST-CASES.md](../TEST-CASES.md). `npm test -w backend`: 13 suites, 238 tests pass.
- **Temporary admin response, completed by AUTH-004:** the contract's `two_step_required` body needs a two-step attempt (`challengeToken`, `codeExpiresAt`, `resendAvailableAt`, `triesLeft`), which AUTH-004 builds. Until then an admin role (principal, school_admin) with a mobile and the right password gets `200 { success: true, data: { status: 'two_step_required', fullName, mobileMasked } }`: no session, no token, no cookie, no event (AUTH-TC-118). AUTH-004 replaces the body of `startTwoStep` in `auth.service.js`; the contract itself is unchanged.
- Assumptions: refusal order disabled, then not staff, then admin without mobile (a disabled admin gets `ACCOUNT_DISABLED`); `last_login_at` is set when tokens are issued (db.md, assumed); events carry no `reason` (no shared reason codes for login events yet); `mobileMasked` is `+91 NNNNN ••••N` as in Figma AD-LOG-02.

### Frontend (2026-12-01, not committed yet; criteria not ticked)

- Code: `frontend/src/modules/auth/pages/Login/Login.jsx` (submit with `react-hook-form` + `joiResolver(loginSchema, VALIDATION_OPTIONS)`; Field error, Error and Loading states), `modules/auth/api/authApi.js` (`login` mutation: `POST /auth/login`, stores `accessToken` + `user` in the auth slice with `credentialsSet` only for `signed_in`; `loginAlertOf`; `LOGIN_STATUS`), `services/api/baseApi.js` (`NO_REFRESH_PATHS`: a 401 from the public auth routes is never followed by a refresh), new shared `components/ui/Alert/` (Figma 250:2601, tones error / warning / info / success), Figma disabled icons in `PasswordInput` and `Checkbox`, five status tokens in `styles/tokens.css`, six SVGs downloaded from Figma into `frontend/src/assets/auth/`.
- Answers: `signed_in` → token and `Me` in Redux memory only, then Home (`/`, AUTH-Q-003). `two_step_required` (**temporary until AUTH-004**) → nothing stored, the page stays on `/login`, no screen invented. 422 with `error.fields` → `applyServerErrors`, the messages under the fields, no alert. 401 `INVALID_CREDENTIALS` → Error alert: `error.message` + `authMessages.alerts.invalidCredentials` filled from `details.threshold` / `lockMinutes`. 403 `ACCOUNT_DISABLED` / `NOT_STAFF` / `NO_MOBILE`, 429, 500 (and 423 from AUTH-003) → the alert with `error.message` unchanged; no API body → `commonMessages.networkError` / `internalError`. 404 `SCHOOL_NOT_FOUND` → NotFound page.
- Tests: `Login.submit.test.jsx` (21 RTL + MSW tests) and `baseApi.test.js` (8 new): AUTH-TC-125..135; the AUTH-001 placeholder test of the old no-op submit was removed. `npm test -w frontend`: 6 suites, 56 tests pass.
- Figma check (AUTH-TC-136): Field error (289:15225), Error (263:56) and Loading (263:114) at 1440 × 1000 match Figma (card and alert geometry and computed text styles equal); every state also at 1366 × 768, 1280 × 720 and 375 × 812 with no horizontal scroll. PNGs (ours and the Figma renders) in `docs/execution/auth/screenshots/AUTH-002/`. Differences: shared copy ("don't", "5 minutes", AUTH-Q-001); the empty password field has no "Enter your password" placeholder (design question in `docs/modules/auth/figma.md`).
- Assumptions: the alert is cleared at the next submit (also when the client validation fails); a 422 without `fields`, or whose `fields` match no form field, shows its message in the alert; after a server 422 the focus moves to the first errored field once the submit has settled (review fixes below).

### E2E (2026-12-01, not committed yet)

- Data: `e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs` adds non-admin staff accounts to Greenfield (teacher `e2e.teacher@greenfield.example`, office staff `GIS-E2E-0002`; since the review fixes also `e2e.failures@greenfield.example` for the failure and Loading tests) with test-only passwords, because the sample accounts' password comes from `SEED_DEV_PASSWORD` in `backend/.env`. `e2e/global-setup.js` now first runs `e2e/fixtures/reset-greenfield-activity.cjs` (deletes the auth events, refresh tokens, sign-in sessions, login challenges and password links of every fixture school, Greenfield and `e2e-no-session`, `*_test` only), then undoes the e2e fixtures and the sample seeder, and seeds them again.
- Specs: `e2e/tests/auth/login.spec.js` (14 tests): email → Home, staff ID → Home, wrong password → shared alert and no refresh call, client parity (empty fields), server parity (the real API's 422 `error.fields` on screen), Loading, and visual baselines of the Error and Field error states at 1440 × 1000, 1366 × 768, 1280 × 720 and 375 × 812 with no horizontal scroll: AUTH-TC-137..144. Page object `e2e/pages/auth/LoginPage.page.js` gained `alert`, `logIn()` and `fieldError()`.
- Backend bug found in the e2e stage, **fixed** in the review fixes (AUTH-TC-145): two simultaneous sign-ins of the **same** account answered 500. InnoDB reported a deadlock in `createSignIn` (`backend/src/modules/auth/auth.repository.js`): each transaction's `sign_in_sessions` / `refresh_tokens` / `auth_events` inserts took a shared lock on the `users` row (foreign key check), then `UPDATE users SET last_login_at` needed an exclusive lock on it. Reproduced with 6 parallel `curl` logins of one account (4 × 500). Now `createSignIn` locks the users row first (the `last_login_at` UPDATE is its first statement, with a comment so AUTH-003 keeps that order); 5 parallel logins of one account all answer 200.

### Review fixes (2026-12-01, not committed yet)

1. Deadlock (blocker): `createSignIn` runs `User.update({ lastLoginAt })` as its first statement, so the exclusive lock on the users row comes before the inserts; LOCK ORDER comment in `auth.repository.js` for AUTH-003. No retry on errno 1213 was added (none is expected with this order). AUTH-TC-145: 5 parallel logins of one account → 5 × 200, 5 sessions, 5 `login_succeeded`.
2. Half-finished sign-in: `signIn` (`auth.service.js`) loads the permissions, builds `Me` and signs the access token **before** `createSignIn` commits; a failure there leaves no session, token or event (AUTH-TC-147).
3. Timing hint: `findAccountForLogin` is one query (account and password hash); the roles come from the new `findRoleCodes(userId)`, which `verifyCredentials` calls only after the right password, so a known and an unknown identifier do the same database work before bcrypt (AUTH-TC-146).
4. Guard: `backend/src/modules/auth/__tests__/passwordCheck.guard.test.js` scans `backend/src` and fails if `verifyPassword` or a bcrypt compare appears outside `credentials.service.js` and `utils/password.js` (tests excluded) (AUTH-TC-148).
5. Refresh-on-401: `baseApi.js` refreshes only a request sent with an access token (read from the state at send time); `NO_REFRESH_PATHS` stays as the second guard. README "Interfaces" text updated to match (AUTH-TC-149).
6. Login 422: `Login.jsx` always uses `applyServerErrors`' return value; when `error.fields` has no key of the form (identifier, password, keepLoggedIn) that message is shown in the alert (AUTH-TC-150).
7. Focus: after a server 422 the first errored field (form order) gets the focus once the submit has settled and the inputs are enabled again (AUTH-TC-151).
8. Event IP: the refusal supertests assert the event's `ipAddress` (AUTH-TC-117).
9. E2E: a third Greenfield fixture account `E2E_STAFF_FAILURES` (`e2e.failures@greenfield.example`, `GIS-E2E-0003`) is used only by the wrong-password, server-parity and Loading tests, so no success journey shares an account with them (ready for AUTH-003's lockout). `e2e/fixtures/reset-greenfield-activity.cjs` now resets the activity of every fixture school (Greenfield and `e2e-no-session`), still `*_test` only; the "each journey uses its own account" comments are true now (AUTH-TC-139, 141, 142 changed, 152).
10. Docs: STATUS.md, figma.md (Field error: 1 open question), TEST-CASES.md (AUTH-TC-145..152, changed 117, 127, 139, 141, 142), this section.

Results: `npm test -w shared` 141, `-w backend` 14 suites / 247 tests, `-w frontend` 6 suites / 61 tests, all pass; `npm run test:e2e` twice in a row, 26 passed both times; `npm run check` passes. No migration or shared-schema change. The ticket stays `in-progress` until the lead marks it done; the acceptance criteria are left for the lead to tick.
