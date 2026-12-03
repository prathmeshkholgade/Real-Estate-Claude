# students: status

Last updated: 2026-12-03

## Now

- Stage 1 (align) is done. Approved on 2026-12-03 with additions: editing a student and correcting guardians (STU-BR-57 to 67), and more go-live conditions. Committed and pushed.
- Stage 2 (pages): `docs/modules/students/figma.md` lists all 80 frames, 61 built here and 19 later. Approved on 2026-12-03.
- Stage 3 (database): the ERD and table specs in `docs/modules/students/db.md` (13 tables) were approved on 2026-12-03, with "who did it" columns added. Migrations, models and schema tests are being written.
- `npm run check` passes on the starting point (142 shared, 750 backend, 219 frontend tests). It failed at first because `TWO_STEP_CODE_SECRET` was empty in `backend/.env`.

## Next actions

- Prove every constraint on `_test`, run `/db-design-review` and the qa-reviewer, and show the developer the findings before fixing anything that changes a rule or a table.

## Blockers

- None.
