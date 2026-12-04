# STU-011: Add guardians and link existing parents in registration

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-010
- **Cites:** docs/modules/students/README.md §API contract, part 1 §Registration; STU-BR-22 to 26, 29, 84; STU-Q-005, STU-Q-007
- **Figma:** AD-STU-03 (267:3896), AD-STU-17 (273:7634, 273:7764, 305:21855) inside registration

## What to build

In step 2 staff type in one or more guardians, or find a parent who is already registered and link them. The first guardian is the primary contact.

## Acceptance criteria

- [ ] Guardians can be added and removed; the first one cannot be removed while it is the only one. Every error stands at the field of its guardian.
- [ ] The search starts at 3 characters, shows at most 10 parents with their children, says when there are more, and has the No match and failed states.
- [ ] A linked parent’s details are shown and cannot be changed. If the first guardian has no address it is asked for; a parent without a mobile cannot be the first.
- [ ] A mobile that belongs to another parent names that parent before step 3.
- [ ] The same parent or mobile twice is refused at the later guardian.
- [ ] Without `parents.view` the link to the search is not shown.
- [ ] Every validation message is the same constant of `shared/` in the API response, the form and on screen.
- [ ] Matches the Figma frames at 1440 wide and works at 1366x768, 1280x720 and 375x812 without sideways scrolling of the page; screenshots are compared.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Linking a parent on the profile (part 2).
- Invitations and app access choices (hidden).

## Verification

Filled when done.
