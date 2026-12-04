# students – Figma pages

> **Stage 2 approved (2026-12-03)**, with the routes below. "Registration addresses" was approved the same day.

One row per Figma frame. Used by `/figma-to-module`. Status: `todo` | `in-progress` | `matches-figma` | `needs-design-answer` | `later` (waits for another module, not built here).

File key `xDYOVupqR2rj80pAQUKnfS`, page "04 - School Administration", section "Students" (306:23603). Every frame is desktop 1440 wide; there is no tablet or mobile frame. The frames `TB-STU-01` on "09 - Tablet Experience" belong to the teacher portal, not to this module. Each frame has an "Annotation · <frame name>" next to it. 99 Spec: 314:32810, Connections: 314:32769, Flow: 314:32620, Cover: 314:32574.

Business rules and "Differences from Figma" (by number) are in [README.md](README.md). **The frames are the source for the look, the spec for texts and behaviour.** The blue numbered circles on the frames are annotation markers and are not built.

## Summary

| | Pages | Frames |
| - | ----- | ------ |
| Built in this module | 18 | 61 |
| Later, with another module | 6 | 19 |
| Total | 24 | 80 |

## App shell (every page)

This is the first module with signed-in pages, so it builds the shell that every later module uses.

| Part | Figma URL (with node-id) | Status | Notes |
| ---- | ------------------------ | ------ | ----- |
| Nav / Sidebar | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=216-834 | matches-figma | 240 wide, or 72 collapsed (laptops). Only modules that exist and that the person may open: today Students. School logo and name from branding; the signed-in person at the bottom. |
| Nav / Top bar | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=217-621 | matches-figma | Breadcrumb and user menu. Global search and notifications are hidden (difference 37). |
| Nav / User menu | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=235-2031 | matches-figma | Only the closed button is drawn. Its menu has only "Log out" for now (STU-Q-007). |
| Nav / Drawer | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=218-707 | matches-figma | Replaces the sidebar on phones (library component). |

The top bar stays in view while scrolling, and below 768 px the drawer replaces the sidebar (STU-001; Figma does not say).

Home (`/`) stays the page after sign-in until the Dashboard exists (AUTH-Q-003), inside the shell.

Decided by the developer, 2026-12-03:

- The sidebar and top bar are shared components built in this module, and Home uses them too.
- A sidebar item shows only when the person has its permission. Staff without `students.view` do not see Students.
- "Log out" moves from Home into the user menu. The tests that use the button change with it: `Home.logout.test.jsx` and the e2e specs `journeys`, `protectedRoute` and `session` in `e2e/tests/auth/`.

## Registration addresses

| Situation | Address | What happens |
| --------- | ------- | ------------ |
| New registration, not saved yet | `/students/register/<step>` | Entries are only in the page's memory |
| Saved draft | `/students/register/:draftId/<step>` | The draft is loaded from the server, also after a reload or from a shared link |

`<step>` is `details`, `guardians`, `class`, `documents` or `review`. Who can open a draft, what a reload keeps and where files wait: STU-BR-68 to 71. The address holds only the draft's number, never a name. Nothing about a student is written to localStorage or sessionStorage.

## AD-STU-01 Student list

Route: `/students`. Needs `students.view`. Rules: STU-BR-01, 03, 04, 55. Differences 5, 7, 31.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=265-1299 | desktop 1440 | todo | Search, Grade and Section chips, sortable Student, Class and Guardian columns, 25 rows per page. "Import CSV" needs `students.import`; "Register student" and "Export list" need `students.create`. Hidden: Attendance column, Attendance and Transport chips. The status filter waits for STU-Q-003. |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=265-2056 | desktop 1440 | todo | Skeleton rows. |
| First use | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=265-2397 | desktop 1440 | todo | No students yet. Without `students.create` there is no register action (STU-Q-007). |
| No results | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=265-2641 | desktop 1440 | todo | "Clear filters". |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=265-3008 | desktop 1440 | todo | "Try again"; the filters are kept. |
| Rows selected | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=306-22700 | desktop 1440 | todo | "Export selected" only; "Message guardians" is hidden. |

## AD-STU-02 Registration · Student details

