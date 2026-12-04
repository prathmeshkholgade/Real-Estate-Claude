# students: status

Last updated: 2026-12-04

## Now

- Stage 1 (align) is done. Approved on 2026-12-03 with additions: editing a student and correcting guardians (STU-BR-57 to 67), and more go-live conditions. Committed and pushed.
- Stage 2 (pages): `docs/modules/students/figma.md` lists all 80 frames, 61 built here and 19 later. Approved on 2026-12-03.
- **Stage 3 (database) is finished** (2026-12-04). The ERD and table specs in `docs/modules/students/db.md` (13 tables) were approved on 2026-12-03, with "who did it" columns added. Migrations, models and schema tests are written and reviewed (`/db-design-review` and qa-reviewer, no blockers). The developer approved all 15 decisions from the reviews (STU-BR-86 to 92 and table protections); all of them are made and tested. The state before the fixes is commit `2f2669a`.
- `npm run check` passes (338 shared, 877 backend, 279 frontend tests), and so does `npm run test:e2e` (80 tests).
- **Stage 4 (contract) of part 1 is approved** (2026-12-04): the API contract ("Interfaces" in the spec), and the schemas, messages and labels in `shared/`.
- **STU-001 (sidebar, top bar, user menu) is done** and pushed (2026-12-04, `fb5fd6d`). No API or student screen exists yet.

## Next actions

- The tickets of part 1 (STU-001 to 016) are approved (2026-12-04). The developer asked to write the code first and test later. STU-002 is pushed but **not fully tested** (see its ticket); STU-003 and 004 are being written.
- Before anything is called done: run the open tests, compare with Figma, `npm run check`.

## Blockers

- None.
