# auth: authentication and authorization

Prefix `AUTH`. Branch `feature/auth`. Board: [docs/execution/auth/](../../execution/auth/README.md). Figma: [figma.md](figma.md). Database: [db.md](db.md).

Sources: Figma section "Log in flow" (306:23601: 00 Cover, Flow, Connections, 99 Spec, AD-LOG-01, AD-LOG-02 and their annotations), and the developer's answers on 2026-11-30 (grilling rounds 1 and 2). Figma IDs (V-LOG-, BR-LOG-, INT-LOG-) are kept so rules can be traced. Where the developer changed a Figma rule, it says so.

## Purpose and users

Staff of a school sign in safely to their school's own branded portal. Admin roles prove who they are with a second step (an SMS code). Every other module then knows who is signed in, at which school, and what their role allows. The super admin signs in on a separate platform portal.

Users: every staff role (principal, school admin, office staff, admissions officer, accountant, teacher) and the super admin. Parents and students get accounts and roles now, but they do not sign in on the web.

## Scope

### In scope

- Schools and their branding (name, logo, colours, texts), readable without signing in, so the login page shows the right school (INT-LOG-02). Academic sessions per school (for the "session 2026–2027" label).
- Login with email or staff ID and password on the school portal (AD-LOG-01).
- Two-step verification by 6-digit SMS code for admin roles (AD-LOG-02).
- Account lockout after wrong passwords (Locked state).
- "Keep me logged in".
- Access and refresh tokens: refresh rotation, reuse detection, logout.
- Forgot password and reset password by email link.
- Account status: active or disabled.
- Roles and module-based permissions for every role, seeded from the start; `authenticate`, `authorize(...roles)` and permission checks for other modules (INT-LOG-03).
- A security event log.
- Super admin login on the platform portal (always with two-step verification, BR-LOG-03).
- An SMS sender and an email sender behind small interfaces. In development and tests they write to the server log.

### Out of scope

- Public sign-up and email verification (no sign-up; accounts come from school administrators).
- Screens for managing users and roles (the "User management" and "Roles & permissions" modules, later). This module provides the tables, the seeder and the authorization contract.
- Editing branding (School settings module, later).
- Parent and student sign-in (mobile apps, later; BR-PAR-03: phone number as identity, assumed in Figma).
- Choosing a real SMS or email provider.
- Trusted devices: admin roles enter a code at every new login.

## User workflows

1. **See the school's login page.** The browser opens `<school>.<domain>/login`. The page loads that school's branding through a public endpoint and shows its logo, name, portal description, access note and current academic session (INT-LOG-02). An unknown subdomain shows a "school not found" page.
2. **Log in (non-admin staff).** The staff member enters their email or staff ID and password, may tick "Keep me logged in", and chooses Log in (AD-LOG-01 / Loading). If both are right, the account is active and the role is a staff role, they are signed in and the Home page opens (placeholder for the Dashboard, AD-DSH-01; INT-LOG-01).
3. **Log in (admin role).** As in workflow 2, but after the right password a 6-digit code is sent by SMS to the account's mobile, and the two-step screen opens (AD-LOG-02 / Default). The person types the code and chooses Verify code (/ Verifying). If it is right, they are signed in (/ Success) and the Home page opens.
4. **Wrong password.** The page shows "That email and password don't match" without saying which one was wrong (BR-LOG-05; AD-LOG-01 / Error). After 5 wrong passwords in a row the account locks for 5 minutes, and the page says when to try again (AD-LOG-01 / Locked).
5. **Two-step problems.** A wrong code shows how many tries are left (AD-LOG-02 / Wrong code). After 3 wrong codes the attempt ends and the person goes back to login. An expired code (after 5 minutes) asks them to resend (/ Code expired). Resend is possible 30 s after the last SMS (/ Resend); a new code makes all older codes stop working.
6. **Blocked from the web.** A disabled account, or an account with no staff role, gets a clear message. It is shown only after the right password.
7. **Stay signed in.** While the person uses the app, the frontend renews the access token silently with the refresh cookie. A sign-in session lasts until the browser closes (at most 12 hours), or 30 days with "Keep me logged in".
8. **Log out.** Ends the sign-in session on this device and goes back to the login page.
9. **Forgot password.** "Forgot password?" asks for the email or staff ID and always answers the same way. If an active account exists, a single-use reset link is emailed. The link opens "Set a new password". After the reset, the account unlocks and every sign-in session of that account ends.
10. **Super admin.** On `admin.<domain>`, the super admin logs in with email and password, then always with an SMS code.
11. **Other modules check access.** Each API route requires a signed-in account (`authenticate`) and a role or permission (`authorize`). Every query is limited to the account's own school.

## Business rules

Login and accounts

