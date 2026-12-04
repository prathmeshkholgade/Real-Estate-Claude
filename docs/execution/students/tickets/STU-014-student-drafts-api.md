# STU-014: Save, continue and register drafts through the API

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-006, STU-007
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Drafts, §Refusals; db.md §Two people, one record; STU-BR-11, 12, 20, 21, 68, 72, 73, 76, 77, 79, 80
- **Figma:** none

## What to build

The API saves an unfinished registration as a draft, gives it back to anyone in the school who may register students, and turns it into a student. A draft is deleted 90 days after its last change.

## Acceptance criteria

- [ ] A draft with only a name is stored. It takes no number and no seat and creates no parent. Everything else that is filled in must be valid.
- [ ] A save, a registration, a deletion or the removal of a file with an outdated version is refused, changes nothing, and says who changed it and when, also when that account no longer exists.
- [ ] A save that changes nothing raises neither the version nor the 90 days.
- [ ] A draft can be registered once. It gives the same numbers, warnings and refusals as STU-006, and is gone afterwards; its files go to the student.
- [ ] A section of another session must be chosen again, and the draft says so when it is read.
- [ ] Registering at the same moment as saving, deleting or attaching a file never loses a file or creates two students.
- [ ] The draft search has the filters, sorting and pages of the list.
- [ ] The clean-up deletes drafts 90 days after the last change with their files, and checks again under the lock.
- [ ] Another school’s draft, and one that was registered or deleted, is "not found". Roles without `students.create` get 403.
- [ ] The invalid values of the shared schema tests give the same messages in `error.fields`.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Screens (STU-015).

## Verification

Filled when done.
