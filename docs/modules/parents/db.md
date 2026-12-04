# parents: database

> **Status: the design was approved by the developer on 2026-12-04 and is implemented** in `backend/src/migrations/20261204160000-extend-parents.cjs` (DEC-008). The finished stage 3 waits for the developer's approval.

Designed with the `db-architect` instructions and `/db-design`. Spec: [README.md](README.md) (PAR-BR-01 to 42). This module extends two tables of the students module and adds one. Conventions, names, "today" and the lock order are those of [students/db.md](../students/db.md) and are not repeated.

## Overview

| Table | Change | Why |
| ----- | ------ | --- |
| `parents` | 4 new columns | Alternate number (PAR-BR-12); two people editing one parent, and "Last updated by" (PAR-BR-20, 21) |
| `student_guardians` | 2 new columns | The mark "No app access" (PAR-BR-33); pick-up permission (PAR-BR-26) |
| `guardian_unlinkings` | new table | Who unlinked a guardian, and when (PAR-BR-42) |

Existing columns, indexes, triggers and migrations stay as they are. Every new column has a default, so the students code that does not know them keeps working.

## ERD

```mermaid
erDiagram
  parents ||--o{ student_guardians : "is guardian in"
  students ||--o{ student_guardians : "has"
  parents ||--o{ guardian_unlinkings : "was unlinked in"
  students ||--o{ guardian_unlinkings : "lost"
  users |o--o{ parents : "last changed"
  users |o--o{ guardian_unlinkings : "unlinked"

  parents {
    int id PK
    int school_id FK
    varchar alternate_number "new"
    int version "new"
    datetime last_changed_at "new"
    int last_changed_by_user_id FK "new"
  }
  student_guardians {
    int id PK
    int student_id FK
    int parent_id FK
    tinyint app_access_slot "1, 2 or NULL"
    boolean no_app_access "new: the mark"
    boolean may_pick_up "new"
  }
  guardian_unlinkings {
    int id PK
    int school_id FK
    int student_id FK
    int parent_id FK
    enum relationship
    boolean had_no_app_access
    datetime unlinked_at
    int unlinked_by_user_id FK
  }
```

Only the keys and the new columns are shown for the two existing tables.

## Tables

### parents (new columns)

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| alternate_number | VARCHAR(16) | yes | NULL | `chk_parents_alternate_number_format`: `+91` and 10 digits, the first 1 to 9; `chk_parents_alternate_number_differs`: not equal to `mobile` | optional, 10 digits starting 1 to 9, stored as `+91` and 10 digits | Not unique and not indexed: it is neither searched nor used for signing in. The second CHECK also holds when the mobile changes. |
| version | INT UNSIGNED | no | 1 | – | integer, positive, required when saving | Raised with every change of the parent's own details. |
| last_changed_at | DATETIME | no | CURRENT_TIMESTAMP | – | – | Existing rows get their `created_at`, not the day of the migration. |
| last_changed_by_user_id | INT UNSIGNED | yes | NULL | `fk_parents_last_changed_by` → `users.id` SET NULL | – | Same school: trigger. NULL for parents from before this migration. The profile then shows the date without a name. |

Index: `idx_parents_last_changed_by_user_id`, which serves the foreign key.

Triggers: `trg_parents_changed_by_insert` and `trg_parents_changed_by_update` refuse an account of another school.

### student_guardians (new columns)

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| no_app_access | BOOLEAN | no | 0 | `chk_student_guardians_no_app_access`: a marked guardian has no slot | – | The mark, for this guardian and this child. Who set it is in `last_changed_by_user_id`, until the link is corrected again. |
| may_pick_up | BOOLEAN | no | 0 | – | boolean | Not allowed until someone sets it. |

The CHECK proves PAR-BR-34 in the database: a marked guardian cannot have app access and cannot be the primary contact (slot 1). **It already protects the mark before "Make primary contact" of students part 2 knows it:** MySQL refuses the change, although with a technical error instead of our message.

No new index. "Is this parent marked for any child?" reads the few links of one parent through `idx_student_guardians_school_id_parent_id`.

### guardian_unlinkings (new)

One row per unlinking, written in the same transaction as the deletion of the link. Rows are never changed. No screen reads them yet.

| Column | Type | Null | Default | Constraint | Notes |
| ------ | ---- | ---- | ------- | ---------- | ----- |
| id | INT UNSIGNED | no | auto | PK | |
| school_id | INT UNSIGNED | no | – | part of both school keys | |
| student_id | INT UNSIGNED | no | – | `fk_guardian_unlinkings_student` (school) → `students` RESTRICT | |
| parent_id | INT UNSIGNED | no | – | `fk_guardian_unlinkings_parent` (school) → `parents` RESTRICT | |
| relationship | ENUM('mother','father','guardian','grandmother','grandfather') | no | – | – | As it was on the link. |
| had_no_app_access | BOOLEAN | no | – | – | Whether the guardian was marked. |
| unlinked_at | DATETIME | no | CURRENT_TIMESTAMP | – | Written in UTC by the service. Takes the place of `created_at`; there is no `updated_at`. |
| unlinked_by_user_id | INT UNSIGNED | yes | NULL | `fk_guardian_unlinkings_unlinked_by` → `users.id` SET NULL | Filled by the service; NULL only if the account was deleted. |

Indexes: `(school_id, student_id)` and `(school_id, parent_id)` serve the keys and later questions about a student or a parent; `(unlinked_by_user_id)` serves its key.

