# auth: status

Last updated: 2026-12-02 (AUTH-007 done)

## Now

- Stage 1 (Align) and stage 2 (Pages) approved 2026-11-30.
- Stage 3 (Database) done: design approved 2026-11-30 with the developer's six decisions; one baseline migration (12 tables), 12 models, reference seeder and opt-in sample seeder; reviewed by `/db-design-review` (twice) and the qa-reviewer, every finding fixed; migrations tested up → down → up on `real_estate_claude_auth_test`. See `docs/modules/auth/db.md` and `TEST-CASES.md`.
- Second review 2026-12-01 (db-architect + qa-reviewer, fixes approved by the developer, baseline edited in place): 9 school-isolation triggers (DEC-004 addendum), a failed migration cleans up after itself, ASCII hash types in the models, seeder without deprecated `VALUES()`, admissions-officer permissions clarified (students permissions kept; of parents only view and create). Round trip, seeds and sample undo repeated; 66/66 backend tests pass with and without sample data (AUTH-TC-001..053).

- Stage 4 (Contract) done and approved 2026-12-01 by the integration-owner: Joi schemas `loginSchema`, `twoStepVerifySchema`, `twoStepResendSchema`, `forgotPasswordSchema`, `resetPasswordSchema`, `acceptInvitationSchema` and `authMessages` in `shared/`; auth constants moved from the models to `shared/src/constants/auth.js`; `LIMITS.auth`; 14 auth error codes; `signRefreshToken` takes the session end, the access token carries `schoolId`, `hashTwoStepCode`; env `AUTH_LOCK_THRESHOLD`, `AUTH_LOCK_MINUTES`, `TWO_STEP_CODE_SECRET`, `APP_BASE_DOMAIN`, `DEFAULT_SCHOOL_SLUG`; `JWT_REFRESH_EXPIRES_IN` removed; error responses may carry `details`. API contract in `docs/modules/auth/README.md` "Interfaces". Tests AUTH-TC-054..068 pass; `npm run check` passes.
- Stage 5 (Tickets) approved 2026-12-01: AUTH-001..010, built strictly one at a time in order (board in README.md).
- AUTH-001 done 2026-12-01: portal resolution from the host (`TRUST_PROXY`, `requireSchoolPortal`), public branding endpoint, auth rate limiter (attached in AUTH-002), log-only senders, auth DB-error mapping, AD-LOG-01 Default page and shared UI parts, self-hosted Inter, e2e with real `*.localhost` subdomains and visual baselines. qa-reviewer and `/code-review` findings fixed. Tests AUTH-TC-069..112.
- Dev setup done by the developer 2026-12-01: dev DB migrated and seeded with the Greenfield sample; `backend/.env` has `APP_BASE_DOMAIN`, `DEFAULT_SCHOOL_SLUG=greenfield`, `TWO_STEP_CODE_SECRET`.