- AUTH-BR-01: An account belongs to exactly one school, except a super admin account, which belongs to none (DEC-002).
- AUTH-BR-02: Email is unique per school, and staff ID is unique per school. A super admin's email is unique among super admins. Both are compared ignoring upper and lower case (email is stored lower-case). A mobile number is unique per school among accounts, and among super admins (developer, 2026-11-30, DB-Q-06).
- AUTH-BR-03: A staff member logs in with their email or staff ID plus password (V-LOG-01, V-LOG-02: both required). If the identifier contains "@" it is treated as an email, otherwise as a staff ID.
- AUTH-BR-04: Error messages never say which part was wrong: "That email and password don't match" (BR-LOG-05). An unknown identifier gives the same message as a wrong password.
  - Accepted risk (AUTH-003 review, 2026-12-02): after `AUTH_LOCK_THRESHOLD` wrong passwords a known identifier gets 423 `ACCOUNT_LOCKED` while an unknown one always gets 401, so the lockout itself tells that an account exists; and anyone who knows an identifier can lock that account. Both are slowed by the per-IP limit (AUTH-BR-37); a per-identifier limit is a later option. Below the threshold an unknown identifier and a wrong password do the same work, bcrypt and database round trips included (AUTH-TC-146, 176, 179).
- AUTH-BR-05: Only accounts with at least one staff role (principal, school_admin, office_staff, admissions_officer, accountant, teacher) can log in on a school portal. Only super_admin can log in on the platform portal. Anyone else who gives the right password sees: "This portal is for school staff. Please use the {school short name} parent app." (developer, Q15). Exception on the platform portal (assumption, AUTH-009 review): there is no school to name, so a platform account without super_admin (active or disabled) gets the same 401 `INVALID_CREDENTIALS` as a wrong password, and its right password counts as a wrong one for the lock (AUTH-BR-08).
- AUTH-BR-06: Account status is `active` (can log in) or `disabled` (cannot log in). After the right password, a disabled account sees: "Your account is disabled. Contact your school's system administrator." (developer, Q12, Q21).
- AUTH-BR-38: A new staff account is created without a password. Its owner sets the first password through a single-use invitation link sent to the account's email (stored hashed, like a reset link; developer, 2026-11-30). Until then the account cannot pass the password step.
- AUTH-BR-07: Passwords are 8 to 72 characters with at least one letter and one number (developer, Q13). They are stored only as bcrypt hashes.

Lockout (changed from Figma: 5 minutes instead of 15; see AUTH-Q-001)

- AUTH-BR-08: 5 wrong passwords in a row lock the account for 5 minutes (V-LOG-03, BR-LOG-01; duration per developer, Q5). The lock length is a setting, not a code constant.
- AUTH-BR-09: A correct login resets the count. A password reset unlocks the account at once ("reset your password to unlock now").
- AUTH-BR-10: While the account is locked, every login attempt (even with the right password) shows the Locked message with the time it unlocks, in the school's time zone (for example "Try again at 10:45 AM"; platform portal: Asia/Kolkata, developer 2026-12-02). Attempts during the lock do not extend it.
- AUTH-BR-11: Wrong verification codes do not count toward the password lock (developer, Q5). Confirmed (developer, 2026-12-02): an account locked by wrong passwords after its password step can still finish the two-step with the right code; the lock stays as it is.

Two-step verification

- AUTH-BR-12: Accounts with an admin role (super_admin, principal, school_admin) must pass two-step verification at every new login, whether or not "Keep me logged in" was ticked, and whether or not they logged in before on that device (BR-LOG-03, BR-LOG-06; developer, Q7). Refreshing an existing sign-in session does not ask for a code.
- AUTH-BR-13: An account with an admin role must have a mobile number. If it has none, the login is refused with a message to contact the system administrator, and a security event is recorded.
- AUTH-BR-14: The code is 6 digits, works for 5 minutes, is single-use, and is stored only as a hash (V-LOG-04, BR-LOG-04; developer, Q6).
- AUTH-BR-15: 3 wrong codes end the login attempt, and the person goes back to the login page (V-LOG-04, marked "assumed" in Figma and accepted). The screen shows the tries left ("You have 2 tries left").
- AUTH-BR-16: Resend becomes possible 30 s after the last SMS (BR-LOG-04), with at most 5 resends per login attempt (developer, Q6). A new code makes every older code of that attempt stop working. Asking for a 6th resend ends the attempt (`TWO_STEP_RESEND_LIMIT`, "Please log in again"; AUTH-004 review).
- Accepted risk (developer, 2026-12-02): there is no per-account limit on code guessing. Someone who knows the password can start new attempts (3 tries each), limited only by the per-IP `authLimiter` (AUTH-BR-37), and every attempt sends an SMS. Revisit when a real SMS provider is connected.
- AUTH-BR-17: A login attempt that waits for a code expires 15 minutes after the password step (assumption, reversible). After that the person starts again at the login page.
- AUTH-BR-18: The SMS goes to the account's mobile, shown masked on the screen (`+91 98450 ••••5`). For now the SMS is not sent: in development and tests the code is written to the server log. A real provider is connected later (developer, Q6).

Sign-in sessions and tokens

