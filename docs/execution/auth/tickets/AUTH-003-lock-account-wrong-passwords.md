# AUTH-003: Lock the account after 5 wrong passwords

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-002
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-08..11), §Interfaces; AUTH-Q-001
- **Figma:** AD-LOG-01 Login / Locked (289:15283), / Error (263:56)

## What to build

After 5 wrong passwords in a row (`AUTH_LOCK_THRESHOLD`) an account locks for 5 minutes (`AUTH_LOCK_MINUTES`). While locked, every login attempt, even with the right password, shows the Locked message with the unlock time in the school's time zone, and attempts during the lock do not extend it. A correct login resets the count. The lock lives in the common credential-verification step from AUTH-002, so it covers every password login: non-admin staff, school admins and principals (before their SMS step), and the super admin on the platform portal (AUTH-009 reuses it and tests it).

## Acceptance criteria

- [ ] The 5th wrong password in a row locks the account; the response is 423 `ACCOUNT_LOCKED` with `details` (unlock time in the school's time zone, lock minutes, threshold).
- [ ] During the lock the right password also returns 423, and the unlock time does not move.
- [ ] After the lock time passes, the right password signs in (or proceeds to two-step for admin roles) and the count is reset.
- [ ] A correct login before the threshold resets the count.
- [ ] Lockout is covered for a non-admin staff account and for an admin-role account (principal or school_admin) at the password step; wrong two-step codes do not count (tested in AUTH-004).
- [ ] Threshold and duration come from settings, not code constants (tested with other values).
- [ ] A security event "account locked" is recorded.
- [ ] UI: the AD-LOG-01 Locked state matches Figma ("5 minutes", AUTH-Q-001): Password and Log in disabled, Forgot password active, the unlock time shown.
- [ ] Tests: service unit tests with a controlled clock; supertest; RTL; Playwright lockout journey.

## Out of scope

- Unlock by password reset (AUTH-007). Super admin lockout test (AUTH-009).

## Verification

<Filled when done.>
