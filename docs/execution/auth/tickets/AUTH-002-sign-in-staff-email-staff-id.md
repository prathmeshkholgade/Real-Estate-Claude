# AUTH-002: Sign in staff with email or staff ID

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-001
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-03..07, 13, 19, 20, 36, 38), §Interfaces; DEC-002, DEC-003; db.md "Rules for services"
- **Figma:** AD-LOG-01 Login / Default (263:2), / Field error (289:15225), / Error (263:56), / Loading (263:114)

## What to build

A staff member types their email or staff ID and password on their school's login page. This ticket builds the one common credential-verification flow for school accounts: find the account in the host's school, check the password, then decide what happens next. A staff member without an admin role is signed in and lands on Home. An account with an admin role (principal, school_admin) is never signed in by the password alone: the flow stops at the "two-step required" decision point, which AUTH-004 completes with the SMS code. Lockout (AUTH-003), two-step (AUTH-004) and the platform portal (AUTH-009) reuse this same verification step; password checking is written once.

## Acceptance criteria

- [ ] One credential-verification service is used by every password login (school portal now, platform portal in AUTH-009); no other code checks passwords.
- [ ] A non-admin staff account with the right password is signed in: a sign-in session is created, the access token (with `schoolId`) is returned in the body, the refresh token is set only as the httpOnly cookie and stored hashed; the session lasts 12 h (browser-session cookie) or 30 days with "Keep me logged in".
- [ ] An admin-role account with the right password receives no tokens and no session from this ticket (tested); the response follows the contract's two-step branch once AUTH-004 adds the challenge.
- [ ] Errors: unknown identifier and wrong password both return 401 `INVALID_CREDENTIALS` with the same message (AUTH-BR-04); an account without a password yet (invitation pending) gets the same 401.
- [ ] Errors: after the right password, disabled returns 403 `ACCOUNT_DISABLED`, no staff role returns 403 `NOT_STAFF` (with the school short name), admin without mobile returns 403 `NO_MOBILE`.
- [ ] An account of another school, or a super admin, cannot sign in on a school portal (401 `INVALID_CREDENTIALS`).
- [ ] Validation: identifier and password reject empty, too long and malformed input with the shared messages; the API `error.fields` and the form show the same text.
- [ ] The sign-in routes have the per-IP `authLimiter` from AUTH-001 (`AUTH_RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW_MS`, key `req.ip` following `TRUST_PROXY`); exceeding it returns 429 `TOO_MANY_REQUESTS` with the shared body (supertest on the login route).
- [ ] Security events are recorded for success, failure and each refusal, with school, IP and browser; never the password.
- [ ] UI: the AD-LOG-01 Default, Field error, Error and Loading states match Figma; refusal messages use the Error alert (assumed in figma.md); access token and user kept only in the Redux auth slice; success opens Home.
- [ ] Tests: shared schema tests exist (stage 4); service unit tests; supertest for every case above; RTL with MSW; Playwright for the happy path and one validation-message parity check.

## Out of scope

- Lockout (AUTH-003), the two-step challenge and screen (AUTH-004), refresh and logout (AUTH-005), Forgot password link target (AUTH-007, frontend pending Figma).

## Verification

<Filled when done.>