- AUTH-BR-19: A successful login gives a short-lived access token (15 minutes, `JWT_ACCESS_EXPIRES_IN`) and a refresh token in an httpOnly cookie. Only a hash of the refresh token is stored.
- AUTH-BR-20: "Keep me logged in" unticked: the refresh cookie lasts only until the browser closes, and the sign-in session ends after 12 hours at most. Ticked: the cookie and the session last 30 days (developer, Q16).
- AUTH-BR-21: Every refresh replaces the refresh token. Using an already-replaced token is treated as theft: every token of that sign-in session's chain is revoked and a security event is recorded. A person may be signed in on several devices at once.
  - The event is recorded on every use of a replaced token, also when its session is already revoked (the first revoke reason stays) or past its end (not revoked: expiry is not a revocation) (AUTH-005 review C1, AUTH-TC-283).
  - A new sign-in (login, or the two-step code) that arrives with a refresh cookie of the SAME account ends that older session of the browser (revoke reason `logout`, no `logout` event; AUTH-005 review C4, AUTH-TC-284). Another account's cookie is left alone.
  - Accepted risk (developer, 2026-12-02): strict one-time use, no grace window. If the answer to a refresh is lost after the token was rotated, the next refresh sends the replaced token: the session ends, `refresh_token_reused` is recorded and the person logs in again.
  - The frontend signs the person out only on 401 `SESSION_EXPIRED` from refresh (developer, 2026-12-02); other failures (network, 429, 500) keep the session.
- AUTH-BR-22: Logout revokes the current sign-in session only. A password reset or change, disabling the account, or removing all of its staff roles revokes every sign-in session of the account.
- AUTH-BR-23: Refreshing fails if the account was disabled or lost its staff roles since the last refresh.

Forgot and reset password

- AUTH-BR-24: "Forgot password?" accepts an email or staff ID. It always answers "If an account exists, we've sent a reset link to its email address", whether or not one exists (developer, Q17). Also when the email cannot be sent: the link is then withdrawn (the earlier link stays live) and the failure is logged without personal data (developer, 2026-12-02, D2). Note: the email is sent after the link is saved and only a sent link spends that time, so a real email provider must send through a queue or outbox (the request only enqueues) to keep known and unknown accounts equally fast.
- AUTH-BR-25: A reset link is sent only for an active account with a staff or super admin role, a password and an email (an account without an email gets the same generic answer and no link). It works once, expires after 30 minutes, and only a hash of its token is stored. Asking again makes earlier links stop working.
- AUTH-BR-26: At most 3 reset requests per hour per account, plus the per-IP rate limit on sign-in routes.
- AUTH-BR-27: The new password follows AUTH-BR-07, must differ from the current one, and must be typed twice to confirm. After the reset the account unlocks (AUTH-BR-09) and every sign-in session ends (AUTH-BR-22).
- AUTH-BR-28: Every staff account has an email address, so a person who logs in with staff ID can still reset. For now the email is not sent: in development and tests the reset link is written to the server log (developer, Q18).

Schools and branding

- AUTH-BR-29: A school is found by its subdomain slug (for example `greenfield`). An unknown or inactive school cannot be logged into.
- AUTH-BR-30: Each school stores its name, short name, logo, primary colour, portal description, access note and time zone. The login page reads them through a public endpoint that returns nothing else (INT-LOG-02; developer, Q9).
- AUTH-BR-31: A school has academic sessions (for example 2026–2027). At most one is current, and the login page shows it; a new school may have none yet, and then the login page shows no session label (developer, Q9; DB-Q-05).

Authorization

- AUTH-BR-32: These roles exist from the start: super_admin, principal, school_admin, office_staff, admissions_officer, accountant, teacher, parent, student (developer, Q4). An account may hold several roles at its school.
- AUTH-BR-33: Permissions are named `<module>.<action>` (for example `students.view`, `parents.unlink`). Roles get permissions through a role–permission link. Seeded defaults follow the Figma role notes (BR-STU-03, BR-STU-04, Students and Parents "Roles" lines), and the full list is approved in stage 3 (developer, Q23).
- AUTH-BR-34: The role decides which modules and sidebar items are visible (INT-LOG-03). The API enforces every permission; the frontend only hides what is not allowed.
- AUTH-BR-35: Every query on school-owned data is limited to the signed-in account's school, which is taken from the token, never from the request. Teachers seeing only their own classes (BR-STU-04), and parents and students seeing only their own records (BR-STU-03), are checked in each module's services, not by permissions.

Security log and limits

