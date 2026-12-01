# auth: status

Last updated: 2026-12-01

## Now

- Stage 1 (Align) and stage 2 (Pages) approved 2026-11-30.
- Stage 3 (Database) done: design approved 2026-11-30 with the developer's six decisions; 12 migrations, 12 models, reference seeder and opt-in sample seeder; reviewed by `/db-design-review` (twice) and the qa-reviewer, every finding fixed; migrations tested up → down → up on `real_estate_claude_auth_test`; 53 backend tests pass. See `docs/modules/auth/db.md` and `TEST-CASES.md` (AUTH-TC-001..040).

## Next actions

- Stage 4 (Contract, SETUP.md step 5): `/shared-validation auth` with the integration-owner agent. Must also: move the auth constants (event types, statuses, purposes, revoke reasons) from the model files to `shared/`; add every `L.*` limit from db.md with the same numbers as the migrations; change `signRefreshToken` to take the session expiry (12 h / 30 days) and put `schoolId` in the access token; add `AUTH_LOCK_THRESHOLD`, `AUTH_LOCK_MINUTES`, `TWO_STEP_CODE_SECRET` to the env schema.
- Services must follow "Rules for services" in db.md (school isolation checks the DB does not do: `auth_events` user/school, invitation sender's school), with tests.

## Blockers

- None. AUTH-Q-002 and AUTH-Q-004 (missing Figma screens) block only frontend work.

## Risks to remember

- The migration account needs the TRIGGER privilege plus SUPER, or `log_bin_trust_function_creators=1` (see `docs/ARCHITECTURE.md`); checked only with root locally.
- Sample and test mobiles are real-format Indian numbers: SMS must stay stubbed (log only) in development and test until a real provider is wired with a safe test mode.
