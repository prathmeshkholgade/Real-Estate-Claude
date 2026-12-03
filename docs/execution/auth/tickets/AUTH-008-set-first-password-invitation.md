# AUTH-008: Set a first password from an invitation (backend)

- **Status:** done (2026-12-02; backend; frontend pending Figma)
- **Module:** auth
- **Blocked by:** AUTH-002
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-07, 38), §Interfaces (invitation accept); DEC-004 addendum (invitation school trigger); AUTH-Q-002
- **Figma:** none yet (pending Figma approval)

## What to build

A new staff account has no password. Its owner opens the single-use invitation link and sets their first password; after that they can log in. Invitation acceptance is its own business flow, not part of forgot/reset. It uses the reusable password-setting step; in the approved order AUTH-007 extracts that step first, and if this ticket were ever built first it extracts it instead. It never calls the forgot or reset endpoints. Sending invitations belongs to the later staff-management module, so tests create invitations directly.

**Frontend: pending Figma approval.** No screen is built and no design is invented.

## Acceptance criteria

- [x] `POST /api/auth/invitation/accept` with a valid invitation link sets the first password; the person can then log in.
- [x] The link lasts 72 hours, works once and is stored only hashed; a reset link is not accepted here, and an invitation link is not accepted by the reset endpoint.
- [x] Errors: expired, used, unknown or other-school link returns 400 `LINK_INVALID`; an account that already has a password returns 400 `LINK_INVALID`.
- [x] The inviter must be an account of the same school or a super admin (database trigger, tested through the service).
- [x] Validation: password and confirm rules with the shared messages.
- [x] Accepting does not sign the person in.
- [x] Tests: service unit tests; supertest for every case.

## Out of scope

- Sending invitations (staff management module). The screen (pending Figma).

## Verification

### Backend (2026-12-02)

- Route (`backend/src/modules/auth/auth.routes.js`): `POST /api/auth/invitation/accept`, `authLimiter` → `resolvePortal` → `requireSchoolPortal` → `validate({ body: acceptInvitationSchema })` → `controller.acceptInvitation`. 200 `{ success: true, data: { message: authMessages.success.passwordSet } }`, no cookie, no session (no auto-login). 400 `LINK_INVALID` for an unknown, used, superseded, expired (72 h), other-school or reset-purpose link, and for an account that already has a password, is disabled or has no staff role (parent/student: developer decision 2026-12-02); 422 `VALIDATION_ERROR` with the shared messages; 404 `SCHOOL_NOT_FOUND`; 429. The reset endpoint still refuses an invitation link (AUTH-TC-344, again in AUTH-TC-357).
- `invitation.service.js`:
  - `createInvitation({ userId, requestedByUserId, context?, now?, clock?, ttlHours?, email?, logger? }) -> { linkId, link, expiresAt }` (no public route; for the staff-management module and tests). One transaction (`passwordLink.repository.js` `createInvitationLink`: users row of the invited account locked first, its school read, the earlier live link of any purpose found with a plain read and `superseded` by primary key, then the INSERT): purpose `invitation`, `AUTH_RULES.invitationLinkTtlHours` (72 h), only `hashToken(token)` stored, `requested_by_user_id`, `requested_ip`; link `<scheme>://<slug>.<APP_BASE_DOMAIN>[:APP_PUBLIC_PORT]/accept-invitation?token=…` (`buildSchoolLink`). After the commit: the email (log-only sender outside production), then `invitation_sent` (user = invited account, school = its school). Errors: 404 `NOT_FOUND` for an unknown or platform account, or an inviter of another school / unknown inviter (`trg_password_reset_tokens_same_school` through `mapAuthDbError`; a super admin inviter is allowed; the whole transaction rolls back); a failed email withdraws the link (`withdrawResetLink`, the superseded link pending again), logs without personal data, records no event and throws 500 `INTERNAL_ERROR`; TypeError for non-integer ids.
  - `acceptInvitation({ portal, body, context, … })`: `setPasswordFromLink({ purpose: 'invitation', eventType: 'invitation_accepted', firstPassword: true, userChanges: { failedLoginCount: 0, lockedUntil: null } })`.
