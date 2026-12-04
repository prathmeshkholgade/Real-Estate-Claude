# auth: execution board

Prefix `AUTH`. Branch `feature/auth`. Spec: [docs/modules/auth/README.md](../../modules/auth/README.md). Module docs: [docs/modules/auth/](../../modules/auth/). Rules: [issue-tracker.md](../../agents/issue-tracker.md).

## Tickets

| ID  | Title | Status | Blocked by |
| --- | ----- | ------ | ---------- |
| [AUTH-001](tickets/AUTH-001-school-branding-on-portal.md) | Show the school's branding on its portal | done (2026-12-01) | – |
| [AUTH-002](tickets/AUTH-002-sign-in-staff-email-staff-id.md) | Sign in staff with email or staff ID | done (2026-12-01) | AUTH-001 |
| [AUTH-003](tickets/AUTH-003-lock-account-wrong-passwords.md) | Lock the account after 5 wrong passwords | done (2026-12-02) | AUTH-002 |
| [AUTH-004](tickets/AUTH-004-verify-admin-sms-code.md) | Verify admin sign-in with an SMS code | done (2026-12-02) | AUTH-002 |
| [AUTH-005](tickets/AUTH-005-refresh-and-logout.md) | Keep staff signed in, refresh and log out | done (2026-12-02) | AUTH-002 |
| [AUTH-006](tickets/AUTH-006-roles-permissions-and-me.md) | Protect routes by role and permission, and return /me | done (2026-12-02) | AUTH-005 |
| [AUTH-007](tickets/AUTH-007-reset-forgotten-password.md) | Reset a forgotten password by emailed link (backend; frontend pending Figma) | done (2026-12-02) | AUTH-002, AUTH-005 |
| [AUTH-008](tickets/AUTH-008-set-first-password-invitation.md) | Set a first password from an invitation (backend; frontend pending Figma) | done (2026-12-02) | AUTH-002 |
| [AUTH-009](tickets/AUTH-009-super-admin-platform-portal.md) | Sign in the super admin on the platform portal (backend; frontend pending Figma) | done (2026-12-02) | AUTH-004 |
| [AUTH-010](tickets/AUTH-010-full-auth-journeys-e2e.md) | Run the full auth journeys end to end | done (2026-12-03) | AUTH-003, 004, 006, 007, 008, 009 |

Approved 2026-12-01. Built strictly one at a time in this order: 001 → 002 → 003 → 004 → 005 → 006 → 007 → 008 → 009 → 010 (the "Blocked by" column shows the real dependencies; the order is stricter). Lockout lives in the one credential-verification step (AUTH-002), so it covers non-admin staff, school admins and principals before their SMS step, and the super admin (tested in AUTH-003 and AUTH-009). AUTH-008 depends only on AUTH-002: it reuses the password-setting step that AUTH-007 extracts, not the forgot/reset flow.

## Open questions

| ID | Question | Blocks |
| -- | -------- | ------ |
| [AUTH-Q-002](questions/AUTH-Q-002-forgot-reset-screens.md) | Forgot password and Set new password screens are not designed | reset frontend |
| [AUTH-Q-004](questions/AUTH-Q-004-platform-portal-design.md) | The super admin's platform portal login has no Figma frame | super admin frontend |

Answered or assumed: [AUTH-Q-005](questions/AUTH-Q-005-grandparent-relationship-value.md) (Grandmother/Grandfather everywhere), [AUTH-Q-001](questions/AUTH-Q-001-lock-duration-figma-copy.md) (lock is 5 minutes), [AUTH-Q-003](questions/AUTH-Q-003-landing-page-placeholder.md) (Home page placeholder).

## Open items

| Item | Decided | Covered meanwhile |
| ---- | ------- | ----------------- |
| E2E journey "a page needing a role the person lacks is not reachable" (AUTH-010) | Deferred by the developer (2026-12-02) to the first role-gated page: the students/parents module adds it | RTL AUTH-TC-312..319 (`ProtectedRoute`), backend `authorize` / `requirePermission` tests |
| The inviter is not on the `invitation_sent` event (DB review, 2026-12-03) | Needs a migration, not done. Recommended together with staff management: `auth_events.actor_user_id` (nullable FK to `users`, ON DELETE SET NULL, with an index) and `trg_auth_events_same_school` extended to check it | `password_reset_tokens.requested_by_user_id` holds the inviter until the link row is purged |
| Auth's format CHECKs accept a line break at the end (students database review, 2026-12-03) | Developer, 2026-12-03: recorded only, auth's tables are not changed now. In MySQL `$` also matches before a final line break; the fix is `\z` in a new migration. All 8 rules that end in `$`: `chk_users_mobile_format`, `chk_users_staff_id_format`, `chk_schools_slug_format`, `chk_schools_code_format`, `chk_roles_code_format`, `chk_permissions_code_format`, `chk_auth_events_reason_format` and `chk_schools_primary_color`. The last one is safe in practice, because the column holds exactly 7 characters | JavaScript's `$` does not match there, so the Joi rules refuse such values. Only a script or seeder that skips Joi could store one |
| No distinct revoke reason for "replaced by a new login" (DB review, 2026-12-03) | Needs a migration, not done: append a value to the `sign_in_sessions.revoke_reason` ENUM and to the shared `SIGN_IN_SESSION_REVOKE_REASONS` | Such a session is stored as `logout`, without a `logout` event (`docs/modules/auth/db.md` `sign_in_sessions`) |

## Decisions

| ID | Decision |
| -- | -------- |
| DEC-002 (project) | Many schools on one platform, found by subdomain |
| DEC-003 (project) | One account table for every sign-in identity |
| DEC-004 (project) | How the auth schema enforces its rules in MySQL |
