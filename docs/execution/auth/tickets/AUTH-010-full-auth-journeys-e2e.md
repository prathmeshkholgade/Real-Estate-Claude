# AUTH-010: Run the full auth journeys end to end

- **Status:** done (2026-12-03; the role-gating journey is deferred by the developer)
- **Module:** auth
- **Blocked by:** AUTH-003, AUTH-004, AUTH-006, AUTH-007, AUTH-008, AUTH-009
- **Cites:** docs/modules/auth/README.md §Acceptance criteria, §Tests and verification
- **Figma:** AD-LOG-01, AD-LOG-02 (all states)

## What to build

The final integration and regression suite for auth (stage 8): Playwright journeys that cross tickets, run against the seeded test database, plus a sweep that every auth form shows the shared validation messages on screen. Each earlier ticket keeps its own tests; this ticket proves they work together.

## Acceptance criteria

- [x] Journey: staff login with "Keep me logged in", reload keeps them signed in, logout signs them out.
- [x] Journey: admin login, code from the test-only hook, wrong code shows tries left, right code opens Home.
- [x] Journey: 5 wrong passwords lock the account and the Locked state shows the unlock time.
- [ ] Journey: a page needing a role the person lacks is not reachable. **Deferred (developer 2026-12-02)** to the first role-gated page (the students/parents module adds the e2e journey); covered meanwhile by RTL AUTH-TC-312..319 and the backend `authorize`/`requirePermission` tests.
- [x] API journeys for forgot/reset and invitation (no screens yet) run through the API in the same suite.
- [x] Parity sweep: every auth form field rejects invalid input with the exact shared message on screen.
- [x] Visual check: AD-LOG-01 and AD-LOG-02 states compared with the Figma screenshots at 1440, plus 1366x768 and 375x812 layout checks.
- [x] The whole suite passes twice in a row (no flakiness).

## Out of scope

- Screens pending Figma (AUTH-Q-002, AUTH-Q-004).

## Verification

### E2E (ui-implementer, 2026-12-02)

- Reused, not duplicated: the per-ticket specs keep their checks (`login`, `lockout`, `twoStep`, `session`, `protectedRoute`, `branding`); the page objects `LoginPage` / `TwoStepPage`, `latestCode`, `resetLockState`, `portal.js` and the existing 24 baselines (AD-LOG-01 Default, Field error, Error, Locked; AD-LOG-02 Default, Wrong code at 1440x1000, 1366x768, 1280x720, 375x812) are reused.
- Journeys (`e2e/tests/auth/journeys.spec.js`, real API): staff Keep me logged in -> reload -> Log out -> `/` closed (AUTH-TC-376); admin password -> code from the test hook -> wrong code (tries left) -> right code -> Home -> reload -> `/me` (AUTH-TC-377); 5 wrong passwords -> Locked with the unlock time -> forgot/reset unlocks -> the new password opens Home (AUTH-TC-378).
- Role gating: no product page needs a role yet (Home is open to every staff role) and no test-only route is added to the app, so it stays covered by RTL (AUTH-TC-312..319) and by the API's `authorize`/`requirePermission` in Jest; e2e proves that signed-out people never reach `/` (AUTH-TC-376, `protectedRoute.spec.js`).
- API journeys (`e2e/tests/auth/apiJourneys.spec.js`, Host header straight to the API): forgot -> reset (link from the test hook; old password fails, both old sessions end, single use; AUTH-TC-379); invitation -> accept -> login (the REAL `createInvitation`, run by the test-only fixture `e2e/fixtures/create-invitation.mjs`, which refuses non-`_test` databases and non-fixture accounts; AUTH-TC-380); platform portal: super admin on `admin.localhost` -> code -> `/me` with `school: null`, its token refused on a school host, a school account refused on the platform, forgot 404 there (AUTH-TC-381).
- Parity sweep (`e2e/tests/auth/paritySweep.spec.js`): every identifier, password and code rule not already proven on screen, client and server, exact shared message under the field (AUTH-TC-382..384).
- Visual: the missing states added to their own specs, at the four sizes (20 new baselines): AD-LOG-01 Loading (`login.spec.js`), AD-LOG-02 Verifying, Success, Code expired, Resend (`twoStep.spec.js`; Resend with the browser zone fixed to Asia/Kolkata). The 1440 baselines were compared with the AUTH-002/AUTH-004 screenshots checked against Figma (`docs/execution/auth/screenshots/`); no new Figma comparison.
- Fixtures: seven accounts added to `e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs` (`E2E_STAFF_JOURNEY`, `E2E_ADMIN_JOURNEY`, `E2E_STAFF_LOCK_RESET`, `E2E_STAFF_RESET`, `E2E_STAFF_INVITED` without a password, `E2E_ADMIN_SWEEP`, and the platform account `E2E_SUPER_ADMIN`); `restoreAccount()` (`accountLock.js`, `reset-account-lock.cjs --password`) gives a changed password back at the start of each attempt; `reset-greenfield-activity.cjs` also clears the platform fixture's events and sign-in rows; `testHooks.js` (`latestResetLink`), `invitation.js`, `portal.js` `apiRequestWithHost`.
- Hardening (STATUS follow-up): `LoginPage.waitForBranding` waits up to `FIRST_LOAD_MS` (15 s) for the school name instead of the default 5 s; a branding that never arrives still fails. Measured 2026-12-02 on a freshly started API: `/api/health` ready after 2.1-3.2 s; the first branding GETs 9-18 ms (then 2-4 ms); 4 logins at once 320-339 ms (bcrypt), then 74-88 ms each. Freshly started Vite + API, 4 browser pages at once: `/login` DOM loaded 1.05-1.08 s, branding answer 1.16-1.20 s, school name visible 1.24-1.29 s (warm: 0.88-0.91 s). Neither the 5 s branding wait nor the earlier 5-15 s first logins were reproduced; the cause was most likely CPU contention between workers, Vite and bcrypt, not the API. No backend change.
- Runs: the full e2e suite (80 tests) passed three times in a row (1.8 min, 1.8 min, 1.7 min); after formatting the new specs ran again (9 passed). `npm run check`: shared 141, backend 730, frontend 214 tests pass; lint, prettier and build pass.
- Test cases: AUTH-TC-376..389 and the "Not tested" list in `docs/execution/auth/TEST-CASES.md`.

