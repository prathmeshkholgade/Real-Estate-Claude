# students: execution board

Prefix `STU`. Branch `feature/students`. Spec: [docs/modules/students/README.md](../../modules/students/README.md) (stages 1 to 3 finished; stage 4 of part 1 approved; next are its tickets). Rules: [issue-tracker.md](../../agents/issue-tracker.md).

## Build plan (developer, 2026-12-03: two parts)

The database covers both parts. Each part has its own API contract, tickets, build, browser tests and review.

| Part | Contains |
| ---- | -------- |
| 1. Register and find students | Sidebar, top bar and "Log out" in the user menu; shared components; student list with search, filters and export; registration with drafts, guardians, class and documents; profile pages with documents |
| 2. Everything else | CSV import; class change and undo; transfer and cancel; linking a parent and correcting guardians; editing a student (API now, the screen waits for STU-Q-001) |

- Part 2 also follows the mark "No app access" (STU-BR-93, developer, 2026-12-04), which changed STU-BR-26, 27, 65 and 67. The mark counts for **any** child of the school when access is given automatically (PAR-BR-36). Part 2 builds linking and "Make primary contact" without the mark and does not wait for the column; the Parents module adds the column in its own migration, and then the checks in registration, linking and "Make primary contact", with tests (`docs/modules/parents/README.md` on `feature/parents`, "Dependencies"). Until then the mark is not offered to a real school.
- Linking in part 2 follows PAR-BR-43: an empty second place goes only to the new guardian, and nobody else's access changes, except with "Make this parent the primary contact" (STU-BR-27). `linkGuardian` in the reference protocol shows it (STU-TC-150 to 152). The contract of part 1 does not change.
- The contract of part 2 must give `losesAppAccess` (`{ parentId, fullName }` or `null`) for "Make primary contact" on the profile and for linking with "Make this parent the primary contact", so that the screen names who loses app access before saving, and must refuse an old `guardiansVersion` (STU-BR-94, developer, 2026-12-04). Take name and shape from the parents contract once it is on `feature/parents`. The text on screen is new and is approved with the contract of part 2.
- Inside a part: contract and shared pieces first, one at a time; then independent tickets in parallel.
- The developer is asked to approve each part's contract with its texts, and to try each finished part. In between only if a rule or table must change, or something is blocked.
- Nothing is merged into `testing` until the developer asks. Part 1 alone is not for a real school ("Go-live conditions" in [PROJECT.md](../../PROJECT.md)).

## Tickets

Part 1. Part 2 gets its tickets after its own contract.

| ID | Title | Blocked by | Status |
| -- | ----- | ---------- | ------ |
| [STU-001](tickets/STU-001-app-shell-sidebar-user-menu.md) | Show the sidebar, top bar and user menu on signed-in pages | – | done (2026-12-04) |
| [STU-002](tickets/STU-002-shared-form-components.md) | Build the shared form components | STU-001 | code written, not fully tested (2026-12-04) |
| [STU-003](tickets/STU-003-shared-page-components.md) | Build the shared page, table and dialog components | STU-002 | in progress |
| [STU-004](tickets/STU-004-students-api-foundation.md) | Prepare the students API: locks, dates, files and routes | STU-001 | in progress |
| [STU-005](tickets/STU-005-student-list-search-export.md) | List, search, filter and export students | STU-003, STU-004 | ready-for-agent |
| [STU-006](tickets/STU-006-register-student-api.md) | Register a student through the API | STU-004 | ready-for-agent |
| [STU-007](tickets/STU-007-student-documents-api.md) | Upload and manage student documents through the API | STU-004 | ready-for-agent |
| [STU-008](tickets/STU-008-student-profile-tabs.md) | Show the student profile with its tabs | STU-003, STU-004 | ready-for-agent |
| [STU-009](tickets/STU-009-profile-documents-tab.md) | Manage documents on the student profile | STU-007, STU-008 | ready-for-agent |
| [STU-010](tickets/STU-010-registration-details-class-steps.md) | Start a registration with details and class | STU-003, STU-005, STU-006 | ready-for-agent |
| [STU-011](tickets/STU-011-registration-guardians-step.md) | Add guardians and link existing parents in registration | STU-010 | ready-for-agent |
| [STU-012](tickets/STU-012-registration-review-and-success.md) | Review and register the student | STU-010, STU-011, STU-013 | ready-for-agent |
| [STU-013](tickets/STU-013-registration-documents-step.md) | Upload documents in registration | STU-007, STU-010 | ready-for-agent |
| [STU-014](tickets/STU-014-student-drafts-api.md) | Save, continue and register drafts through the API | STU-006, STU-007 | ready-for-agent |
| [STU-015](tickets/STU-015-registration-drafts-screens.md) | Save and continue a draft in the registration | STU-012, STU-014 | ready-for-agent |
| [STU-016](tickets/STU-016-part-1-journeys-and-review.md) | Check part 1 as a whole | STU-009, STU-015 | ready-for-agent |

### Order of part 1

| Step | Tickets | At the same time |
| ---- | ------- | ---------------- |
| 1 | STU-001, then push ("layout pushed") | no |
| 2 | STU-002, then 003; STU-004 next to them | yes: 004 is backend only, in its own worktree (developer, 2026-12-04: work faster) |
| 3 | STU-005, 006, 007, 008 | yes, all four |
| 4 | STU-009, 010, 014 | yes, all three, each as soon as its blockers are merged |
| 5 | STU-011, 013 | yes, both, and next to STU-009 and 014 |
| 6 | STU-012, then 015, then 016 | no |

Models (developer, 2026-12-04): Sonnet for the screens and components and for STU-005, 007 and 008; the session's own model for STU-004, 006 and 014 and for every review. The project's agents are not loaded in this chat, so general-purpose agents read and follow the files in `.claude/agents/`.

Tickets that run at the same time:

- Each has its own task worktree and branch, its own `_test` database and its own ports, because tests clean the database they use.
- Only this session edits `shared/`, `backend/src/routes/index.js`, `backend/src/models/index.js`, `frontend/src/app/`, `frontend/src/components/`, `frontend/src/styles/tokens.css`, `docs/` and migrations. A ticket reports what it needs there, and its test cases; this session adds them when it merges.
- Each ticket is reviewed before it is merged into `feature/students`.
- At most two run their full test suite at once: the laptop has 8 GB of memory, and timeouts appear when it is busy.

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
