# parents: status

Last updated: 2026-12-04

## Now

- The folder is set up: branch `feature/parents`, ports, databases, `backend/.env` and `.env.worktree`.
- Stage 1 (align): the spec is written from the developer's answers of 2026-12-04 (two rounds) and was approved the same day, with the record of unlinking (PAR-Q-002), the assumptions and the texts.
- Stage 2 (pages): `docs/modules/parents/figma.md`, approved on 2026-12-04.
- Stage 3 (database): the design was approved on 2026-12-04. The migration `20261204160000-extend-parents.cjs`, the models, the lock protocol (`backend/src/test/parentsProtocol.js`) and 35 test cases are written, and the one `/db-design-review` is done. **Waiting for the developer's approval.**
- The students contract is pushed: commit `5d80fd8` on `origin/feature/students`. Stage 4 may start after the developer approves stage 3. That commit is merged here first.

## Next actions

- After the approval of stage 3: merge `origin/feature/students`, then stage 4 (shared schemas, messages and API contract).

## How this branch works (developer, 2026-12-04)

- It starts from `feature/students`, not from `testing`, because the parent tables are not in `testing` yet.
- Stages 1 to 3 now. Stage 4 starts when the developer says "students contract pushed", the screens when they say "layout pushed". Each time `origin/feature/students` is merged into `feature/parents` first. This is an exception to `.claude/rules/git-workflow.md`.
- The sidebar, top bar and user menu are built by the students module.
- The students code gets the checks for the mark "No app access" from this module, after the merge (board, "Dependencies on students").
- The project's agents are not loaded in this chat. General-purpose agents read and follow the matching file in `.claude/agents/` first.
- `docs/modules/students/` is never edited here. If a students rule must change, the developer tells the students session.

## Blockers

- None for stage 4. PAR-Q-003 must be answered before linking is built (students part 2).