- AUTH-BR-36: Security events are recorded: login success, login failure, account locked, code sent, code wrong, code passed, attempt ended, logout, refresh token reuse, reset requested, reset done, login refused (disabled, not staff, no mobile). Each event stores the account (if known), the school, time, IP address and browser. Passwords, codes and tokens are never stored. Events are kept 1 year (developer, Q20).
- AUTH-BR-37: Every sign-in route (login, verify code, resend, refresh, logout, forgot, reset) has a per-IP rate limit (`AUTH_RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW_MS`).
  - Accepted risk (developer, 2026-12-02): refresh and logout share the one per-IP `authLimiter` with login (default 20 per window). Many staff behind one IP (a school's network) can get 429 on refresh or login. Revisit before rollout (separate limiter for refresh, or a higher limit).

## Data

- Entities (implemented in stage 3, `db.md`, DEC-004): schools, academic_sessions, users (accounts), roles, permissions, role_permissions, user_roles, sign_in_sessions (one per device login), refresh_tokens, login_challenges (two-step attempts and codes), password_reset_tokens (reset and invitation links), auth_events.
- Relationships: a school has many accounts and academic sessions. An account has many roles, sign-in sessions, two-step attempts, reset tokens and security events. A role has many permissions. Planned: parents and students belong to a school and may link to one account each (DEC-003).
- Data owner: auth module (integration owner for shared parts).
- Sensitive data: names, emails, mobile numbers, IP addresses, password hashes, token and code hashes. Retention notes are in `db.md`.

## Interfaces

API contract fixed in stage 4 (2026-12-01, approved by the developer). Schemas, messages, error codes and constants are exported by `@real-estate/shared`: schemas in `shared/src/schemas/auth.schema.js`, messages in `shared/src/messages/auth.messages.js`, codes in `shared/src/errors/codes.js`, constants (roles, permissions, ENUM lists, `AUTH_RULES`) in `shared/src/constants/auth.js`, lengths in `LIMITS.auth`.

### Common rules

- Every route is under `/api`. The school is resolved from the request host (DEC-002): `<slug>.<APP_BASE_DOMAIN>` is that school's portal, `admin.<APP_BASE_DOMAIN>` the platform portal, and a host without a subdomain uses `DEFAULT_SCHOOL_SLUG` in development and tests only. An unknown or inactive school answers 404 `SCHOOL_NOT_FOUND` on every public auth route (AUTH-BR-29, DB-Q-02). The school never comes from the body (bodies refuse unknown keys such as `schoolId`).
- Bodies are validated by `validate({ body: <schema> })` with the shared `VALIDATION_OPTIONS`; a failure is 422 `VALIDATION_ERROR` with `error.fields` (shape below). The validated values are normalized: the identifier is trimmed and lower-cased (email) or upper-cased (staff ID), the code is trimmed, passwords are never trimmed. `toIdentifierLookup(identifier)` turns the identifier into the `{ email }` / `{ staffId }` argument of `User.findByIdentifier` (AUTH-BR-03).
- Every route in the table except `GET /api/auth/me` and the branding route sits behind `authLimiter` (per IP, `AUTH_RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW_MS`, AUTH-BR-37): 429 `TOO_MANY_REQUESTS`.
- Success: `{ "success": true, "data": ... }`. Error: `{ "success": false, "error": { "code", "message", "fields"?, "details"? } }`. `message` is the shared message, with `{placeholders}` already filled by the service (`formatMessage`); `details` holds raw, non-secret values the screen needs (for example the unlock time). `ERROR_CODES[code].message` is the fallback without placeholders.
- Tokens: the access token is returned in `data.accessToken` (JWT HS256, `JWT_ACCESS_EXPIRES_IN`, payload `sub` = account id, `schoolId` (null for a super admin), `roles` (at issue time, informational only), `sid` = the id of its sign-in session (`sign_in_sessions.id`; set at every issue point: login, two-step verify, refresh; developer, 2026-12-02, AUTH-006)). The refresh token is only the httpOnly cookie `refresh_token` (path `/api/auth`, `SameSite=Strict`, `Secure` when `COOKIE_SECURE`, host-only). HTTPS is required outside localhost: `Secure` cookies, and the frontend's cross-tab refresh uses Web Locks (`navigator.locks`), which exist only in a secure context (developer, 2026-12-02). It is persistent until the sign-in session's end with "Keep me logged in", otherwise a browser-session cookie; the session ends after 12 h or 30 days in any case (AUTH-BR-20, `signInSessionExpiresAt`, `signRefreshToken({ userId, expiresAt })`).
- `Me` (the signed-in account, used by login, verify and `/me`): `{ id, fullName, email, staffId, mobileMasked, schoolId, roles: [roleCode], permissions: [permissionCode], school: { id, slug, name, shortName, timeZone } | null }`. Never a password hash, token or full mobile.

### Endpoints

| Method | Path | Auth | Request schema | Success (200 unless noted) | Errors |
| ------ | ---- | ---- | -------------- | -------------------------- | ------ |
| GET | `/api/schools/current/branding` | public | none (host) | `{ slug, name, shortName, logoUrl \| null, primaryColor, portalDescription \| null, accessNote \| null, currentSession: { name } \| null }` (nothing else, AUTH-BR-30/31) | 404 `SCHOOL_NOT_FOUND` |
| POST | `/api/auth/login` | public | `loginSchema` `{ identifier, password, keepLoggedIn? }` | Staff without two-step: `{ status: 'signed_in', accessToken, user: Me }` + refresh cookie. Admin roles (AUTH-BR-12): `{ status: 'two_step_required', challengeToken, fullName, mobileMasked, codeExpiresAt, resendAvailableAt, triesLeft }`, no cookie | 422; 401 `INVALID_CREDENTIALS` `details: { threshold, lockMinutes }` (unknown identifier, wrong password, no password set yet, AUTH-BR-04/38); 423 `ACCOUNT_LOCKED` `details: { unlockAt, unlockTime, lockMinutes, threshold }`; 403 `ACCOUNT_DISABLED`, `NOT_STAFF` (message names the school's short name), `NO_MOBILE`, all only after the right password; 404; 429 |
| POST | `/api/auth/two-step/verify` | challenge token | `twoStepVerifySchema` `{ challengeToken, code }` | `{ status: 'signed_in', accessToken, user: Me }` + refresh cookie (keepLoggedIn from the login) | 422; 401 `TWO_STEP_CODE_WRONG` `details: { triesLeft }`; 401 `TWO_STEP_CODE_EXPIRED` (resend still possible); 401 `TWO_STEP_ATTEMPTS_EXHAUSTED` (3rd wrong code, attempt ended); 401 `TWO_STEP_CHALLENGE_ENDED` (unknown, passed, failed (3 wrong codes or the resend limit), superseded or 15-minute attempt expired; also a disabled account, one of another school, or one that lost its admin or staff role since the password step); 404; 429. A failure while signing in (500) leaves the attempt pending: the same code works again |
| POST | `/api/auth/two-step/resend` | challenge token | `twoStepResendSchema` `{ challengeToken }` | `{ codeSentAt, codeExpiresAt, resendAvailableAt, resendsLeft, mobileMasked }` | 422; 429 `TWO_STEP_RESEND_TOO_EARLY` `details: { retryAfterSeconds }`; 429 `TWO_STEP_RESEND_LIMIT` (asked after 5 resends: the attempt ends); 401 `TWO_STEP_CHALLENGE_ENDED` (as for verify, and an account without a mobile any more); 404; 429. If the SMS cannot be sent (500), nothing changes: the old code, counters and wait stay |
| POST | `/api/auth/refresh` | refresh cookie | none | `{ accessToken, user: Me }` + rotated cookie (same session end) | 401 `SESSION_EXPIRED` (no or invalid cookie, expired or revoked session, reused token: the chain is revoked and `refresh_token_reused` recorded, account disabled or no staff role any more (on the platform: no `super_admin` any more), AUTH-BR-21/23; a cookie of the other kind of portal: a school's on the platform host, a super admin's on a school host, AUTH-009); the cookie is cleared; 429 |
| POST | `/api/auth/logout` | refresh cookie | none | 204, cookie cleared; revokes only this sign-in session (AUTH-BR-22). Idempotent: no or unknown cookie is also 204 | 429 |
| GET | `/api/auth/me` | `authenticateAnyPortal` (no `authLimiter`) | none | `Me` (roles as the account holds them now, permissions read from `role_permissions`, AUTH-006) | 404 `SCHOOL_NOT_FOUND` (host neither an active school nor the platform portal: `requireSignInPortal` before `authenticate`, like every sign-in route); 401 `UNAUTHORIZED` (every `authenticate` refusal, also a token of the other kind of portal) |
| POST | `/api/auth/password/forgot` | public | `forgotPasswordSchema` `{ identifier }` | Always `{ message: authMessages.success.forgotPassword }` (AUTH-BR-24), also for an unknown account and for the 4th request in an hour (AUTH-BR-26) | 422; 404; 429 |
| POST | `/api/auth/password/reset` | link token | `resetPasswordSchema` `{ token, password, confirmPassword }` | `{ message: authMessages.success.passwordReset }`; unlocks the account and revokes every sign-in session (AUTH-BR-27); no auto-login | 422 (`fields.password = [authMessages.password.sameAsCurrent]` when it equals the current password); 400 `LINK_INVALID` (unknown, used, superseded, expired, invitation token used here, other school); 404; 429 |
| POST | `/api/auth/invitation/accept` | link token | `acceptInvitationSchema` `{ token, password, confirmPassword }` | `{ message: authMessages.success.passwordSet }`; sets the first password (AUTH-BR-38); no auto-login | 422; 400 `LINK_INVALID` (also a reset token used here); 404; 429 |

The platform portal (`admin.<APP_BASE_DOMAIN>`, AUTH-009) uses the same sign-in routes (login, two-step verify and resend, refresh, logout, `/me`; guard `requireSignInPortal`): lookups use `school_key = 0`, so only super admin accounts are found there and school accounts get `INVALID_CREDENTIALS` (by email or staff ID); a super admin always gets `two_step_required` (BR-LOG-03), and the right code signs them in with `schoolId` null and `user.school` null; a super admin without a mobile gets 403 `NO_MOBILE` (in practice the DB refuses such an account, `chk_users_platform_identity`); lockout works exactly as on a school portal, with `unlockTime` in `Asia/Kolkata` (developer, 2026-12-02). Assumed (AUTH-BR-05 exception): a platform account without the `super_admin` role, active or disabled, gets 401 `INVALID_CREDENTIALS` and its right password is COUNTED as a wrong one (`login_failed`, lock at the threshold; never a reset of the count, checked before the disabled check), so `NOT_STAFF` only occurs on a school portal (parent or student accounts). Every account stays on its own portal: a super admin's challenge token, refresh cookie or access token on a school host, and a school account's on the platform host, get `TWO_STEP_CHALLENGE_ENDED`, `SESSION_EXPIRED` (logout: 204, nothing revoked) or `UNAUTHORIZED`, and nothing is written. Platform events carry `school_id` NULL. The SMS uses `authMessages.sms.twoStepCodePlatform` (no school name, assumed wording). Forgot password, reset and invitation stay school-only (404 on the platform host); super admin reset comes later (open item).

### Error codes (all in `ERROR_CODES`, messages in `authMessages.errors`)

| Code | Status | Message (shared) | details |
| ---- | ------ | ---------------- | ------- |
| `INVALID_CREDENTIALS` | 401 | `invalidCredentials` ("That email and password don't match") | `threshold`, `lockMinutes` (for the second line `alerts.invalidCredentials`) |
| `ACCOUNT_LOCKED` | 423 | fallback `accountLocked`; sent filled: `alerts.lockedText` | `unlockAt` (ISO UTC), `unlockTime` (in the school's time zone, `Asia/Kolkata` on the platform portal, for example "10:45 AM"), `lockMinutes`, `threshold` |
| `ACCOUNT_DISABLED` | 403 | `accountDisabled` | none |
| `NOT_STAFF` | 403 | fallback `notStaffGeneric`; sent filled: `notStaff` with `{schoolShortName}` | none |
| `NO_MOBILE` | 403 | `noMobile` | none |
| `TWO_STEP_CODE_WRONG` | 401 | fallback `codeWrongGeneric`; sent filled: `codeWrong` `{n}` (or `codeWrongOne`) | `triesLeft` |
| `TWO_STEP_CODE_EXPIRED` | 401 | `codeExpired` (second line `alerts.codeExpiredText`) | none |
| `TWO_STEP_ATTEMPTS_EXHAUSTED` | 401 | `attemptsExhausted` | none |
| `TWO_STEP_CHALLENGE_ENDED` | 401 | `challengeEnded` | none |
| `TWO_STEP_RESEND_TOO_EARLY` | 429 | fallback `resendTooEarlyGeneric`; sent filled: `resendTooEarly` `{seconds}` | `retryAfterSeconds` |
| `TWO_STEP_RESEND_LIMIT` | 429 | `resendLimit` | none |
| `LINK_INVALID` | 400 | `linkInvalid` | none |
| `SESSION_EXPIRED` | 401 | `sessionExpired` | none |
| `SCHOOL_NOT_FOUND` | 404 | `schoolNotFound` | none |
| `UNAUTHORIZED` / `FORBIDDEN` / `TOO_MANY_REQUESTS` / `VALIDATION_ERROR` | 401 / 403 / 429 / 422 | `commonMessages` | none |

The frontend's refresh-on-401 (RTK Query, `frontend/src/services/api/baseApi.js`) refreshes and retries only a request that was sent with an access token (read from the state when the request is sent); a tokenless request's 401 is returned as it is. As a second guard, a 401 from the public auth routes above (`NO_REFRESH_PATHS`: login, logout, two-step verify and resend, password forgot and reset, invitation accept) is never followed by a refresh, even when a token was sent, because they answer 401 for wrong credentials or codes; `/api/auth/refresh` itself is never retried.

### Authorization contract for other modules

- `authenticate` (`backend/src/middlewares/authenticate.js`, AUTH-006): requires `Authorization: Bearer <access token>` (scheme case-insensitive, RFC 7235), verifies it (HS256 only, a numeric `exp` is required) and sets `req.user = { id, schoolId, roles, sessionId }`. It also checks the sign-in session on every request (developer, 2026-12-02): ONE lock-free read by primary key (`sign_in_sessions` by `sid`, joined with the account and its roles, `findSessionForAccess`). 401 `UNAUTHORIZED` for: a missing, malformed, wrongly signed or expired token; a token without `sid` (also every token issued before AUTH-006); a session that is unknown, of another account, revoked (logout, refresh token reuse) or past its end, so a logout or reuse takes effect at once; a token without the `schoolId` claim; a token whose `schoolId` is not the host's school (AUTH-BR-35), an unknown host, and the platform portal: `authenticate` is **school-only** (safe default, AUTH-009 review); an account not of this school, a disabled account (AUTH-BR-06/22) or one with no staff role any more (AUTH-BR-22/23).
- `authenticateAnyPortal` (same file, AUTH-009): opt-in per route, `createAuthenticate({ portals: ['school', 'platform'] })`. Like `authenticate` on a school host; on the platform host (`admin.<APP_BASE_DOMAIN>`) it accepts only a super admin token (`schoolId` null) whose account still holds `super_admin`, and sets `req.user.schoolId = null`; a school token there and a super admin token on a school host are 401. Used today only by `GET /api/auth/me`.
- `requireSchoolUser` (same file): after `authenticateAnyPortal` on a route that serves school data: 403 `FORBIDDEN` for a super admin (`req.user.schoolId` null), 401 without `req.user`. Not needed after plain `authenticate`. Note: `authorize()` with no roles on an any-portal route admits the super admin; `requirePermission(<school permission>)` refuses it (403), since `super_admin` holds only `schools.view` and `schools.manage`. It resolves the portal from the host itself when no `resolvePortal` ran before it. 401, never `SESSION_EXPIRED`: the frontend then tries one refresh, which answers `SESSION_EXPIRED` when the session is really over.
- Roles: `req.user.roles` are the account's roles as they are NOW, read in that same statement, not the `roles` inside the token: a role given or taken after the token was issued counts on the next request (developer choice, 2026-12-02: no extra query, it rides on the session read).
- `authorize(...roleCodes)`: after `authenticate`; passes when the account holds at least one of the roles (`ROLE_CODES.*`), with no roles any signed-in account passes. Otherwise 403 `FORBIDDEN`; without `req.user` 401. An unknown role code throws when the route is built.
- `requirePermission(...permissionCodes)` (AUTH-006, same file): after `authenticate`; reads the permission codes of `req.user.roles` from `role_permissions` on every request (once per request, kept in `req.user.permissions`; never carried in the token) and passes only when the account has **every** listed permission (`PERMISSIONS.*`). Otherwise 403 `FORBIDDEN`; without `req.user` 401. No code, or an unknown one, throws when the route is built. Assumed: "every", so a route that needs two actions lists both.
- School isolation (AUTH-BR-35): services filter school-owned data by `req.user.schoolId`, never by a value from the request. Teachers' "own classes" and parents' "own records" are service rules.
- Role codes (`ROLE_CODES`, seeded): `super_admin` (platform, two-step), `principal` (staff, two-step), `school_admin` (staff, two-step), `office_staff`, `admissions_officer`, `accountant`, `teacher` (staff), `parent`, `student` (no web login). Lists: `STAFF_ROLE_CODES`, `TWO_STEP_ROLE_CODES`, `ALL_ROLE_CODES`.
- Permission codes (`PERMISSIONS` / `PERMISSION_CODES`, seeded; matrix in [db.md](db.md) "Seed data"): `schools.view`, `schools.manage`, `users.view`, `users.create`, `users.edit`, `users.disable`, `users.assign_roles`, `roles.view`, `roles.manage`, `students.view`, `students.create`, `students.edit`, `students.import`, `students.manage_documents`, `students.allocate_class`, `students.promote`, `students.transfer`, `parents.view`, `parents.create`, `parents.edit`, `parents.unlink`, `parents.invite`.

Exact error bodies:

```json
401 { "success": false, "error": { "code": "UNAUTHORIZED", "message": "Please log in to continue" } }
403 { "success": false, "error": { "code": "FORBIDDEN", "message": "You do not have permission to do this" } }
422 { "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Please check the highlighted fields", "fields": { "identifier": ["Enter your email or staff ID"] } } }
429 { "success": false, "error": { "code": "TOO_MANY_REQUESTS", "message": "Too many requests, please try again later" } }
423 { "success": false, "error": { "code": "ACCOUNT_LOCKED", "message": "There were 5 wrong passwords in a row. Try again at 10:45 AM, or reset your password to unlock now.", "details": { "unlockAt": "2026-12-01T05:15:00.000Z", "unlockTime": "10:45 AM", "lockMinutes": 5, "threshold": 5 } } }
```

`authMessages.alerts` holds the Figma titles and second lines (for example `lockedTitle`, `invalidCredentials`), filled by the frontend from `details` and the shared settings.

## UI/design references

See [figma.md](figma.md): AD-LOG-01 Login (5 states) and AD-LOG-02 Two-step verification (6 states). Forgot and reset password screens and the platform portal are not designed yet (AUTH-Q-002, AUTH-Q-004).

## Dependencies

- Foundation from SETUP.md step 2b (`authenticate`/`authorize` stubs, jwt, password, cookies utilities).
- No other module. Students and parents depend on auth.
- Future: an SMS provider and an email provider.

## Acceptance criteria

All met on 2026-12-03 (proof: `docs/execution/auth/TEST-CASES.md`). The forgot, reset, invitation and platform screens are not built (AUTH-Q-002, AUTH-Q-004), so those flows are proven through the API only.

- [x] The login page of `<slug>.<domain>` shows that school's branding and current academic session. An unknown slug shows the app's Not found page (a "school not found" screen is not designed).
- [x] A non-admin staff member with the right email or staff ID and password is signed in, and the Home page opens.
- [x] An admin-role account is not signed in after the password alone. A code is written to the server log, and the right code signs them in.
- [x] A wrong password and an unknown identifier give the same message.
- [x] The 5th wrong password in a row locks the account for 5 minutes. During the lock, even the right password shows the Locked message with the unlock time. After 5 minutes, login works again.
- [x] A wrong code shows the tries left. The 3rd wrong code ends the attempt. A code older than 5 minutes is refused as expired.
- [x] Resend is refused before 30 s and after 5 resends. After a resend, the older code is refused.
- [x] A disabled account, a parent or student account, and an admin without a mobile number get their messages only after the right password.
- [x] Without "Keep me logged in" the refresh cookie is a browser-session cookie and the session ends after 12 hours. With it, the session lasts 30 days.
- [x] Refresh rotates the token. Reusing an old refresh token revokes the chain and records an event.
- [x] Logout ends only the current sign-in session.
- [x] Forgot password always gives the same answer, and writes a link to the log only for an active staff account. The link works once and for 30 minutes, and a 4th request within an hour is not sent.
- [x] A reset sets the new password, unlocks the account and ends all its sign-in sessions.
- [x] `authenticate` and `authorize` / `requirePermission` return 401 and 403 in the shared shape. Data of another school is never returned.
- [x] Every security event in AUTH-BR-36 is recorded, with no secrets.
- [x] Every validation message is the same in the API response, the form and on screen.

## Tests and verification

- shared: schema tests for login, verify code, resend, forgot, reset and invitation (every rule, exact message), done in stage 4 (AUTH-TC-063..068).
- backend: service unit tests (lockout clock, code expiry, resend timing, rotation and reuse) and supertest integration tests on the `_test` database for every endpoint and error.
- frontend: RTL tests for AD-LOG-01 and AD-LOG-02 states with MSW.
- e2e: Playwright journeys (staff login, admin two-step reading the code from a test-only hook, lockout, logout) and message parity.
- All listed in `docs/execution/auth/TEST-CASES.md`.

## Open questions and assumptions

- AUTH-Q-001 (answered): lock length is 5 minutes, not the Figma 15. The Figma copy on AD-LOG-01 / Error and / Locked needs updating by the designer. Until then, the UI shows "5 minutes".
- AUTH-Q-002 (open, design): Forgot password and Set new password screens (AD-LOG-03, AD-LOG-04) have been asked from the designer. They block only the frontend part of the reset ticket.
- AUTH-Q-003 (assumed): after login, the existing Home page stands in for the Dashboard (AD-DSH-01).
- AUTH-Q-004 (open, design): the platform portal login for the super admin has no Figma frame. It blocks only its frontend (the backend is done, AUTH-009).
- Open item (developer, 2026-12-02, AUTH-009): super admin forgot/reset password: later. Forgot, reset and invitation stay school-only (404 on the platform host); a super admin who forgets the password has no self-service way back yet.
- Assumption (AUTH-009, review): a platform account without the `super_admin` role (active or disabled) gets 401 `INVALID_CREDENTIALS` and its right password counts as a wrong password (`login_failed`, can lock; the count is never reset by it); the platform SMS text `sms.twoStepCodePlatform` ("… your platform verification code …") is assumed wording.
- Assumption: the messages for disabled, not-staff and missing-mobile accounts use the existing "Login error" box of AD-LOG-01 / Error.
- Assumption: a two-step attempt expires 15 minutes after the password step (AUTH-BR-17).
- Stage 4 assumptions (2026-12-01, approved):
  - The branding route stays `GET /api/schools/current/branding` as in this spec and db.md (the stage-4 brief called it `/api/auth/branding`; either works, the developer chooses).
  - The first-password route is `POST /api/auth/invitation/accept` with `{ token, password, confirmPassword }`, the reset uses the same field names.
  - `ACCOUNT_LOCKED` is HTTP 423; a wrong or expired code and an ended attempt are 401; resend limits are 429; an invalid or expired link is 400 `LINK_INVALID`; every refresh failure, reuse included, is 401 `SESSION_EXPIRED`.
  - Validation messages without Figma copy: "Enter your email or staff ID" (like V-LOG-02), "Enter the 6-digit code", "The code must be 6 digits", the new-password and confirm messages, the no-mobile, attempts-exhausted, resend, link and session messages (marked "assumed" in `auth.messages.js`).
  - A malformed identifier (not an email, not a staff-ID format) is a 422 field error, not `INVALID_CREDENTIALS` (it reveals only the format, not whether an account exists).
  - Password "letter" means any Unicode letter, "number" means 0-9; 72 is also checked in UTF-8 bytes (bcrypt).
  - A completed reset or accepted invitation does not sign the person in; they log in again.
  - `requirePermission(...)` requires every listed permission; `req.user.permissions` is loaded from `role_permissions` by `requirePermission` (AUTH-006), not carried in the token.
  - Invitation link lifetime 72 hours (`AUTH_RULES.invitationLinkTtlHours`, from db.md) is a shared constant, not an env setting.
  - New env `APP_BASE_DOMAIN` and `DEFAULT_SCHOOL_SLUG` (DEC-002 needs a default school in development).
- Assumption: the Figma annotation for "Keep me logged in" ("tick to select; selected rows show the action bar") is a copy-paste error in the annotation; it is a plain checkbox.
