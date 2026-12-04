# STU-004: Prepare the students API: locks, dates, files and routes

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-001
- **Cites:** docs/modules/students/README.md §API contract, part 1; docs/modules/students/db.md §Locks and transactions, §How date rules take effect, §Personal data and retention; STU-BR-02, 03, 50, 71, 78
- **Figma:** none

## What to build

The parts every students endpoint needs are ready and tested before the endpoints are built side by side: safe transactions, the school’s date, who may see which student, private files, and an empty router for each area. Nothing is visible to a user yet.

## Acceptance criteria

- [ ] Transactions run at READ COMMITTED and follow the lock order and retries of `backend/src/test/studentsProtocol.js`: at most 5 attempts for a deadlock, then 409 `try_again`. Other errors are not hidden.
- [ ] "Today" is the date in the school’s time zone. `validate` can give it to a schema, and schemas without it behave as before.
- [ ] One place decides which students an account may see: the whole school, or for a teacher only their own section in the current session. Anything else is "not found".
- [ ] A refusal gives 409 with a reason of `STUDENT_REFUSALS` and the filled message.
- [ ] Files are stored outside the web folder under random names. The type is read from the content: a renamed file of another type is refused with the message of `shared/`. A file over 5 MB is refused and nothing stays on disk.
- [ ] A file is deleted only after the commit, and a failed transaction never loses one.
- [ ] A router for each area (list, registration, uploads, drafts, profile, documents) is mounted, so later tickets do not edit the same file.
- [ ] The clean-up runner starts with the API, not in tests, and is safe when two servers run. It has its first jobs: temporary uploads after 24 hours and lost files.
- [ ] Logs hold no names, numbers, search texts or file names.
- [ ] The existing protocol tests stay and still pass.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Any endpoint of the contract.
- The clean-up of drafts (STU-014) and imports (part 2).

## Verification

Filled when done.
