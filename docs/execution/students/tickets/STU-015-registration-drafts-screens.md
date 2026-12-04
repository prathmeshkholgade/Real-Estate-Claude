# STU-015: Save and continue a draft in the registration

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-012, STU-014
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Drafts; figma.md §Registration addresses; STU-BR-19, 20, 68 to 73, 76, 79; STU-Q-003, STU-Q-007
- **Figma:** AD-STU-02 to 06 ("Save as draft")

## What to build

From any step staff save the registration as a draft and return to the list. A saved draft has its own address: they or a colleague open it there, or from the duplicate warning, and go on where it stopped.

## Acceptance criteria

- [ ] Save as draft needs only the name, shows errors of other filled fields, and confirms on the list.
- [ ] In a saved draft Continue also saves the step. A reload opens the draft again with everything that was saved, and its files.
- [ ] Two people on one draft: the second save is refused with the approved text, and the entries stay on the page. A draft that was registered or deleted meanwhile says so and keeps the entries too.
- [ ] A draft whose class belongs to another session asks to choose it again.
- [ ] Registering an incomplete draft marks the steps to complete.
- [ ] A draft of another school, or one that is gone, shows "not found".
- [ ] An e2e test saves, reloads, continues and registers a draft, and one has two people on the same draft.
- [ ] Every validation message is the same constant of `shared/` in the API response, the form and on screen.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- The list of drafts (STU-Q-003) and "Delete draft" (STU-Q-006). Until then a draft is reached by its address or the duplicate warning.

## Verification

Filled when done.
