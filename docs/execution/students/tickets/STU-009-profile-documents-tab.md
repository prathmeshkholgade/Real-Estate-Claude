# STU-009: Manage documents on the student profile

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-007, STU-008
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Documents of a student; STU-BR-04, 49 to 54, 83; STU-Q-005, STU-Q-006
- **Figma:** AD-STU-23 (272:7566, 296:16927, 296:17728, 296:17366, 306:21884, 306:22267, 310:27769, 296:18090), AD-STU-24 (322:33015, 322:33330, 322:33654, 322:34052)

## What to build

On the Documents tab staff see every document with its status, search it, open, upload, replace and delete files. Missing documents are named at the top.

## Acceptance criteria

- [ ] Every frame of AD-STU-23 and AD-STU-24 appears, with the approved texts.
- [ ] Uploading shows real progress. A lost connection shows the percentage reached and keeps the list as it was.
- [ ] A missing document can be uploaded from its row. The general upload box is not shown until STU-Q-006.
- [ ] A deleted expected document shows Missing with "Upload file" only. A deleted optional one leaves the list (open item on the board).
- [ ] Deleting is confirmed first, with the focus on the safe button; a failed deletion keeps the file and says so.
- [ ] If somebody else uploaded, replaced or deleted the document meanwhile, the message says so and the list is read again.
- [ ] A teacher sees the list without actions, and the read-only texts. For a student who left nothing can be changed.
- [ ] Every validation message is the same constant of `shared/` in the API response, the form and on screen.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Mark verified and the upload control with a type choice (STU-Q-006).

## Verification

Filled when done.
