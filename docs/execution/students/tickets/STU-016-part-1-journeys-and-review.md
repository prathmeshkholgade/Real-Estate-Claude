# STU-016: Check part 1 as a whole

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-009, STU-015
- **Cites:** docs/modules/students/README.md §Acceptance criteria, §Tests and verification; AUTH-010
- **Figma:** every frame of part 1

## What to build

Part 1 is tested as each role would use it, reviewed as a whole, and ready for the developer to try.

## Acceptance criteria

- [ ] E2e journeys as principal, admissions officer and class teacher, including the page that a role may not open, which auth left to this module.
- [ ] Every form shows the same messages on screen, in the API and in `shared/`.
- [ ] Two people register into the last seat at the same moment through the real API: one gets it, the other a clear message.
- [ ] Every page of part 1 is compared with its frame, and figma.md has the final status of each row.
- [ ] Code review, security review (files, permissions, school isolation, logs) and a check for accessibility have no open serious finding.
- [ ] The acceptance criteria of part 1 are ticked or explained, TEST-CASES.md is complete, and `npm run check` and the e2e tests pass.
- [ ] A short guide says how the developer can try part 1 with the sample data.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Merging into `testing`, only when the developer asks.
- Part 2.

## Verification

Filled when done.