Route: `/students/register/details`, saved draft `/students/register/:draftId/details`. Needs `students.create`, like every registration step. Rules: STU-BR-11 to 21, 56. Differences 12, 17.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=267-3191 | desktop 1440 | todo | The admission number has no value yet. The session field waits for STU-Q-006. |
| Field errors | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=267-3536 | desktop 1440 | todo | Messages from `shared/`. |
| Duplicate warning | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-23926 | desktop 1440 | todo | For a draft as drawn; for a registered student the approved text of STU-BR-19 (STU-Q-006). |

## AD-STU-03 Registration · Guardians

Route: `/students/register/guardians`, saved draft `/students/register/:draftId/guardians`. Rules: STU-BR-22 to 31. Differences 8, 10, 11, 33, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=267-3896 | desktop 1440 | todo | The first guardian is the primary contact. "Link an existing parent" opens the search of AD-STU-17. Field errors are not drawn (STU-Q-007). |

## AD-STU-04 Registration · Class & section

Route: `/students/register/class`, saved draft `/students/register/:draftId/class`. Rules: STU-BR-06 to 10, 16. Differences 2, 12, 32.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=268-4047 | desktop 1440 | todo | Full sections cannot be chosen. The roll number has no value yet. Bus, route and stop are hidden. Field errors are not drawn (STU-Q-007). |

## AD-STU-05 Registration · Documents

Route: `/students/register/documents`, saved draft `/students/register/:draftId/documents`. Rules: STU-BR-15, 49 to 53. Differences 13, 14.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=268-4391 | desktop 1440 | todo | No document is required. |
| Uploading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-28216 | desktop 1440 | todo | – |
| Upload failed | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-28527 | desktop 1440 | todo | Wrong type or over 5 MB, shown under the field. |

## AD-STU-06 Registration · Review

Route: `/students/register/review`, saved draft `/students/register/:draftId/review`. Rules: STU-BR-13, 18. Differences 12, 32, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=268-4738 | desktop 1440 | todo | Each card links back to its step. |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-23600 | desktop 1440 | todo | Buttons locked. A failed registration is not drawn (STU-Q-007). |

## AD-STU-07 Registration success

Route: `/students/:studentId/registered`. Rules: STU-BR-15, 18. Differences 35, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=268-5104 | desktop 1440 | todo | Admission number, roll number and missing documents. |

## AD-STU-08 Bulk CSV import

Route: `/students/import`, then `/students/import/:importId`. Needs `students.import`. Rules: STU-BR-32 to 41. Differences 6, 18 to 23.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Upload | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-12352 | desktop 1440 | todo | Template download, session, file. |
| Validating | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-12902 | desktop 1440 | todo | Runs on the server; the address shows the progress again after leaving. |
| Errors found | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-13428 | desktop 1440 | todo | Rows to fix, "Download error report", import only the valid rows. |
| Importing | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=306-21608 | desktop 1440 | todo | No notification is promised. |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-14088 | desktop 1440 | todo | The invitations card is hidden. |

## AD-STU-11 Student profile · Overview

Route: `/students/:studentId`. Needs `students.view`, like every profile tab. Rules: STU-BR-01, 03, 17, 45. Differences 24, 28, 29, 33. The header, the tabs and the More actions menu are shared by every tab: four tabs are hidden, and "Edit profile" stays hidden until STU-Q-001.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=270-5110 | desktop 1440 | todo | Key details and Guardians cards only. The badges for a planned move and a planned leaving date are drawn on AD-STU-12 and 13 / Success; "New admission" and "Left" are not (STU-Q-007). |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-15901 | desktop 1440 | todo | – |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-16177 | desktop 1440 | todo | "Try again". |

## AD-STU-12 Allocate class (dialog)

Route: over the list or the profile, no route of its own. Needs `students.allocate_class`. Rules: STU-BR-09, 42, 43. Differences 2, 24, 35, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-7930 | desktop 1440 | todo | – |
| Section full | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-8024 | desktop 1440 | todo | Refused, not only a warning. |
| Field errors | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-22475 | desktop 1440 | todo | – |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-22768 | desktop 1440 | todo | – |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=296-16663 | desktop 1440 | todo | Toast with Undo, approved text. The profile shows the badge "Moves to Grade 7 C on 1 Dec 2026". |

