# STU-002: Build the shared form components

- **Status:** code written, not fully tested (2026-12-04)
- **Module:** students
- **Blocked by:** STU-001
- **Cites:** docs/modules/students/figma.md §Shared components; STU-Q-007
- **Figma:** Button Secondary, Destructive (212:188, 212:384), Select (214:329), Date (214:482) with calendar (213:135), Search (214:269), FileUpload (214:688), Radio (215:350), Progress / Steps (266:2890), Progress / Bar (250:2637)

## What to build

The form parts that the registration, the list and the parents screens need exist once, look like the library in every state, and work with the project’s forms.

## Acceptance criteria

- [ ] Every variant and state of the nodes above is built: default, hover, focus, filled, disabled and error, and for FileUpload also uploading and done.
- [ ] Each field has its label, helper text and error linked for screen readers, and works in `react-hook-form` without code of its own in each page.
- [ ] Select and the calendar work by keyboard alone. A long list (197 nationalities) can be searched by typing.
- [ ] The date field accepts typing and the calendar, shows "14 Mar 2014", gives `YYYY-MM-DD` to the form, and can reach a year of birth quickly.
- [ ] FileUpload checks the file with `documentFileError` before anything is sent, and shows the progress and the error it is given.
- [ ] New tokens and icons come from Figma; no colour or size is written by hand where a token exists.
- [ ] Component tests cover states, keyboard and error links; compared with Figma screenshots.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Textarea and Switch: no page of part 1 draws them.
- Sending files (STU-009, STU-013).

## Verification

Not done yet. Pushed without a full check on the developer’s request (2026-12-04). On 2026-12-04 the component tests passed (247, two lookups corrected), then six review findings were fixed and tests added that have not been run. Open: those tests, the comparison with Figma in a browser, the login page with the new spinner, TEST-CASES.md and `npm run check`.
