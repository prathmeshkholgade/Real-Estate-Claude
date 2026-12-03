# STU-Q-007: States the screens need but Figma does not show

- **Status:** answered (2026-12-03); the designer may still draw them
- **Blocks:** nothing
- **Asked by:** students session, 2026-12-03

## Context

Unlike STU-Q-006, these are not new controls. They are states of designed screens that have no frame.

| Screen | Missing | Built meanwhile with option 1 |
| ------ | ------- | ----------------------------- |
| AD-STU-01, 11 | The open "More actions" menu | The library's Dropdown menu with "Allocate class" and "Transfer", each only with its permission |
| All pages | The open user menu. The annotation lists My profile, Settings, Log out; the component says Profile, Switch school, Log out | The same Dropdown menu with "Log out" only |
| AD-STU-03, 04 | Field errors | As on AD-STU-02 / Field errors |
| AD-STU-06, 12, 13, 17 | Saving failed, for example because the last seat was just taken | The library's Alert (error) with the message of the API, above the form; nothing typed is lost |
| AD-STU-14 | The transfer failed | The Toast (error), as on AD-STU-24 / Error |
| AD-STU-08 | The file is refused at once (not a CSV, too big, wrong headers); the import stopped | The upload field's Error state; the Alert (error) |
| AD-STU-02 to 06 | Draft saved; leaving with unsaved entries | Toast (success) on the list; the Confirmation dialog |
| AD-STU-11 | Badges for a new admission and for a student who left | The library's Badge, like "Leaving 20 Dec 2026" on AD-STU-13 / Success |
| AD-STU-01 | A teacher without a class or without students | Empty state without an action |
| AD-STU-01 | The table on a phone | The table scrolls inside its card; the page does not |

## Options

1. Build them from the existing library components as in the table, with texts in `shared/` proposed for approval with the contract (stage 4), and change them if the designer draws something else (recommended).
2. Wait for the designer for each one.

## Answer

Developer, 2026-12-03: "yes, option 1 of STU-Q-007. Show me the new texts in stage 4."
