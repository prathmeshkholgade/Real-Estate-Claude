# AUTH-010: Run the full auth journeys end to end

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-003, AUTH-004, AUTH-006, AUTH-007, AUTH-008, AUTH-009
- **Cites:** docs/modules/auth/README.md §Acceptance criteria, §Tests and verification
- **Figma:** AD-LOG-01, AD-LOG-02 (all states)

## What to build

The final integration and regression suite for auth (stage 8): Playwright journeys that cross tickets, run against the seeded test database, plus a sweep that every auth form shows the shared validation messages on screen. Each earlier ticket keeps its own tests; this ticket proves they work together.

## Acceptance criteria

- [ ] Journey: staff login with "Keep me logged in", reload keeps them signed in, logout signs them out.
- [ ] Journey: admin login, code from the test-only hook, wrong code shows tries left, right code opens Home.
- [ ] Journey: 5 wrong passwords lock the account and the Locked state shows the unlock time.
- [ ] Journey: a page needing a role the person lacks is not reachable.
- [ ] API journeys for forgot/reset and invitation (no screens yet) run through the API in the same suite.
- [ ] Parity sweep: every auth form field rejects invalid input with the exact shared message on screen.
- [ ] Visual check: AD-LOG-01 and AD-LOG-02 states compared with the Figma screenshots at 1440, plus 1366x768 and 375x812 layout checks.
- [ ] The whole suite passes twice in a row (no flakiness).

## Out of scope

- Screens pending Figma (AUTH-Q-002, AUTH-Q-004).

## Verification

<Filled when done.>