- `setPasswordFromLink` got one option, `firstPassword` (default false): an account that already has a password is refused with `LINK_INVALID`, checked lock-free and again under the users-row lock. The reset path is unchanged.
- Test hook: `GET /api/test/invitation/latest-link/:email` -> `{ link, token, sentAt }` (same NODE_ENV=test + ENABLE_TEST_HOOKS + loopback guards; the latest email holding an invitation link, a later reset email does not hide it).
- Shared additions (messages only, no schema change): `authMessages.email.invitationSubject` / `invitationText` (assumed wording, `{schoolShortName}`, `{hours}`, `{link}`).
- Tests: AUTH-TC-352..358 (42 tests: `invitation.service.test.js` 19, `invitation.routes.test.js` 22, `testHooks.test.js` 1). `npm test -w backend` 654/654; `npm run check` passes.

### Review fixes (backend, 2026-12-02)

- Fix 1 (lead decision 2026-12-02: the refusals are internal, no public route): `createInvitation` refuses in `decide()`, on the locked row, before any write, supersede or send: 409 `CONFLICT` for an account that already has a password (its live reset link stays pending); 404 `NOT_FOUND` for an unknown or platform account, no email address, not active, no staff role, or an inactive school. `createInvitationLink` now reads the role codes inside the transaction.
- Fix 2: forgot for an invited password-less account answers the generic 200, sends no reset email and leaves the invitation pending and usable (tested).
- Fix 3: a failing `invitation_sent` INSERT after a delivered email is logged without personal data and never turns the delivered invitation into a 500.
- Fix 4: `auth_events` has no column for the inviter (only `user_id`, `school_id`, `reason`, `ip_address`, `user_agent`; checked in the migration). The inviter is kept on the link (`password_reset_tokens.requested_by_user_id`, SET NULL when the inviter is deleted). Recording it on the event would need a migration: gap documented, not done.
- Fix 5: test titles that overclaimed corrected (the supersede test now really supersedes a reset link; the refusals test names what it covers and where `used` and the 72-hour edge are tested); the withdrawn link's real token is asserted absent from the logs (unit and DB); the test hook is tested in both orders.
- Fix 6: unit test for roles turning parent-only between the first check and the lock (LINK_INVALID).
- Fix 7: `setPasswordFromLink` comment reworded (30 minutes reset, 72 hours invitation); `withdrawResetLink` documented as purpose-agnostic (not renamed, to keep the AUTH-007 callers and mocks unchanged); the redundant `user.schoolId !== school.id` check removed.
- Tests: AUTH-TC-359..362 (12 tests; backend 654 -> 666); AUTH-TC-352, 354, 357, 358 changed. `npm test -w backend` 666/666; `npm run check` passes.

### Assumptions and open points

- Email wording (`authMessages.email.invitationSubject` / `invitationText`) kept, marked assumed, as AUTH-007's reset email (the developer decision for the reset email applies; lead 2026-12-02).
- No session is revoked on accept: a password-less account has none today. If staff management ever clears a password to re-invite, it must revoke the sessions itself (or pass `revokeReason`).
- The trigger and FK check take a shared lock on the inviter's users row: two admins inviting each other's accounts at the same moment could deadlock; rare, and the 1213 retry covers it.
- A failed `invitation_sent` event after a delivered email is only logged (review fix 3).
- The screen path `/accept-invitation` is assumed (no Figma frame yet).
- Accepting clears the lockout counters (as a reset does, AUTH-BR-09), so a password-less account locked by wrong tries can log in right after accepting. Assumed.
- createInvitation refuses unusable targets (review fix 1; 409 `CONFLICT` for an existing password, 404 `NOT_FOUND` otherwise, lead decision 2026-12-02); the acceptance checks again (the account may change after its invitation). It does not check the inviter's `users.create` permission (db.md "Rules for services"): the staff-management route must do that.
- A failed invitation email throws 500 (`INTERNAL_ERROR`) instead of answering success as forgot does: the inviter must learn it failed. No `invitation_sent` event is recorded for a failed send.

### Frontend

Pending Figma. No screen built.
