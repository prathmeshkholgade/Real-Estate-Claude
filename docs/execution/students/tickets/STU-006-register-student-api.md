# STU-006: Register a student through the API

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-004
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Registration, §Refusals; db.md §Registration and import; STU-BR-09 to 19, 22 to 31, 79, 80, 84, 88, 91
- **Figma:** none

## What to build

The API registers a student with guardians, class and uploaded documents in one step and gives the admission and roll number. It warns about possible duplicates, checks the guardians of step 2, and finds existing parents. The screens follow in STU-010 to 012.

## Acceptance criteria

- [ ] A complete registration without documents is stored, with the next admission number, the lowest free roll number and the right admission date; also into the next session, as "New admission".
- [ ] Nothing is stored when any part is refused. Every refusal of the contract for this endpoint is tested with its exact text.
- [ ] Registrations at the same moment never give the same number twice and never overfill a section, also for the first number of a year.
- [ ] A duplicate that the person has not confirmed is refused with the matches; a second click after a lost connection creates no second student. Matches cover drafts, students and students who left.
- [ ] An existing parent is linked, never changed, except an empty address of the first guardian. A mobile in use is refused at its field with that parent’s name; the same mobile at another school is accepted.
- [ ] App access goes to the primary contact and the next guardian with a mobile, at most 2. Who gets the second place is decided in one function, so that the Parents module can add the mark there (STU-BR-26, 93).
- [ ] The person’s own temporary uploads are attached, and are verified when the originals were ticked; somebody else’s are refused.
- [ ] The parent search needs `students.create` and `parents.view`, shows at most 10 of the own school, and shows only children the person may see.
- [ ] The registration is written so that STU-014 can use the same code for a draft.
- [ ] Permissions: roles without `students.create` get 403. Another school’s section, parent or upload is "not found" or refused as in the contract.
- [ ] The invalid values of the shared schema tests give the same messages in `error.fields`.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Screens (STU-010 to 012).
- Uploading the files (STU-007). Until then the tests create uploads themselves.
- Drafts (STU-014).
- Passing over a parent marked "No app access" for any child of the school (PAR-BR-36): the column does not exist yet. The Parents module adds the check and its test.

## Verification

Filled when done.
