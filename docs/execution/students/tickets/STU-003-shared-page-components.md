# STU-003: Build the shared page, table and dialog components

- **Status:** ready-for-agent
- **Module:** students
- **Blocked by:** STU-002
- **Cites:** docs/modules/students/figma.md §Shared components
- **Figma:** Page header (262:2770), Card header (262:2786), Detail item (262:2804), List item (262:2803), Badge (246:2100), Skeleton (246:2126), Empty state (248:2290), Filter bar (248:2251), Chip / Filter (246:2122), Table (248:2618), Pagination (247:2327), Tabs (217:634), Modal (251:2618), Confirmation dialog (251:2665), Toast (250:2570)

## What to build

The parts of lists, profiles and dialogs exist once, look like the library, and can be used by every module.

## Acceptance criteria

- [ ] Every variant and state of the nodes above is built.
- [ ] The table has sortable headers that tell screen readers the order, rows that can be ticked, and scrolls inside its card on a phone (STU-Q-007).
- [ ] Dialogs keep the focus inside, close with Escape unless something is being saved, and return the focus. A confirmation starts on the safe button.
- [ ] A toast is announced to screen readers, can be closed, and stays after a change of page.
- [ ] Tabs are links with their own address.
- [ ] Component tests cover states, keyboard and focus; compared with Figma screenshots.
- [ ] The tests are listed in TEST-CASES.md with their results.

## Out of scope

- Stat card: only the import (part 2) uses it.

## Verification

Filled when done.
