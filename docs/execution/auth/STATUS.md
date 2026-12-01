# auth: status

Last updated: 2026-12-01

## Now

- Stage 1 (Align) and stage 2 (Pages) approved 2026-11-30.
- Stage 3 (Database) done: design approved 2026-11-30 with the developer's six decisions; one baseline migration (12 tables), 12 models, reference seeder and opt-in sample seeder; reviewed by `/db-design-review` (twice) and the qa-reviewer, every finding fixed; migrations tested up → down → up on `real_estate_claude_auth_test`. See `docs/modules/auth/db.md` and `TEST-CASES.md`.
- Second review 2026-12-01 (db-architect + qa-reviewer, fixes approved by the developer, baseline edited in place): 9 school-isolation triggers (DEC-004 addendum), a failed migration cleans up after itself, ASCII hash types in the models, seeder without deprecated `VALUES()`, admissions-officer permissions clarified (students permissions kept; of parents only view and create). Round trip, seeds and sample undo repeated; 66/66 backend tests pass with and without sample data (AUTH-TC-001..053).

## Next actions

- Validation switched from Zod to Joi on 2026-12-01 (DEC-005), before any auth schema existed: stage 4 writes Joi schemas with the shared `Joi`, `VALIDATION_OPTIONS` and `validateWith` (see "Planned validation rules" in db.md for the Zod-to-Joi reading of the planned rules).
- Stage 4 (Contract, SETUP.md step 5): `/shared-validation auth` with the integration-owner agent. Must also: move the auth constants (event types, statuses, purposes, revoke reasons) from the model files to `shared/`; add every `L.*` limit from db.md with the same numbers as the migrations; change `signRefreshToken` to take the session expiry (12 h / 30 days) and put `schoolId` in the access token; add `AUTH_LOCK_THRESHOLD`, `AUTH_LOCK_MINUTES`, `TWO_STEP_CODE_SECRET` to the env schema.
- Services must follow "Rules for services" in db.md (the school comes from the host; token lookups check the school; the inviter may create accounts), with tests. Map the trigger errors (`trg_*`) like the constraint names. Also apply "Notes for stage 4" in db.md (SMS stub outside production, email rule order).

## Blockers

- None. AUTH-Q-002 and AUTH-Q-004 (missing Figma screens) block only frontend work.

## Risks to remember

- The migration account needs the TRIGGER privilege plus SUPER, or `log_bin_trust_function_creators=1` (see `docs/ARCHITECTURE.md`); checked only with root locally.
- Sample and test mobiles are real-format Indian numbers: SMS must stay stubbed (log only) in development and test until a real provider is wired with a safe test mode.
