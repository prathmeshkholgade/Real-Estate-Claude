# STU-013: Upload documents in registration

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-007, STU-010
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Registration (uploads); STU-BR-15, 49 to 53, 71; STU-Q-007
- **Figma:** AD-STU-05 (268:4391, 310:28216, 310:28527)

## What to build

In step 4 staff upload the documents they have and tick that they saw the originals. No document is required.

## Acceptance criteria

- [ ] Each type of the frame has its field, with the Default, Uploading and Upload failed state. The transfer certificate and the birth certificate show their hints.
- [ ] A wrong type, an empty file and a file over 5 MB are refused at once at the field, and the API refuses them with the same text.
- [ ] Progress is real. A lost connection shows the percentage reached and the file can be chosen again.
- [ ] A removed or replaced file is deleted on the server at once.
- [ ] Moving to another step and back keeps the files; leaving the registration deletes none that a saved draft uses.
- [ ] If an upload expired, the message says so and the file can be uploaded again.
- [ ] Every validation message is the same constant of `shared/` in the API response, the form and on screen.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- The Documents tab of the profile (STU-009).

## Verification

Filled when done.
