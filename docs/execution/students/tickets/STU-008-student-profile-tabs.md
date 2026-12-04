# STU-008: Show the student profile with its tabs

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-003, STU-004
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Profile; STU-BR-01, 03, 17, 30, 45, 63, 78; STU-Q-006, STU-Q-007
- **Figma:** AD-STU-11 (270:5110, 289:15901, 289:16177), AD-STU-15 (270:5511, 310:22973, 310:23239), AD-STU-16 (270:5819, 310:23515, 310:23800), AD-STU-18 (270:6165, 310:24095, 310:24453)

## What to build

Staff open a student and see the header with name, class, admission number and status, and the tabs Overview, Personal details, Guardians and Academics. A class teacher can open only their own students.

## Acceptance criteria

- [ ] Each tab has its own address, and shows its Default, Loading and Error frame. One tab that fails does not hide the header.
- [ ] The badges show Active, New admission, a planned move, a planned leaving date and Left (STU-Q-007), by the school’s date.
- [ ] Address and emergency contact are those of the primary contact. Empty values show "Not added".
- [ ] Guardians show the primary contact and the children they have in common that the viewer may see. App access is in the API but not on screen.
- [ ] Personal details show "Last updated {date} by {name}", also when the account no longer exists.
- [ ] A student of another school, of another teacher’s class, or who does not exist gives the same "not found" page and answer.
- [ ] Edit profile, More actions, Link a parent, the four tabs of other modules and the cards of STU differences 28 to 30 are not shown.
- [ ] Permissions: without `students.view` the page and the API refuse.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- The Documents tab (STU-009).
- Every change of a student or guardian (part 2).

## Verification

Filled when done.
