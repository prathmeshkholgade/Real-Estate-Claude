# STU-012: Review and register the student

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-010, STU-011, STU-013
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Registration, §Refusals; STU-BR-13, 15, 18, 80; STU-Q-005, STU-Q-007
- **Figma:** AD-STU-06 (268:4738, 305:23600), AD-STU-07 (268:5104)

## What to build

In step 5 staff check everything, go back to any step, and register. The success page shows the admission number, the class, the roll number and the documents still missing. From now on the list offers "Register student".

## Acceptance criteria

- [ ] Each card links back to its step, and empty optional values say "Not added".
- [ ] While registering, the buttons are locked and a double click sends one request.
- [ ] A refusal shows the message of the API above the form and nothing typed is lost. A field error marks the step it belongs to.
- [ ] A duplicate found only now shows the warning, and continuing registers the student.
- [ ] A full section can be changed and the registration finished.
- [ ] The success page survives a reload, and its links open the profile, its documents and a new registration.
- [ ] After success nothing of the registration stays in memory, and Back does not open the old form.
- [ ] "Register student" is on the list and in its first-use state, with `students.create` only. The student is in the list at once.
- [ ] An e2e test registers a student from the list to the profile, with documents and two guardians, and one shows the same messages on screen as in `shared/` for each form.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Drafts (STU-015).

## Verification

Filled when done.
