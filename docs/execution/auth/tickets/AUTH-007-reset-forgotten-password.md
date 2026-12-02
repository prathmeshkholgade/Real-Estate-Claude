# AUTH-007: Reset a forgotten password by emailed link (backend)

- **Status:** done (2026-12-02; backend; frontend pending Figma AUTH-Q-002)
- **Module:** auth
- **Blocked by:** AUTH-002, AUTH-005
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-09, 22, 24..28), §Interfaces; AUTH-Q-002
- **Figma:** none yet (AD-LOG-03, AD-LOG-04 not designed, AUTH-Q-002)

## What to build

A staff member who forgot their password gives their email or staff ID and always gets the same answer. If an active staff or super admin account exists, a single-use reset link is "emailed" (written to the server log in development and test). The link sets a new password that must differ from the current one; afterwards the account unlocks and every one of its sign-in sessions ends. This ticket extracts the reusable password-setting step (consume a hashed link token, check and hash the new password, save it) so AUTH-008 can use it without depending on the forgot/reset endpoints.

**Frontend: pending Figma approval (AUTH-Q-002).** No screens are built and no design is invented; the "Forgot password?" link on AD-LOG-01 is not wired until the screens exist.

## Acceptance criteria

- [x] `POST /api/auth/password/forgot` always returns the same generic answer, for unknown, disabled and non-staff identifiers too.
- [x] A link is created only for an active staff or super admin account; it expires after 30 minutes, works once, is stored only hashed, and a new request makes earlier links stop working.
- [x] At most 3 reset requests per hour per account (more are silently ignored with the same answer), plus the per-IP limit.
- [x] `POST /api/auth/password/reset` with a valid link sets the password, unlocks the account, revokes every sign-in session, and records "reset done".
- [x] Errors: expired, used, unknown or other-school link returns 400 `LINK_INVALID`; the same password as the current one returns 422 on `password` with `password.sameAsCurrent`.
- [x] Validation: password and confirm rules with the shared messages in `error.fields`.
- [x] The reusable password-setting step is its own service function, used by this ticket and AUTH-008.
- [x] The link is written to the log only outside production; the token never appears in a response.
- [x] Tests: service unit tests; supertest for every case.

## Out of scope

- Forgot password and Set new password screens (pending Figma, AUTH-Q-002). Invitation acceptance (AUTH-008).

## Verification

### Backend (2026-12-02)

- Routes (`backend/src/modules/auth/auth.routes.js`): `POST /api/auth/password/forgot` and `POST /api/auth/password/reset`, each `authLimiter` → `resolvePortal` → `requireSchoolPortal` → `validate({ body })` → controller.
- `passwordReset.service.js`: `forgotPassword` (always `{ message: success.forgotPassword }`; one lookup + one transaction of the same statement kinds for every case), `resetPassword` (through the reusable step; unlocks, revokes every session with `password_reset`, `password_reset_completed`; no auto-login).
- Reusable step for AUTH-008 (`passwordLink.service.js`, independent of the endpoints): `setPasswordFromLink({ portal, token, password, purpose, eventType, revokeReason?, userChanges?, context?, now?, clock?, hash?, isCurrent? }) -> { userId, at, revokedSessions }`; also `newLinkToken()`, `buildSchoolLink({ school, path, token })`, `linkInvalidError()`, `sameAsCurrentError()`. The current-password check is `isCurrentPassword` in `credentials.service.js` (every password comparison stays in that file, AUTH-TC-148).
- Data access (`passwordLink.repository.js`): `requestResetLink`, `findLinkByTokenHash`, `consumeLink`; users row locked first, the pending link, the hourly count and the sessions found with plain reads and changed by primary key (gap-lock pattern), retry once on 1213. (Changed by the review fixes: the email is now sent after the commit, see below.)
- Test hook: `GET /api/test/password/latest-reset-link/:email` -> `{ link, token, sentAt }` (same NODE_ENV=test + ENABLE_TEST_HOOKS + loopback guards).
- Shared additions: `authMessages.email.resetPasswordSubject` / `resetPasswordText` (assumed wording), `PASSWORD_RESET_REQUEST_REASONS` (`account_disabled`, `not_staff`, `no_password`).
- Tests: AUTH-TC-336..346 (39 tests). `npm test -w backend` 595/595; `npm run check` passes.

### Review fixes (backend, 2026-12-02)

- D1 links: `<scheme>://<slug>.<APP_BASE_DOMAIN>[:APP_PUBLIC_PORT]/reset-password?token=…`; https in production, http elsewhere; new optional env `APP_PUBLIC_PORT` (1-65535, empty = none), in `env.js`, `backend/env.example`, `docs/ARCHITECTURE.md`.
- D2 email failure: forgot always answers the generic 200. The link transaction commits first; the email is sent after the commit; if it fails, `withdrawResetLink` (users row first) deletes the new link and makes the superseded one pending again, the failure is logged without personal data, and `password_reset_requested` is recorded with the new reason `email_failed` (`PASSWORD_RESET_REQUEST_REASONS.EMAIL_FAILED`). Every event of forgot is now recorded after the commit (same statement kinds for every case, AUTH-TC-341). README AUTH-BR-24 notes that a real provider must send through a queue.
- Fix 1: a reset (any `setPasswordFromLink` with `revokeReason`) also ends the pending two-step attempt (`superseded`, `two_step_attempt_ended`). `writeSignIn` refuses a password login whose checked password (`passwordStamp`, SHA-256 of hash + `password_changed_at`, `utils/passwordStamp.js`) differs from the locked row: 401 `INVALID_CREDENTIALS`, nothing written (no event: the refusal rolls back with the sign-in).
- Fix 2: the link, the account's status and staff role are checked before any current-password comparison. Not done: ending a link after N `sameAsCurrent` answers (needs a counter column or a new event type, i.e. a migration); accepted because only a holder of a live link (the account's email) can ask, and the link expires in 30 minutes.
- Fix 5: the test hook returns the latest email that holds a reset link (`outbox.latest(channel, to, matches)`); emails reach the outbox only after the commit.
- Tests: AUTH-TC-347..351 (17 tests; backend 595 -> 612); AUTH-TC-336, 341, 346 changed. `npm test -w backend` 612/612; `npm run check` passes.

### Assumptions and notes for later tickets

- Email wording (`authMessages.email.resetPasswordSubject` / `resetPasswordText`) kept, marked assumed (D3).
- A disabled or no-longer-staff account cannot use its link (`LINK_INVALID`).
- Super admin reset is deferred to AUTH-009 (school portal only now): AUTH-009 must extend `setPasswordFromLink` (and `forgotPassword`) for the platform portal (lookup on school key 0, events with `school_id` NULL, the super admin role instead of a staff role, a link host for the platform portal).
- AUTH-008 reuses `setPasswordFromLink` with `purpose: 'invitation'`, `eventType: 'invitation_accepted'`; it still needs an invitation-creation counterpart of `requestResetLink` (`purpose: 'invitation'`, `requestedByUserId`, 72-hour lifetime, no hourly limit) and its own outbox hook.

### Frontend

Pending Figma (AUTH-Q-002). No screens built.
