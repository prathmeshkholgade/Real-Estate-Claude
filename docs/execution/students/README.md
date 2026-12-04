# students: execution board

Prefix `STU`. Branch `feature/students`. Spec: [docs/modules/students/README.md](../../modules/students/README.md) (stages 1 to 3 finished; stage 4 of part 1 approved; next are its tickets). Rules: [issue-tracker.md](../../agents/issue-tracker.md).

## Build plan (developer, 2026-12-03: two parts)

The database covers both parts. Each part has its own API contract, tickets, build, browser tests and review.

| Part | Contains |
| ---- | -------- |
| 1. Register and find students | Sidebar, top bar and "Log out" in the user menu; shared components; student list with search, filters and export; registration with drafts, guardians, class and documents; profile pages with documents |
| 2. Everything else | CSV import; class change and undo; transfer and cancel; linking a parent and correcting guardians; editing a student (API now, the screen waits for STU-Q-001) |

- Part 2 also follows the mark "No app access" (STU-BR-93, developer, 2026-12-04), which changed STU-BR-26, 27, 65 and 67. Making a guardian the primary contact must refuse a marked one, with a new text in the contract of part 2, and linking a parent must not give a marked guardian app access. The Parents module adds the column in its own migration, so part 2 needs that migration first. The reference protocol (`makePrimaryContact`) does not know the mark yet. Part 1 does not change.
- Inside a part: contract and shared pieces first, one at a time; then independent tickets in parallel.
- The developer is asked to approve each part's contract with its texts, and to try each finished part. In between only if a rule or table must change, or something is blocked.
- Nothing is merged into `testing` until the developer asks. Part 1 alone is not for a real school ("Go-live conditions" in [PROJECT.md](../../PROJECT.md)).

## Tickets

None yet (stage 5).

## Open questions

| ID | Question | For | Blocks |
| -- | -------- | --- | ------ |
| [STU-Q-001](questions/STU-Q-001-edit-profile-frame.md) | The "Edit profile" screen has no Figma frame | designer | the edit screen only |
| [STU-Q-003](questions/STU-Q-003-drafts-on-student-list.md) | The status filter (Enrolled, Drafts, Left) is missing on the student list | designer | the drafts and left parts of the list screen |
| [STU-Q-004](questions/STU-Q-004-figma-text-corrections.md) | Figma texts that contradict the decided rules | designer | nothing |
| [STU-Q-006](questions/STU-Q-006-missing-controls.md) | Controls the rules need but Figma does not have: session field, delete draft, cancel transfer, correct a guardian link, verify document and others | designer | each control only |
| [STU-Q-007](questions/STU-Q-007-missing-states.md) | States without a frame: open menus, some field errors, failed saves, two profile badges | designer | nothing: built from library components meanwhile, texts approved in stage 4 |

Answered: [STU-Q-002](questions/STU-Q-002-third-guardian-message.md) (text for a guardian linked without app access; the designer still updates AD-STU-17), [STU-Q-005](questions/STU-Q-005-proposed-texts.md) (texts approved; the designer still updates Figma).

## Open items

| Item | Decided | Covered meanwhile |
| ---- | ------- | ----------------- |
| A transfer does not check fees (STU-BR-48) | Developer, 2026-12-03: wait for the Fees module, which must add the check and the fees box on AD-STU-13 | Nothing: staff check fees outside the system |
| A wrong parent phone number cannot be corrected, and a wrongly linked parent cannot be unlinked (STU-BR-66, 67) | Developer, 2026-12-03: wait for the Parents module, which is a go-live condition | Nothing |
| Full promotion after Results and Fees, or a simpler one earlier | Open: "Open decision" in [PROJECT.md](../../PROJECT.md) | The tables support both |
| No real school goes live before the go-live conditions are met | Developer, 2026-12-03: "Go-live conditions" in [PROJECT.md](../../PROJECT.md) | Sample data in development and tests |
| A student who left cannot come back, and a transfer cannot be cancelled after the last day | Developer, 2026-12-03: re-admission is a go-live condition; no table change now | Nothing |
| How long records of students who left are kept | Open for the school's data protection owner; no effect on the tables | They are kept |
| An optional document (report card, medical fitness certificate) cannot be uploaded on the profile, and not again after it was deleted there | Developer, 2026-12-04: wait for the designer's upload control with a type choice ([STU-Q-006](questions/STU-Q-006-missing-controls.md)). Must be solved before a real school goes live | The API accepts it; "Replace" works for a file that is there |
| "Log out" moves from Home into the user menu, with the auth tests that use it | Developer, 2026-12-03 ([figma.md](../../modules/students/figma.md), "App shell") | The button stays on Home until the shell is built |

## Decisions

| ID | Decision |
| -- | -------- |
| DEC-006 (project) | The students module creates the grades, sections, parents and guardian tables; "class" means grade plus section |

The developer's answers are in the spec, marked R1-Qn and R2-Qn.
