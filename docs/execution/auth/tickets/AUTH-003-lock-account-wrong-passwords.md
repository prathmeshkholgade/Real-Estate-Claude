# AUTH-003: Lock the account after 5 wrong passwords

- **Status:** done (2026-12-02)
- **Module:** auth
- **Blocked by:** AUTH-002
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-08..11), §Interfaces; AUTH-Q-001
- **Figma:** AD-LOG-01 Login / Locked (289:15283), / Error (263:56)

## What to build

After 5 wrong passwords in a row (`AUTH_LOCK_THRESHOLD`) an account locks for 5 minutes (`AUTH_LOCK_MINUTES`). While locked, every login attempt, even with the right password, shows the Locked message with the unlock time in the school's time zone, and attempts during the lock do not extend it. A correct login resets the count. The lock lives in the common credential-verification step from AUTH-002, so it covers every password login: non-admin staff, school admins and principals (before their SMS step), and the super admin on the platform portal (AUTH-009 reuses it and tests it).

## Acceptance criteria

- [x] The 5th wrong password in a row locks the account; the response is 423 `ACCOUNT_LOCKED` with `details` (unlock time in the school's time zone, lock minutes, threshold).
- [x] During the lock the right password also returns 423, and the unlock time does not move.
- [x] After the lock time passes, the right password signs in (or proceeds to two-step for admin roles) and the count is reset.
- [x] A correct login before the threshold resets the count.
- [x] Lockout is covered for a non-admin staff account and for an admin-role account (principal or school_admin) at the password step; wrong two-step codes do not count (tested in AUTH-004).
- [x] Threshold and duration come from settings, not code constants (tested with other values).
- [x] A security event "account locked" is recorded.
- [x] UI: the AD-LOG-01 Locked state matches Figma ("5 minutes", AUTH-Q-001): Password and Log in disabled, Forgot password active, the unlock time shown.
- [x] Tests: service unit tests with a controlled clock; supertest; RTL; Playwright lockout journey.

## Out of scope

- Unlock by password reset (AUTH-007). Super admin lockout test (AUTH-009).

## Verification

### Backend (2026-12-01, not committed yet; criteria not ticked: frontend and e2e parts remain)

- Code: `backend/src/modules/auth/credentials.service.js` (`verifyCredentials` now holds the lockout; `accountLockedError`, `invalidCredentialsError(lockSettings)`; `now` and `lockSettings` injectable, default from `AUTH_LOCK_THRESHOLD` / `AUTH_LOCK_MINUTES`), `auth.repository.js` (`updateLockState(userId, decide)`: one transaction, `SELECT ... FOR UPDATE` on the users row first, then the `UPDATE users` and the events), new `backend/src/utils/time.js` (`formatClockTime(date, timeZone, { roundUp })`, reusable by AUTH-004 for "New code sent at {time}"). No migration, no shared change, no route change.
- Flow inside `verifyCredentials`: lookup → if `locked_until > now`: `login_refused_locked`, 423, no bcrypt, nothing changes → bcrypt (dummy hash for an unknown account) → unknown: `login_failed`, 401, no account touched → wrong password (or no password yet): `updateLockState` adds 1; at the threshold `locked_until = now + lockMinutes` (rounded up to the second), count back to 0 (db.md), events `login_failed` + `account_locked`, 423; otherwise 401 → right password: `updateLockState` resets count and an expired lock (re-checks the lock inside the transaction: a parallel request may have locked it after the lookup → 423).
- 423 body: `{ success: false, error: { code: 'ACCOUNT_LOCKED', message: <alerts.lockedText filled with {count} = threshold, {time} = unlockTime>, details: { unlockAt: <ISO UTC>, unlockTime: "10:45 AM", lockMinutes, threshold } } }`. `unlockTime` is in the portal school's `schools.time_zone` (`en-US`, 12-hour, plain space).
- Tests: AUTH-TC-153..166 in [TEST-CASES.md](../TEST-CASES.md): `lockout.service.test.js` (22 unit, controlled clock and settings), `utils/__tests__/time.test.js` (8), `lockout.routes.test.js` (13 supertest on `real_estate_claude_auth_test`, settings pinned to 5 / 5), `lockout.settings.routes.test.js` (1, settings 3 / 2 from the environment). `npm test -w backend`: 18 suites, 291 tests pass; `npm run check` passes.
- Assumptions (to confirm): (1) an account without a password yet (invitation pending) counts wrong passwords and can lock like any found account; (2) the 5th wrong password records both `login_failed` and `account_locked`; (3) an unlock time with seconds is shown as the next whole minute (for example 10:45:20 → "10:46 AM"), so trying again at the shown time works; `unlockAt` keeps the exact second; (4) on the platform portal (no school) the time is formatted in UTC until AUTH-009 decides (superseded by AUTH-009: Asia/Kolkata, developer 2026-12-02); (5) a disabled account locks like any other (its refusal still comes only after the right password); (6) during the lock bcrypt is skipped: the 423 already tells that the account exists, so the timing reveals nothing more.

### Frontend (2026-12-01, not committed yet; criteria not ticked)

- Code: `frontend/src/modules/auth/api/authApi.js` (`loginAlertOf` handles `ACCOUNT_LOCKED` through `lockedAlertOf`: title `formatMessage(authMessages.alerts.lockedTitle, { minutes: details.lockMinutes })`, body the API's `error.message` unchanged, `locked: { unlockAt }`), `frontend/src/modules/auth/pages/Login/Login.jsx` (Locked state). No new component, token, asset or shared change: the shared `Alert` (tone error), `PasswordInput` / `PrimaryButton` disabled variants and the existing icons cover the frame.
- Locked state (Figma 289:15283): the error alert above the fields with the two lines; Password, its Show password toggle and Log in disabled (the password value is kept, Figma shows it masked and grey); Email or staff ID, Keep me logged in and Forgot password stay active (Forgot password is still not wired: AUTH-007 waits for AUTH-Q-002). The unlock time shown is the server's `details.unlockTime` inside `error.message` (no conversion in the browser).
- Ends the Locked state (decided here, Figma and the ticket have no rule; assumption to confirm): (1) a timer at `details.unlockAt` (on the browser's clock) brings back Default (no alert, everything enabled); (2) any change to Email or staff ID ends it at once, because the lock belongs to one account. Without `unlockAt` only (2) applies; without `lockMinutes` the API message is the only line. To try the same account again during the lock the user reloads or edits the identifier; the server then answers 423 again (the journey below). Field error, Error and Loading behave as before.
- Figma check: `docs/execution/auth/screenshots/AUTH-003/` (`figma-AD-LOG-01-locked-1440x1000.png` and `login-locked-<size>.png` at 1440 x 1000, 1366 x 768, 1280 x 720, 375 x 812): 1440 matches (card 440 x 670 at y 165, alert 358 x 116); differences only "5 minutes" vs Figma's "15" (AUTH-Q-001), the spec markers and text anti-aliasing. No horizontal scroll at any size; 1280 x 720 scrolls 14 px vertically because the card (670 px) and its padding do not fit, as in the Error state.
- Tests: AUTH-TC-167..173 in [TEST-CASES.md](../TEST-CASES.md): `Login.locked.test.jsx` (10 RTL + MSW, fake timers), 1 manual Figma check. `npm test -w frontend`: all suites pass.

### Review fixes (backend, 2026-12-02, not committed yet)

1. Timing (AUTH-BR-04): an unknown identifier now runs the same `updateLockState` transaction with `userId` null: a lock-free SELECT of id 0, a lock-free stand-in SELECT for the UPDATE, the `login_failed` insert, COMMIT. Same statements as a wrong password of a known account (AUTH-TC-176 call shape, AUTH-TC-179 SQL statements).
2. Time zone: `formatClockTime` falls back to UTC when the zone is missing or invalid and logs `logger.warn({ timeZone })` (no personal data), so the 423 always goes out after the lock is committed (AUTH-TC-176, 177).
3. Env bounds: `AUTH_LOCK_THRESHOLD` 1..20 (policy cap, below the `TINYINT UNSIGNED` 255), `AUTH_LOCK_MINUTES` 1..1440; `backend/env.example` and `docs/ARCHITECTURE.md` updated (AUTH-TC-178).
4. Fresh clock: without an injected `now`, every time read is a new `new Date()`; the lock end and the lock re-check use the read taken inside the transaction (after bcrypt and the row lock). Tests inject `now` (fixed) or `clock` (a function) (AUTH-TC-176).
5. Deleted account: `updateLockState` hands `decide` a null row; the service answers 401 `INVALID_CREDENTIALS` and records `login_failed` without an account; it never continues to the sign-in (AUTH-TC-176).
6. Success path: no lockout transaction when the lookup read count 0 and no lock. With something to reset, the transaction re-checks the lock under the row lock (a parallel lock → 423). Accepted tiny race, commented in `verifyCredentials`: with a clean read, a lock committed by `threshold` parallel wrong passwords between the lookup and now lets this one right password through (AUTH-TC-155).
7. Concurrency: a right password in parallel with the 5th wrong one (3 runs) and the right password after the lock (AUTH-TC-180).
8. Docs: README AUTH-BR-04 accepted-risk note (lockout reveals that an account exists; anyone can lock an account; per-IP limit; per-identifier limit later). TEST-CASES AUTH-TC-176..180.
- `npm test -w backend`: 18 suites, 308 tests pass. `npm run check` passes.

### E2E (2026-12-01, not committed yet; criteria not ticked)

- Fixture: `E2E_STAFF_LOCKOUT` (`e2e.lockout@greenfield.example`, `GIS-E2E-0004`) in `e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs`, used only by the lockout journey, so the success accounts and `E2E_STAFF_FAILURES` are never locked. Reset every run: `e2e/global-setup.js` undoes and re-runs the fixture seeder, which deletes the rows and inserts them again with the column defaults (`failed_login_count` 0, `locked_until` NULL); verified by running `npm run test:e2e` twice in a row (the second run locks the account again from zero).
- `e2e/tests/auth/lockout.spec.js`: the journey (wrong passwords until `details.threshold`, 423 with the filled `lockedText`, the Locked alert on screen with the shared title and the body, the shown time equal to `details.unlockTime`, controls; then the right password on a fresh page during the lock: 423 with the same `unlockAt`, Locked again) and the Locked visual baselines at the four sizes (`lockout.spec.js-snapshots/login-locked-<size>-chromium-win32.png`, a stubbed 423 with the Figma time, because a real lock's time changes every run). Page object: `alertLines()`.
- Tests: AUTH-TC-174, 175. `npm run test:e2e` twice in a row: 31 passed both times.

### Review fixes (frontend/e2e, 2026-12-02, not committed yet)

1. Clock skew: the wait no longer uses the browser clock against `unlockAt`. `authApi.login` keeps the response's `Date` header and the arrival time (`transformErrorResponse`); `lockWaitMsOf` = `details.unlockAt` minus that `Date` (server time), or `details.lockMinutes` without a usable `Date` header (for example a cross-origin API that does not expose it), at least `MIN_LOCK_WAIT_MS` (1 s); the lock ends that long after the 423 arrived. Tests: browser 6 min ahead, 3 min behind, no `Date` header, `unlockAt` not after `Date` (AUTH-TC-183..186).
2. Identifier: the Locked state ends only when the identifier's normalized value (shared `loginSchema` identifier rule: trimmed, email lower-cased, staff ID upper-cased) differs from the submitted one; a trailing space, another case or an autofill of the same value keeps it (AUTH-TC-187; AUTH-TC-170 changed).
3. Enter: `onSubmit` returns without sending while locked (AUTH-TC-182; the e2e journey presses Enter in the identifier).
4. Focus: after a 423 the focus moves to Email or staff ID once the submit has settled (AUTH-TC-181; the e2e journey checks it; the visual test checks it and blurs it before the screenshot, baselines unchanged).
5. E2E retries: `e2e/fixtures/reset-account-lock.cjs` (refuses anything but the `*_test` database and any email that is not an e2e fixture account), run by `resetLockState()` in `e2e/fixtures/accountLock.js` at the start of the lockout journey and of the three `E2E_STAFF_FAILURES` tests; documented in the seeder comment (AUTH-TC-188, verified with `--repeat-each=2`).
- Tests: `Login.locked.test.jsx` 18 (was 10); AUTH-003 e2e spec once: 5 passed; full `npm run test:e2e` twice in a row: 31 passed both times; `npm run check` passes.
