# STU-005: List, search, filter and export students

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-003, STU-004
- **Cites:** docs/modules/students/README.md §API contract, part 1 §List; STU-BR-01, 03, 04, 55, 78; STU-Q-003, STU-Q-007
- **Figma:** AD-STU-01: Default (265:1299), Loading (265:2056), First use (265:2397), No results (265:2641), Error (265:3008), Rows selected (306:22700)

## What to build

Staff open Students from the sidebar and find a student by name or admission number, by grade and by section. They sort by column, turn pages of 25, and export the list or the ticked rows. A class teacher sees only their own class.

## Acceptance criteria

- [ ] Only the own school’s students are listed, in Enrolled with new admissions and students with a planned leaving date.
- [ ] Search, filters, sorting and pages work together. The address keeps grade, section, sort and page, but never the search text. Reloading keeps the filters.
- [ ] The Section filter needs a grade first.
- [ ] Each state of the six frames appears, and the teacher states of STU-Q-007. "Try again" keeps search and filters.
- [ ] The export has the five columns of STU-BR-04, every page of the current search or only the ticked rows, and opens correctly in a spreadsheet with Hindi names. A cell that looks like a formula is not run.
- [ ] The classes endpoint gives the grades, sections, seats taken and class teachers of a session; a teacher gets only their own section.
- [ ] Permissions: without `students.view` there is no sidebar item and the API answers 403; without `students.create` there is no "Register student" or export, and the API refuses the export.
- [ ] "Register student" is shown only from STU-012 on. "Import CSV", the row menu, the status filter and the hidden columns are not shown.
- [ ] With 5,000 students a page answers as fast as the query measured in db.md.
- [ ] Every validation message is the same constant of `shared/` in the API response, the form and on screen.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- The Drafts and Left filter on screen (STU-Q-003); the API has Left here and Drafts in STU-014.
- Import and the row menu (part 2).

## Verification

Filled when done.
