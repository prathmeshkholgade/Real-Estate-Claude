# parents: status

Last updated: 2026-12-04

## Now

- The folder is set up: branch `feature/parents`, ports, databases, `backend/.env` and `.env.worktree`.
- Stage 1 (align) is in progress: the Figma section "Parents" is read and the first questions are asked.

## Next actions

- The developer answers the questions of stage 1, then the spec is written for approval.

## How this branch works (developer, 2026-12-04)

- It starts from `feature/students`, not from `testing`, because the parent tables are not in `testing` yet.
- Stages 1 to 3 now. Stage 4 starts when the developer says "students contract pushed", the screens when they say "layout pushed". Each time `origin/feature/students` is merged into `feature/parents` first. This is an exception to `.claude/rules/git-workflow.md`.
- The sidebar, top bar and user menu are built by the students module.
- Rules of the students module are not changed here. If one must change, the developer tells the students session.

## Blockers

- None.