Triggers: `trg_guardian_unlinkings_by_insert` refuses an account of another school. `trg_guardian_unlinkings_append_only` (BEFORE UPDATE) refuses every change. MySQL does not fire it for `SET NULL` of a deleted account.

The same parent can be linked and unlinked several times, so nothing is unique here.

## Simultaneous changes

The lock order is that of the students module: the student, then the parents by ascending id. All of it runs at `READ COMMITTED` and is repeated after a deadlock, as there. The reference for the services is `backend/src/test/parentsProtocol.js`. Its function `nextForAppAccess` is the one place that decides who gets access automatically.

| Action | Locks | Checked under the locks |
| ------ | ----- | ----------------------- |
| Edit a parent | parent | `version`; emptying the mobile: no slot for any child; emptying the address: not in slot 1 for any child; the resulting mobile and alternate number differ. A mobile that another parent got at the same moment is refused by the unique index, and the service names that parent (PAR-BR-11) |
| Give app access | student, then the parents of the new and the previous second guardian | student has not left, `guardians_version`, not marked for this child, has a mobile |
| Remove access, set or remove the mark | student, then **the parent** | student has not left, `guardians_version`, not the primary contact; not marked already, or marked when the mark is removed (otherwise the last person would replace the one who marked) |
| Link a guardian (students part 2) | student, then the parents of all its guardians **and the new one** | as in the students module; a free second place: see the last row. Who can get it is open ([PAR-Q-003](../../execution/parents/questions/PAR-Q-003-empty-place-when-linking.md)); these locks are right for both answers |
| Unlink | student, then the parents of all its guardians | student has not left, `guardians_version`, not the only guardian, not slot 1; then who gets a free place |
| Change pick-up permission | student | student has not left, `guardians_version` |
| Automatic access: registration, linking, a place freed by unlinking | as above; the parents are locked **before** the marks are read | the parent has a mobile and no mark for any child of the school |

**Why a mark locks the parent.** Automatic access depends on the marks of the same parent for *other* children. Those links belong to other students, so the student's lock does not help. Example: the principal marks Rohit for Diya while an admissions officer registers Diya's brother with Rohit as second guardian. Both lock Rohit's row. If the mark comes first, the registration waits, sees it and gives no access. If the registration comes first, Rohit had access before he was marked, which PAR-BR-38 allows.

Marking, unlinking, app access and pick-up permission raise the student's `guardians_version`. They never raise the parent's `version`.

## Who enforces each rule

"DB" means MySQL refuses it even if the code has a bug.

| PAR-BR | Who | How |
| ------ | --- | --- |
| 01 | DB + service | School keys and triggers; every read is filtered by school |
| 02 to 09 | Service | Reads only |
| 10, 11 | DB + service | NOT NULL name, unique mobile, formats |
| 12 | DB | Two CHECKs |
| 13 to 15, 22 | Service | Permission; one transaction; the linking code of the students module |
| 16, 18, 19 | Service | Permission; address under the parent's lock. No constraint, because an import may leave it empty |
| 17 | DB + service | Existing trigger, and the parent's lock |
| 20, 21 | Service | `version` is compared and raised in one UPDATE |
| 23 | Service | Under the student's lock |
| 24 | DB | The keys to `parents` are RESTRICT |
| 25 | Service | `guardians_version` |
| 26, 27, 41 | DB + service | Default 0, its own column; the mark never touches it |
| 28 | DB + service | Existing slots: at most 2, the primary contact is one of them |
| 29 to 31, 33, 35, 37, 38 | Service | Under the locks above |
| 32, 40 | Model + service | The model leaves the mark out of every query. Only the scope `withMark` reads it, for people with `parents.edit` and for the checks under the locks |
| 34 | DB + service | CHECK; the service gives the message |
| 36 | Service | Under the parent's lock. MySQL cannot tell automatic access from access given by hand |
| 39 | DB | The mark is a column of the link and goes with it |
| 42 | DB + service | Same transaction; append-only trigger |

## Personal data and retention

| Where | What | Kept |
| ----- | ---- | ---- |
| `parents.alternate_number` | A phone number | With the parent |
| `student_guardians.no_app_access` | Can point to a family dispute. Never in logs, lists or exports | With the link |
| `student_guardians.may_pick_up` | Who may collect a child | With the link |
| `guardian_unlinkings` | Past family links, the mark, and the staff account | No rule deletes it. How long is open for the school's data protection owner, as for students and parents |

## Migration

One new file, `20261204160000-extend-parents.cjs`. `down` removes exactly what `up` added; it loses the marks, pick-up permissions, alternate numbers and unlinking records, so it is only for development.

- It fills `last_changed_at` of existing parents from `created_at`, and changes no other existing value.
- If a step fails, the steps already done are undone. The two tables stay, so every step has its own undo, and `down` is the same list backwards.
- `lib/schemaKit.cjs` is frozen and is not edited.
- Some students tests compare their tables with the whole database (`students.schema.test.js`, `students.isolation.test.js`, `students.models.test.js`, `students.migrations.test.js`). They got the new names added, and nothing else was changed in them. `students.migrations.test.js` needed no change.
- `seeders/helpers/deleteStudentsData.cjs` (undo of the sample data, and tests) deletes `guardian_unlinkings` first, because its keys are RESTRICT.

## Assumptions

1. A staff member who unlinks is recorded, but setting and removing the mark keeps only the last change of the link (as STU-BR-85).
2. A parent added by registration gets no name in "Last updated by" until this module adds it in the students code, together with the change for a filled-in address (spec, "Dependencies").