## AD-STU-13 Transfer student (dialog)

Route: over the list or the profile, no route of its own. Needs `students.transfer`. Rules: STU-BR-44 to 48. Differences 25, 26, 35, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Form | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-8136 | desktop 1440 | todo | No fees box. Opens AD-STU-14 to confirm. |
| Field errors | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-23026 | desktop 1440 | todo | – |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-23340 | desktop 1440 | todo | – |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-8304 | desktop 1440 | todo | Approved text. The profile shows the badge "Leaving 20 Dec 2026". "Cancel transfer" waits for STU-Q-006. |

## AD-STU-14 Transfer confirmation (dialog)

Route: over AD-STU-13. Needs `students.transfer`. Rules: STU-BR-44, 46. Differences 26, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-8233 | desktop 1440 | todo | Approved text. The focus starts on the safe button. |

## AD-STU-15 Student profile · Personal details

Route: `/students/:studentId/personal`. Rules: STU-BR-30, 57 to 63.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=270-5511 | desktop 1440 | todo | Read-only, with "Last updated {date} by {name}". |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-22973 | desktop 1440 | todo | – |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-23239 | desktop 1440 | todo | – |

## AD-STU-16 Student profile · Guardians

Route: `/students/:studentId/guardians`. Rules: STU-BR-22 to 30, 64, 65. Differences 33, 34, 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=270-5819 | desktop 1440 | todo | "Link a parent" needs `parents.edit`. Changing the relationship and "Make primary contact" wait for STU-Q-006. |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-23515 | desktop 1440 | todo | – |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-23800 | desktop 1440 | todo | – |

## AD-STU-17 Link a parent (dialog)

Route: over AD-STU-16 and AD-STU-03. Needs `parents.edit` on the profile, `students.create` in registration. Rules: STU-BR-25 to 29. Differences 9, 11, 34 to 36.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-7634 | desktop 1440 | todo | – |
| No match | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-7764 | desktop 1440 | todo | "Register a new parent" is hidden. |
| Field errors | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-21855 | desktop 1440 | todo | – |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-22190 | desktop 1440 | todo | – |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=273-7861 | desktop 1440 | todo | Approved text (STU-Q-002). |

## AD-STU-18 Student profile · Academics

Route: `/students/:studentId/academics`. Difference 30.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=270-6165 | desktop 1440 | todo | Session, class, class teacher and status only. |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-24095 | desktop 1440 | todo | – |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-24453 | desktop 1440 | todo | – |

## AD-STU-23 Student profile · Documents

Route: `/students/:studentId/documents`. Changes and opening files need `students.manage_documents`. Rules: STU-BR-04, 49 to 54. Differences 4, 14 to 16, 36. "Mark verified", the type choice and the teacher view wait for STU-Q-006.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=272-7566 | desktop 1440 | todo | "View" opens the file in the browser. |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=296-16927 | desktop 1440 | todo | – |
| Empty | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=296-17728 | desktop 1440 | todo | Approved text. |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=296-17366 | desktop 1440 | todo | – |
| No results | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=306-21884 | desktop 1440 | todo | – |
| Uploading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=306-22267 | desktop 1440 | todo | – |
| Upload done | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-27769 | desktop 1440 | todo | – |
| Upload failed | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=296-18090 | desktop 1440 | todo | – |

## AD-STU-24 Delete document (dialog)

Route: over AD-STU-23. Needs `students.manage_documents`. Rule: STU-BR-54.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-33015 | desktop 1440 | todo | – |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-33330 | desktop 1440 | todo | – |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-33654 | desktop 1440 | todo | The row shows Missing with "Upload file" only. |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-34052 | desktop 1440 | todo | The file is still there. |

## Later: not built in this module

Hidden, not shown disabled (R1-Q3).