### Review fixes (qa-reviewer, e2e, 2026-12-02)

1. Flake risk: the wrong-code and Locked checks in `journeys.spec.js` wait for the screen (`aria-invalid`, alert visible, `expect.poll`) instead of reading it right after the response.
2. Own fixture accounts: `E2E_ADMIN_INVITER` sends the invitation and `E2E_STAFF_PLATFORM_PROBE` is the school account refused on `admin.localhost` (no account borrowed from another journey); the seeder header now says it also holds a platform super admin and a password-less account.
3. Comments fixed (`twoStep.spec.js` Resend time zone, `paritySweep.spec.js` header); `test.use({ timezoneId })` moved into the nested describe "visual states (stubbed answers)", which also says the stubs cover layout only.
4. Stubs: the Success stub's user has the shape of a real verify answer (copied from the e2e API: school user with permissions and a school object); the Code expired stub is the real body built from `ERROR_CODES.TWO_STEP_CODE_EXPIRED`.
5. `FIRST_LOAD_MS` renamed `BRANDING_LOAD_MS` (it bounds every `waitForBranding`); the AUTH-010 login and two-step bounds were cut to 10 s and put back to 30 s on 2026-12-03 (see "Final runs").
6. `reset-account-lock.cjs` throws when the number of fixture accounts found differs from the emails given, and when a password is not restored; the fixture scripts print only the error code for driver or database errors (their own errors keep their message).
7. Cleanup: `apiRequestWithHost` sends `User-Agent: real-estate-e2e`; `reset-greenfield-activity.cjs` deletes the account-less events (school and user NULL) with that user agent.
8. Parity sweep: server cases for a wrong JSON type and a missing key (identifier, password, code); AUTH-TC-376 checks the 30-day cookie within +/- 2 minutes.
- Role-gating criterion deferred (developer 2026-12-02), recorded above and in the board's open items.
- Tests: AUTH-TC-376, 380, 381, 383, 384, 387, 388 changed; AUTH-TC-390 added. Full e2e suite: run on 2026-12-03, see "Final runs". `npm run check`: passes (shared 141, backend 730, frontend 214 tests; lint, prettier, build).

### Final runs (lead, 2026-12-03)

- One full run failed twice in `journeys.spec.js`: four logins at once got no answer within the 10 s bound and then finished together (the pattern AUTH-005 had reported as 5-15 s first logins). A read-only monitor during six more runs of the affected specs showed unrelated accounts' transactions waiting in COMMIT ("waiting for handler commit", a pending disk sync), for 1-2 s, and no login blocked by another. The 10 s stall itself did not come back while the monitor ran, so a slow disk on the development machine is the likely cause, not a proven one; the "CPU contention" guess above is superseded. The login bounds are 30 s again, as in `session.spec.js`.
- `/code-review` of the module found six issues, fixed with AUTH-TC-399..404 (STATUS.md).
- On the final code: `npm run check` passes (shared 142, backend 750, frontend 219 tests); the full e2e suite passed twice in a row (80 of 80, 2.4 and 2.0 min).
