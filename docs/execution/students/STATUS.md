# students: status

Last updated: 2026-12-04

## Now

- Stage 1 (align) is done. Approved on 2026-12-03 with additions: editing a student and correcting guardians (STU-BR-57 to 67), and more go-live conditions. Committed and pushed.
- Stage 2 (pages): `docs/modules/students/figma.md` lists all 80 frames, 61 built here and 19 later. Approved on 2026-12-03.
- **Stage 3 (database) is finished** (2026-12-04). The ERD and table specs in `docs/modules/students/db.md` (13 tables) were approved on 2026-12-03, with "who did it" columns added. Migrations, models and schema tests are written and reviewed (`/db-design-review` and qa-reviewer, no blockers). The developer approved all 15 decisions from the reviews (STU-BR-86 to 92 and table protections); all of them are made and tested. The state before the fixes is commit `2f2669a`.
- `npm run check` passes (202 shared, 873 backend, 219 frontend tests), and so does `npm run test:e2e` (80 tests).
- No API, screen or ticket of this module exists yet.

## Next actions

- Part 1 in a new chat: stage 4, the API contract ("Build plan" on the board).

## Blockers

- None.
