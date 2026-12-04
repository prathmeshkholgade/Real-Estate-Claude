# parents: execution board

Prefix `PAR`. Branch `feature/parents`. Spec: [docs/modules/parents/README.md](../../modules/parents/README.md) (stages 1 and 2 approved, stage 3 waits for approval). Rules: [issue-tracker.md](../../agents/issue-tracker.md).

## Tickets

None yet (stage 5).

## Open questions

| ID | Question | For | Blocks |
| -- | -------- | --- | ------ |
| [PAR-Q-001](questions/PAR-Q-001-missing-frames.md) | Screens and controls the rules need but Figma does not have: edit mode, app access, the mark, pick-up permission and others | designer | each screen or control only |

Answered: [PAR-Q-002](questions/PAR-Q-002-record-unlinking.md) (unlinking is recorded in a new table), [PAR-Q-003](questions/PAR-Q-003-empty-place-when-linking.md) (only the newly linked guardian can get an empty place).

## Dependencies on students

Details: "Dependencies" in the [spec](../../modules/parents/README.md).

| Item | Who | When |
| ---- | --- | ---- |
| Changed rules STU-BR-26, 27, 65 and 67 | The developer tells the students session, which updates its own spec | Before students part 2 is built |
| Registration and linking skip a parent who is marked "No app access" for any child, with tests | This module, in students code | After `origin/feature/students` is merged into this branch |
| "Make primary contact" refuses a marked guardian, with tests | This module, in students code | After students part 2 is merged into this branch |
| Registration that fills an empty address raises the parent's version, with tests | This module, in students code | After `origin/feature/students` is merged into this branch |
| Linking gives an empty second place only to the new guardian, never to one who was already linked (PAR-BR-43) | The developer tells the students session | Before linking is built (students part 2) |

## Open items

| Item | Decided | Covered meanwhile |
| ---- | ------- | ----------------- |
| A parent marked for one child still gets access to another child as primary contact, through registration or an import, and the admissions officer does not see the mark | Developer, 2026-12-04: accepted as a known risk (spec, "Known risk") | Staff with `parents.edit` check by hand |

## Decisions

| ID | Decision |
| -- | -------- |
| DEC-006 (project) | The students module creates `parents` and `student_guardians`. This module extends them only through new migrations |
| DEC-008 (project) | "No app access" is a mark on the guardian link, whoever changes it locks the parent, and unlinking is recorded |

The developer's answers are in the spec, marked R1-Qn and R2-Qn.