| Page / state | Figma URL (with node-id) | Status | Waits for |
| ------------ | ------------------------ | ------ | --------- |
| AD-STU-09 Promotion / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-27327 | later | Results and Fees |
| AD-STU-09 Promotion / Review | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-10247 | later | Results and Fees |
| AD-STU-09 Promotion / Promoting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=306-21146 | later | Results and Fees |
| AD-STU-09 Promotion / Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-10970 | later | Results and Fees |
| AD-STU-09 Promotion / Partial failure | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=276-11661 | later | Results and Fees |
| AD-STU-10 Promotion confirmation / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-27644 | later | Results and Fees |
| AD-STU-19 Attendance tab / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=270-6560 | later | Attendance |
| AD-STU-19 Attendance tab / Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-24821 | later | Attendance |
| AD-STU-19 Attendance tab / Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-25143 | later | Attendance |
| AD-STU-20 Homework tab / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=272-6500 | later | Homework |
| AD-STU-20 Homework tab / Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-25475 | later | Homework |
| AD-STU-20 Homework tab / Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-25795 | later | Homework |
| AD-STU-20 Homework tab / Empty | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=306-23232 | later | Homework |
| AD-STU-21 Examinations tab / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=272-6859 | later | Examinations |
| AD-STU-21 Examinations tab / Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-26125 | later | Examinations |
| AD-STU-21 Examinations tab / Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-26449 | later | Examinations |
| AD-STU-22 Transport tab / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=272-7241 | later | Transportation |
| AD-STU-22 Transport tab / Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-26783 | later | Transportation |
| AD-STU-22 Transport tab / Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-27050 | later | Transportation |

## Not designed yet

| Needed | Status | Question |
| ------ | ------ | -------- |
| Edit profile (AD-STU-15 in edit mode) | needs-design-answer | [STU-Q-001](../../execution/students/questions/STU-Q-001-edit-profile-frame.md) |
| Status filter, draft rows and rows of students who left (AD-STU-01) | needs-design-answer | [STU-Q-003](../../execution/students/questions/STU-Q-003-drafts-on-student-list.md) |
| Controls the rules need: session field, delete draft, cancel transfer, correct a guardian link, verify a document and others | needs-design-answer | [STU-Q-006](../../execution/students/questions/STU-Q-006-missing-controls.md) |
| States without a frame: open menus, some field errors, failed saves, two profile badges | needs-design-answer | [STU-Q-007](../../execution/students/questions/STU-Q-007-missing-states.md) |

Text corrections for the designer, nothing blocked: STU-Q-002, 004 and 005.

## Shared components seen on these pages

Already in `frontend/src/components/ui/`: `BrandLogo`, `Button` (Primary, Tertiary), `Checkbox`, `Input` (Text, Password), `Alert`.

New, built once before the pages (the numbers are AD-STU pages):

| Component | Figma node | Used on |
| --------- | ---------- | ------- |
| Button / Secondary, Destructive, Ghost-Icon | 212:188, 212:384, 212:464 | all; Destructive on 14, 24 |
| Input / Select with Dropdown menu | 214:329, 213:78 | 02, 03, 04, 08, 12, 13, 17 |
| Input / Date with Date picker / Calendar | 214:482, 213:135 | 02, 12, 13 |
| Input / Search | 214:269 | 01, 17, 23 |
| Input / FileUpload | 214:688 | 05, 08, 23 |
| Radio | 215:350 | 04, 12, 17 |
| Page header, Card header, Breadcrumb | 262:2770, 262:2786, 217:561 | page header 01 to 08; breadcrumb from 02 |
| Detail item, List item | 262:2804, 262:2803 | 06, 11 to 17 |
| Avatar, Badge, Skeleton, Empty state | 246:2084, 246:2100, 246:2126, 248:2290 | 01, 11 to 18, 23 |
| Filter bar with Chip / Filter | 248:2251, 246:2122 | 01 |
| Table, Pagination | 248:2618, 247:2327 | 01; the table also on 08 |
| Nav / Tabs | 217:634 | 11 to 18, 23 |
| Progress / Steps, Progress / Bar | 266:2890, 250:2637 | steps 02 to 06, 08; bar 08, 23 |
| Stat card | 246:2146 | 08 |
| Modal, Confirmation dialog, Toast | 251:2618, 251:2665, 250:2570 | 12, 13, 14, 17, 23, 24 |

Icons are downloaded from Figma when a component is built.

## Design questions

- No tablet or mobile frames. Pages are built responsive from 375 px (frontend rules), with the library's collapsed sidebar on laptops and the drawer on phones. How the student table looks on a phone is in STU-Q-007.
- The library says 10 rows per page and the frame shows 5; the developer chose 25 (R2-Q27).
