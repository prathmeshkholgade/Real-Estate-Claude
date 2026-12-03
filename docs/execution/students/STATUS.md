# students: status

Last updated: 2026-12-03

## Now

- Stage 1 (align) is done. Approved on 2026-12-03 with additions: editing a student and correcting guardians (STU-BR-57 to 67), and more go-live conditions. Committed and pushed.
- Stage 2 (pages): `docs/modules/students/figma.md` lists all 80 frames, 61 built here and 19 later. Approved on 2026-12-03.
- Stage 3 (database) started: ERD and table specs first, no migration before approval.
- `npm run check` passes on the starting point (142 shared, 750 backend, 219 frontend tests). It failed at first because `TWO_STEP_CODE_SECRET` was empty in `backend/.env`.

## Next actions

- Get the ERD, the table specs and STU-BR-69 to 71 approved, then write the migrations.

## Blockers

- None.
