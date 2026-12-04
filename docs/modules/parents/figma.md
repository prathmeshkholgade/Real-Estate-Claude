# parents – Figma pages

> **Stage 2, approved by the developer on 2026-12-04**, with the routes below.

One row per Figma frame. Used by `/figma-to-module`. Status: `todo` | `in-progress` | `matches-figma` | `needs-design-answer` | `later` (waits for another module, not built here).

File key `xDYOVupqR2rj80pAQUKnfS`, page "04 - School Administration", section "Parents" (306:23604). Every frame is desktop 1440 wide; there is no tablet or mobile frame. Each frame has an "Annotation · <frame name>" next to it. 99 Spec: 314:32970, Connections: 314:32949, Flow: 314:32877, Cover: 314:32847.

Business rules, texts and "Differences from Figma" (by number) are in [README.md](README.md). **The frames are the source for the look, the spec for texts and behaviour.** The blue numbered circles on the frames are annotation markers and are not built.

## Summary

| | Pages | Frames |
| - | ----- | ------ |
| Built in this module | 5 | 21 |
| of these, waiting for the linking code of students part 2 | 1 (AD-PAR-05) | 5 |

The sidebar, top bar and user menu are built by the students module. This module adds only the sidebar item "Parents", shown to people with `parents.view`.

## Addresses

| Address | Page | Needs |
| ------- | ---- | ----- |
| `/parents` | AD-PAR-01 | `parents.view` |
| `/parents/new` | AD-PAR-02 | `parents.create` |
| `/parents/:id` | AD-PAR-03; the dialogs AD-PAR-04 and 05 open over it | `parents.view` |
| `/parents/:id/edit` | Edit mode of AD-PAR-03 (no frame yet, PAR-Q-001) | `parents.edit` |

An address holds only the parent's number, never a name or phone number. As on the student list, the address of `/parents` keeps the filters, sort and page, but never the search text. Nothing about a parent is written to localStorage or sessionStorage.

## AD-PAR-01 Parent list

Route: `/parents`. Rules: PAR-BR-02 to 09. Differences 3, 6, 7, 8, 13.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=279-12318 | desktop 1440 | todo | Search; chips Child's grade, Relation and Children; sortable Parent, Phone and Children columns; 25 rows per page. "Add parent" and "Export list" need `parents.create`. The row menu has "View profile", and "Edit parent" with `parents.edit`. Hidden: "Send app invitations", App status column and chip, "Resend app invitation", "new". |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=279-13036 | desktop 1440 | todo | Skeleton rows. |
| First use | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=279-13366 | desktop 1440 | todo | No parents yet. Without `parents.create` there is no "Add parent" (PAR-Q-001). |
| No results | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-15336 | desktop 1440 | todo | "Clear filters". The text names the search and the filters in use. |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=279-13599 | desktop 1440 | todo | "Try again"; search and filters are kept. |
| Rows selected | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=310-28847 | desktop 1440 | todo | "Export selected" and "Clear selection" only. Without `parents.create` there are no checkboxes. |

## AD-PAR-02 Add parent

Route: `/parents/new`. Rules: PAR-BR-10 to 15, 26. Differences 2, 3, 5, 9, 11.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=282-13543 | desktop 1440 | todo | "Alternate number (optional)" takes the place of App language (PAR-Q-001). Mobile and address are optional. The card "Children at …" needs `parents.edit` and waits for students part 2; it then also holds Relationship and Pick-up permission, shown once a child is chosen. Hidden: the invitation checkbox and texts about the app and the gate team. |
| Field errors | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=282-13937 | desktop 1440 | todo | The alert above the form and the messages from `shared/`. |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=305-24183 | desktop 1440 | todo | Buttons locked. |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=282-15247 | desktop 1440 | todo | The list with a message and "View profile". The new row is highlighted if it is on the page shown. |

## AD-PAR-03 Parent profile

Route: `/parents/:id`. Rules: PAR-BR-03, 16 to 21, 24 to 41. Differences 3 to 6, 10, 11.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=282-14332 | desktop 1440 | todo | Cards "Contact information" and "Linked children". The badge "2 children linked" stays. A child's row opens the student profile. Hidden: "Message parent", "Communication history", the app and fees badges, App language, Preferred contact, ID proof, bus details. App access, mark and pick-up permission have no design (PAR-Q-001). |
| Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-16457 | desktop 1440 | todo | Skeleton cards. The name is shown only if the list has already loaded it. |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-16720 | desktop 1440 | todo | "Try again". Without a known name: "Couldn’t load this profile". |

Without a frame, all in PAR-Q-001: edit mode, app access, the mark, pick-up permission, "No children linked", a child who left.

## AD-PAR-04 Unlink child confirmation

Route: over `/parents/:id`. Needs `parents.unlink`. Rules: PAR-BR-23 to 25, 39, 42. Differences 1, 10, 11.

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=282-14758 | desktop 1440 | todo | With the texts of the spec, and the warning about the mark. |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=339-36284 | desktop 1440 | todo | Buttons and Close locked. |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=339-36702 | desktop 1440 | todo | The profile with a message; the child is gone from the list. |

## AD-PAR-05 Link a child (dialog)

Route: over `/parents/:id`. Needs `parents.edit`. Rules: PAR-BR-22, 31, 36, 37 and STU-BR-25 to 29. Differences 11, 12. **The whole dialog, and the button "Link a child", wait for the linking code of students part 2.**

| State | Figma URL (with node-id) | Breakpoints in Figma | Status | Notes |
| ----- | ------------------------ | -------------------- | ------ | ----- |
| Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-34402 | desktop 1440 | todo | Search by name or admission number, relationship, "Make this parent the primary contact". |
| Field errors | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=339-37132 | desktop 1440 | todo | Relationship missing. |
| Submitting | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-34703 | desktop 1440 | todo | Buttons locked. |
| Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-35004 | desktop 1440 | todo | The profile with a message. The frame's list does not show the new child; we show it. |
| Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-35238 | desktop 1440 | todo | The dialog stays open with the entries. |

## Shared components seen on these pages

The students module builds most of them first ([students/figma.md](../students/figma.md), "Shared components"): buttons, Select, Search, Page header, Card header, Breadcrumb, Detail item, List item, Avatar, Badge, Skeleton, Empty state, Filter bar, Table, Pagination, Radio, Modal, Confirmation dialog, Toast. They arrive here with "layout pushed" and are reused, not rebuilt. `Alert`, `Checkbox` and `Input / Text` exist already.

New, not in the list of the students module:

| Component | Figma node | Used on |
| --------- | ---------- | ------- |
| Input / Textarea | 214:596 | 02, edit mode. The students wizard may need it for an address too: check before building |
| Input / MultiSelect | 214:404 | 02, children |
| Table / Header row · Parent and Row · Parent | 262:2945, 262:2817 | 01: cells for the shared table, not a second table |

## Design questions

- Screens and controls without a frame: [PAR-Q-001](../../execution/parents/questions/PAR-Q-001-missing-frames.md).
- No tablet or mobile frames. Pages are built responsive from 375 px (frontend rules). The list on a phone follows the student list (STU-Q-007).
- The annotations of "Clear filters" and "Clear selection" point to AD-STU-01, and those of AD-PAR-02 / Success name student actions. These are copying mistakes; the parent list is meant.