- AUTH-002 done 2026-12-01 (backend, frontend, e2e, qa-reviewer and `/code-review` fixes incl. the concurrent sign-in deadlock, AUTH-TC-113..152). Backend: `POST /api/auth/login` on the school portal, the one credential check `verifyCredentials` (`credentials.service.js`), sign-in session + hashed refresh token + cookie in one transaction, refusals after the right password, security events, `authLimiter` attached. Tests AUTH-TC-113..124. **Temporary:** admin roles get `{ status: 'two_step_required', fullName, mobileMasked }` without a challenge; completed by AUTH-004 (see the ticket's Verification).

- AUTH-002 frontend: AD-LOG-01 Field error, Error and Loading with the shared `Alert`; token and `Me` only in the Redux auth slice; Home on `signed_in`; refresh-on-401 never for the public auth routes. Tests AUTH-TC-125..136.
- AUTH-002 e2e: `e2e/tests/auth/login.spec.js` (email and staff ID journeys, wrong password, client and server parity, Loading, visual baselines); e2e fixture staff accounts; `e2e/global-setup.js` resets the fixture schools' sign-in activity first. Tests AUTH-TC-137..144.
- AUTH-002 review fixes done 2026-12-01 (not committed): simultaneous sign-ins deadlock fixed (users row locked first), permissions loaded before the sign-in is written, roles loaded only after the right password, guard test for the one password check, refresh only for requests sent with a token, 422 without a matching field shows the alert, focus after a server 422, event IP asserted, third e2e account for the failure tests and reset of every fixture school. Tests AUTH-TC-145..152. Ticket status `in-progress` until the lead marks it done.

## Next actions

- AUTH-003 done 2026-12-02: lockout inside `verifyCredentials` (5 wrong → 423 with the unlock time in the school's zone, UTC fallback; settings 1–20 attempts / 1–1440 minutes; users row locked first; unknown identifiers do the same DB work), AD-LOG-01 Locked state (server-time unlock, focus, Enter blocked), e2e lockout journey with per-attempt lock reset. Both reviews ran in parallel (faster flow); all findings fixed. Tests AUTH-TC-153..188.
- AUTH-004 done 2026-12-02: two-step SMS for principal and school_admin (challenge token hashed, code HMAC, 5-minute code, 15-minute attempt, 3 wrong codes, resend after 30 s up to 5, a 6th resend ends the attempt), verify signs in in one transaction with the attempt, SMS sent inside the transaction, roles read under the lock, deadlock-free supersede; test hook behind `ENABLE_TEST_HOOKS` + loopback; AD-LOG-02 in all six states. Developer decisions: no per-account code-guessing limit for now (accepted risk), a lock after the password step does not stop the right code, "1 minutes" title left. Tests AUTH-TC-189..240.
- AUTH-005 done 2026-12-02: refresh rotation (one-time use; reuse revokes the session; a replaced token always records `refresh_token_reused`), logout (204, idempotent), a login with an older cookie of the same account revokes that session; frontend: cross-tab Web Lock around refresh/logout (10 s bounds), startup restore, sign-out only on 401 `SESSION_EXPIRED`, pending-logout retry for shared computers, "Log out" on Home + logged-out notice on /login (developer). Developer decisions: shared per-IP limiter kept (accepted risk), no grace window after a lost reply (accepted risk). Tests AUTH-TC-241..299.
- Follow-up (final review): the first logins right after the API starts took 5–15 s in an isolated e2e run (warm server fast); check cold-start latency (DB pool, localhost resolution) during `/security-review`.
- AUTH-006 done 2026-12-02: access token carries `sid`; `authenticate` reads session + account + roles in one PK statement and refuses revoked/ended sessions, other-school tokens, disabled and non-staff accounts (401); roles fresh from the DB; `authorize` / `requirePermission` (every listed, codes validated at build); `GET /api/auth/me` (404 on non-school hosts); JWT HS256 + required `exp`. Frontend `ProtectedRoute` (signed out → /login, no access → Home), startup restore retried on non-401 failures, return to the requested page (safe paths only). Developer decisions: session check on every request; no-access → Home. Tests AUTH-TC-300..335.
- AUTH-007 done 2026-12-02 (backend; screens pending Figma AUTH-Q-002): forgot always answers the same (same work for every case; email sent after commit, a failure withdraws the link and still answers 200), 30-minute single-use hashed links built from school.slug + APP_BASE_DOMAIN [+ APP_PUBLIC_PORT], 3 per hour; reset sets the password (not the current one), unlocks, revokes every session and pending two-step attempt, and refuses a login whose password changed after its check; reusable `setPasswordFromLink`. Developer decisions: APP_PUBLIC_PORT, generic 200 on email failure, email text assumed. Tests AUTH-TC-336..351.
- Next ticket: AUTH-008 (invitation, backend only).
- Open design questions in figma.md (school colour theming, eye-off icon, branding failed state, description missing) and AUTH-Q-002, AUTH-Q-004.
- Services must follow "Rules for services" in db.md (the school comes from the host; token lookups check the school; the inviter may create accounts), with tests. Map the trigger errors (`trg_*`) like the constraint names. Also apply "Notes for stage 4" in db.md (SMS stub outside production, email rule order).

## Blockers

- None. AUTH-Q-002 and AUTH-Q-004 (missing Figma screens) block only frontend work.

## Risks to remember

- The migration account needs the TRIGGER privilege plus SUPER, or `log_bin_trust_function_creators=1` (see `docs/ARCHITECTURE.md`); checked only with root locally.
- Visual baselines are Chromium on Windows only; a Linux CI needs its own set.
- Rate limiters use an in-memory store: a shared store is needed before running several API instances.
- Sample and test mobiles are real-format Indian numbers: SMS must stay stubbed (log only) in development and test until a real provider is wired with a safe test mode.
