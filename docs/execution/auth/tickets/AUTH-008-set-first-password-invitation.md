# AUTH-008: Set a first password from an invitation (backend)

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-002
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-07, 38), §Interfaces (invitation accept); DEC-004 addendum (invitation school trigger); AUTH-Q-002
- **Figma:** none yet (pending Figma approval)

## What to build

A new staff account has no password. Its owner opens the single-use invitation link and sets their first password; after that they can log in. Invitation acceptance is its own business flow, not part of forgot/reset. It uses the reusable password-setting step; in the approved order AUTH-007 extracts that step first, and if this ticket were ever built first it extracts it instead. It never calls the forgot or reset endpoints. Sending invitations belongs to the later staff-management module, so tests create invitations directly.

**Frontend: pending Figma approval.** No screen is built and no design is invented.

## Acceptance criteria

- [ ] `POST /api/auth/invitation/accept` with a valid invitation link sets the first password; the person can then log in.
- [ ] The link lasts 72 hours, works once and is stored only hashed; a reset link is not accepted here, and an invitation link is not accepted by the reset endpoint.
- [ ] Errors: expired, used, unknown or other-school link returns 400 `LINK_INVALID`; an account that already has a password returns 400 `LINK_INVALID`.
- [ ] The inviter must be an account of the same school or a super admin (database trigger, tested through the service).
- [ ] Validation: password and confirm rules with the shared messages.
- [ ] Accepting does not sign the person in.
- [ ] Tests: service unit tests; supertest for every case.

## Out of scope

- Sending invitations (staff management module). The screen (pending Figma).

## Verification

<Filled when done.>
