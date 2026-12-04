# STU-007: Upload and manage student documents through the API

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-004
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Registration (uploads), §Documents of a student; STU-BR-04, 49 to 54, 71, 83, 89, 92
- **Figma:** none

## What to build

The API takes temporary uploads for a registration, and lets staff list, upload, open, replace, verify and delete the documents of a registered student. The screens follow in STU-009 and STU-013.

## Acceptance criteria

- [ ] PDF, JPG and PNG up to 5 MB are accepted, a photo only as JPG or PNG. Every other file is refused at `file` with the exact message.
- [ ] A temporary upload can be used and deleted only by the person who made it, and is gone after 24 hours.
- [ ] The list shows the expected documents that are absent as Missing, the transfer certificate only with a previous school.
- [ ] One document of each type, report cards one per session. A second upload answers `document_exists`; two at the same moment store one.
- [ ] Replacing gives a new document awaiting review and deletes the old file after the commit. An outdated id answers "not found".
- [ ] Verifying is final and can be repeated without a change. Deleting removes the file.
- [ ] A file is opened only with `students.manage_documents`, in the browser, never cached, and never by a guessed address. A teacher gets the list of their own students and no file.
- [ ] After the last day nothing can be changed, but files can still be opened.
- [ ] Replacing at the same moment never leaves two files or a lost one.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Screens (STU-009, STU-013).
- Documents of a draft (STU-014).

## Verification

Filled when done.
