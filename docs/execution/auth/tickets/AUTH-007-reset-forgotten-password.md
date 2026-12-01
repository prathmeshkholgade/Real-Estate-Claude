# AUTH-007: Reset a forgotten password by emailed link (backend)

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-002, AUTH-005
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-09, 22, 24..28), §Interfaces; AUTH-Q-002
- **Figma:** none yet (AD-LOG-03, AD-LOG-04 not designed, AUTH-Q-002)

## What to build

A staff member who forgot their password gives their email or staff ID and always gets the same answer. If an active staff or super admin account exists, a single-use reset link is "emailed" (written to the server log in development and test). The link sets a new password that must differ from the current one; afterwards the account unlocks and every one of its sign-in sessions ends. This ticket extracts the reusable password-setting step (consume a hashed link token, check and hash the new password, save it) so AUTH-008 can use it without depending on the forgot/reset endpoints.

**Frontend: pending Figma approval (AUTH-Q-002).** No screens are built and no design is invented; the "Forgot password?" link on AD-LOG-01 is not wired until the screens exist.

## Acceptance criteria

- [ ] `POST /api/auth/password/forgot` always returns the same generic answer, for unknown, disabled and non-staff identifiers too.
- [ ] A link is created only for an active staff or super admin account; it expires after 30 minutes, works once, is stored only hashed, and a new request makes earlier links stop working.
- [ ] At most 3 reset requests per hour per account (more are silently ignored with the same answer), plus the per-IP limit.
- [ ] `POST /api/auth/password/reset` with a valid link sets the password, unlocks the account, revokes every sign-in session, and records "reset done".
- [ ] Errors: expired, used, unknown or other-school link returns 400 `LINK_INVALID`; the same password as the current one returns 422 on `password` with `password.sameAsCurrent`.
- [ ] Validation: password and confirm rules with the shared messages in `error.fields`.
- [ ] The reusable password-setting step is its own service function, used by this ticket and AUTH-008.
- [ ] The link is written to the log only outside production; the token never appears in a response.
- [ ] Tests: service unit tests; supertest for every case.

## Out of scope

- Forgot password and Set new password screens (pending Figma, AUTH-Q-002). Invitation acceptance (AUTH-008).

## Verification

<Filled when done.>
