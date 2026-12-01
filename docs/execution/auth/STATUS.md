# auth: status

Last updated: 2026-12-01 (stage 4)

## Now

- Stage 1 (Align) and stage 2 (Pages) approved 2026-11-30.
- Stage 3 (Database) done: design approved 2026-11-30 with the developer's six decisions; one baseline migration (12 tables), 12 models, reference seeder and opt-in sample seeder; reviewed by `/db-design-review` (twice) and the qa-reviewer, every finding fixed; migrations tested up → down → up on `real_estate_claude_auth_test`. See `docs/modules/auth/db.md` and `TEST-CASES.md`.
- Second review 2026-12-01 (db-architect + qa-reviewer, fixes approved by the developer, baseline edited in place): 9 school-isolation triggers (DEC-004 addendum), a failed migration cleans up after itself, ASCII hash types in the models, seeder without deprecated `VALUES()`, admissions-officer permissions clarified (students permissions kept; of parents only view and create). Round trip, seeds and sample undo repeated; 66/66 backend tests pass with and without sample data (AUTH-TC-001..053).

- Stage 4 (Contract) done 2026-12-01 by the integration-owner, **pending developer approval**: Joi schemas `loginSchema`, `twoStepVerifySchema`, `twoStepResendSchema`, `forgotPasswordSchema`, `resetPasswordSchema`, `acceptInvitationSchema` and `authMessages` in `shared/`; auth constants moved from the models to `shared/src/constants/auth.js`; `LIMITS.auth`; 14 auth error codes; `signRefreshToken` takes the session end, the access token carries `schoolId`, `hashTwoStepCode`; env `AUTH_LOCK_THRESHOLD`, `AUTH_LOCK_MINUTES`, `TWO_STEP_CODE_SECRET`, `APP_BASE_DOMAIN`, `DEFAULT_SCHOOL_SLUG`; `JWT_REFRESH_EXPIRES_IN` removed; error responses may carry `details`. API contract in `docs/modules/auth/README.md` "Interfaces". Tests AUTH-TC-054..068 pass; `npm run check` passes.
- **Developer action before `npm run dev`:** add `TWO_STEP_CODE_SECRET` (32+ random characters, different from both JWT secrets) to `backend/.env`, otherwise the API refuses to start outside tests. Optional: `DEFAULT_SCHOOL_SLUG` (a school slug of the sample data) for plain `localhost`. `JWT_REFRESH_EXPIRES_IN` can be deleted from `backend/.env` (ignored).

## Next actions

- Developer: review and approve stage 4 (the contract and the stage-4 assumptions in README "Open questions and assumptions"), then stage 5 (Tickets, `/to-tickets`).
- Services must follow "Rules for services" in db.md (the school comes from the host; token lookups check the school; the inviter may create accounts), with tests. Map the trigger errors (`trg_*`) like the constraint names. Also apply "Notes for stage 4" in db.md (SMS stub outside production, email rule order).

## Blockers

- None. AUTH-Q-002 and AUTH-Q-004 (missing Figma screens) block only frontend work.

## Risks to remember

- The migration account needs the TRIGGER privilege plus SUPER, or `log_bin_trust_function_creators=1` (see `docs/ARCHITECTURE.md`); checked only with root locally.
- Sample and test mobiles are real-format Indian numbers: SMS must stay stubbed (log only) in development and test until a real provider is wired with a safe test mode.
