# parents: status

Last updated: 2026-12-04

## Now

- The folder is set up: branch `feature/parents`, ports, databases, `backend/.env` and `.env.worktree`.
- Stage 1 (align): the spec is written from the developer's answers of 2026-12-04 (two rounds) and was approved the same day, with the record of unlinking (PAR-Q-002), the assumptions and the texts.
- Stage 2 (pages) is in progress.
- The students contract is pushed: commit `5d80fd8` on `origin/feature/students`. Stage 4 may start after the developer approves stage 3. That commit is merged here first.

## Next actions

- Stage 2: the page registry `docs/modules/parents/figma.md`, for approval. Then stage 3 (database).

## How this branch works (developer, 2026-12-04)

- It starts from `feature/students`, not from `testing`, because the parent tables are not in `testing` yet.
- Stages 1 to 3 now. Stage 4 starts when the developer says "students contract pushed", the screens when they say "layout pushed". Each time `origin/feature/students` is merged into `feature/parents` first. This is an exception to `.claude/rules/git-workflow.md`.
- The sidebar, top bar and user menu are built by the students module.
- The students code gets the checks for the mark "No app access" from this module, after the merge (board, "Dependencies on students").
- The project's agents are not loaded in this chat. General-purpose agents read and follow the matching file in `.claude/agents/` first.
- `docs/modules/students/` is never edited here. If a students rule must change, the developer tells the students session.

## Blockers

- None.
