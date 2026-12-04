# STU-010: Start a registration with details and class

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-003, STU-005, STU-006
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Registration; figma.md §Registration addresses; STU-BR-09, 10, 13, 14, 19, 56, 70; STU-Q-006, STU-Q-007
- **Figma:** AD-STU-02 (267:3191, 267:3536, 305:23926), AD-STU-04 (268:4047)

## What to build

Staff start a registration and fill in the student details and the class. The page warns when the child may already be registered. Entries stay while they move between the steps, and the browser warns before they are lost. This ticket builds the frame that the other steps use.

## Acceptance criteria

- [ ] The five steps have the addresses of figma.md. A later step opened without entries leads to step 1, and a reload starts again at step 1, empty. Nothing is written to the browser’s storage.
- [ ] Leaving with entries asks first, also for links inside the app.
- [ ] Continue checks the step with the shared schema, shows every error at its field and the count above the form, and moves the focus to the first one.
- [ ] The duplicate warning appears after step 1 for a draft, a student, a student who left, and several records, with the approved texts. The person can open the record or continue; what they continued with is remembered for Register.
- [ ] Full sections cannot be chosen. Seats, the class teacher, a grade without sections and a full grade show their texts.
- [ ] Admission and roll number say "Given when you register".
- [ ] Each step is its own part, so STU-011 and STU-013 add theirs without changing this one. Their places are empty but reachable until then.
- [ ] Permissions: without `students.create` the pages are refused.
- [ ] Every validation message is the same constant of `shared/` in the API response, the form and on screen.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Guardians (STU-011), documents (STU-013), review and success (STU-012), drafts (STU-015).
- The session field (STU-Q-006) and transport.
- The button on the list, which comes when a registration can be finished (STU-012).

## Verification

Filled when done.
