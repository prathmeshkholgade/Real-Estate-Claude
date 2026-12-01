# AUTH-009: Sign in the super admin on the platform portal (backend)

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-004
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-01, 05, 08..18), §Interfaces; DEC-002; AUTH-Q-004
- **Figma:** none yet (platform portal not designed, AUTH-Q-004)

## What to build

On `admin.<domain>` the super admin logs in with email and password through the same credential-verification step as school accounts (AUTH-002), always followed by the SMS code (AUTH-004). School accounts are refused there, and the super admin cannot sign in on a school portal. Lockout applies exactly as for school accounts.

**Frontend: pending Figma approval (AUTH-Q-004).** No platform portal screen is built and no design is invented.

## Acceptance criteria

- [ ] On the platform host the lookup uses only super admin accounts (no school); a school account with the right password gets 401 `INVALID_CREDENTIALS`.
- [ ] The super admin always gets `two_step_required`, and the right code signs them in with `schoolId` null.
- [ ] Lockout: 5 wrong passwords lock the super admin account (423), tested.
- [ ] A super admin without a mobile gets 403 `NO_MOBILE`.
- [ ] Refresh and /me work for the super admin on the platform host.
- [ ] Tests: supertest for every case.

## Out of scope

- The platform portal screen (pending Figma, AUTH-Q-004). Super admin features beyond sign-in.

## Verification

<Filled when done.>
