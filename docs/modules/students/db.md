# students: database

> **Status: Approved by the developer on 2026-12-03 and implemented** (migrations, models, sample data and tests). Services, Joi schemas and messages come in later stages. The migrations have run only on the `_test` database.

Designed with the `db-architect` instructions and `/db-design` (phases 1 and 2). Spec: [README.md](README.md) (STU-BR-01 to 92). Rules: `.claude/rules/database.md`. Style and lessons: [auth/db.md](../auth/db.md), DEC-002, 003, 004, 006 and 007. Words follow `GLOSSARY.md`.

Everything comes from the spec, a decision or a Figma frame, unless it is marked **assumed**. All assumptions are listed in [Assumptions](#assumptions), and the answers to STU-DB-Q-01 to 05 in [Developer decisions](#developer-decisions).

## Overview

| Table | What it holds |
| ----- | ------------- |
| `grades` | The year levels a school runs, Nursery to Grade 12 |
| `sections` | One section of a grade in one academic session, with capacity and class teacher |
| `parents` | Parents and guardians of a school, shared by siblings |
| `students` | Registered students. Never a draft |
| `student_guardians` | Which parent is a guardian of which student: relationship, primary contact, app access |
| `student_enrolments` | Placement history: section and roll number, from when until when; also the waiting class change |
| `student_transfers` | Planned, finished and cancelled transfers, with the TC number |
| `student_drafts` | Saved registrations that are not finished |
| `student_draft_guardians` | The guardians typed or chosen in a draft |
| `student_documents` | Every uploaded document: of a student, of a draft, or still a temporary upload |
| `student_imports` | One CSV import: file, session, progress, result |
| `student_import_errors` | The rows to fix of an import |
| `school_counters` | The last admission number and TC number given, per school and year |

13 new tables. Two auth tables (`users`, `academic_sessions`) get one extra unique index each and no new column (STU-DB-Q-01).

Five ideas carry the design:

1. **Drafts are not students.** They have their own table, so a student row is always complete, and a draft takes no number, seat or parent record.
2. **Dates are read, not executed.** A student has no status column, and no job moves or removes anyone. Placements and transfers carry dates, and every query compares them with the school's today.
3. **A seat is a roll number.** Roll numbers in a section are unique while held and never above the capacity. So nobody can be given a seat that does not exist, even if the service has a bug. This is about **giving** seats: lowering the capacity of a section later is a check of Classes & sections.
4. **The school is part of every link.** Links between two school-owned rows are foreign keys over `(school_id, id)`, so MySQL refuses a link to another school's row.
5. **A version number guards drafts, students and guardian links**, so a second save never silently overwrites the first.

## Conventions

- InnoDB, `utf8mb4` / `utf8mb4_0900_ai_ci`, `DATETIME` in UTC, `underscored` names. `BOOLEAN` is `TINYINT(1)`.
- Every table has `created_at` and `updated_at` as in auth, except where noted. `updated_at` is technical: **no rule and no screen reads it.**
- `ON UPDATE RESTRICT` on every foreign key (DEC-004).
- `ON DELETE RESTRICT` for everything that belongs to a student, because the spec has no rule that deletes a student, parent, grade or section. `CASCADE` only for parts of a draft or an import, which the spec does delete. `SET NULL` only for "who did it" columns.
- **"Who did it" columns** (`…_by_user_id`) are `INT UNSIGNED NULL` with a key to `users.id`, `ON DELETE SET NULL`, and an index. A trigger refuses an account of another school, and also a super admin, who has no school. A composite key is not possible, because SET NULL would clear `school_id` too. The service fills them; they are NULL only if the account was deleted.
- **"(school) → table"** means the composite key `(school_id, x_id)` → `table (school_id, id)`. The parent table has the unique index `uq_<table>_school_id_id`, which exists only for this. These keys lead with `school_id`, like every query.
- **Formats** are CHECKs with `REGEXP_LIKE(column, '^…\z', 'c')`. `\z` and not `$`: in MySQL `$` also accepts a line break at the end. In the migrations the backslash is written twice, because MySQL removes one in a string (`hasFormat` in `lib/schemaKit.cjs`). The auth migration still has `$`; it is never edited.
- **Optional texts** are NULL or filled in, never `''` or only spaces: a CHECK on `occupation`, `address`, `previous_school`, `medical_note` and `new_school`, also in drafts. Joi trims and turns empty text into NULL, so nobody meets it.
- Generated columns are **VIRTUAL**. Models never declare or write them.
- `L.x` is a limit in `shared/src/limits.js` (`LIMITS.students`). Names, mobile and email reuse `LIMITS.auth` (100, 16, 254). The ENUM values are constants in `shared/src/constants/students.js`. Tests compare both with the database.
- **"Current session"** is a flag (`academic_sessions.is_current`) that somebody switches, not a date. A session can be over and still be the current one. Where a date matters, the date is compared too (STU-BR-86 to 88).
- The "Joi" column is the rule in `shared/`. `–` means a server value that is never accepted from a request.

### Names

`full_name` is `VARCHAR(100)` everywhere, like `users.full_name`.

Two layers (STU-BR-91):

1. **The shared functions** in `shared/src/text/names.js`. Stage 4's Joi rule `personName`, the import and the seeders all use them. `cleanName` turns every run of white space into one normal space and trims: all Unicode spaces, tab, line breaks, U+0085, U+200B, U+2060 and U+FEFF. `isAcceptableName` then refuses what is left of the control characters, the marks that turn the reading direction (U+202A to 202E, U+2066 to 2069), and a name with nothing visible in it. The zero-width joiner and non-joiner (U+200D, U+200C) stay, because Indian scripts need them.
2. **The CHECK** `chk_<table>_full_name`, for code that skips the functions. It refuses exactly what they would change or refuse. STU-TC-098 compares both for more than 130,000 characters. Nobody using the system meets it.

STU-BR-05 ignores capital letters and extra spaces, and STU-BR-91 the joiners, but **not** accents. The column's collation also ignores accents, so "José" would equal "Jose". A name comparison therefore uses two conditions:

```sql
WHERE school_id = :school AND date_of_birth = :dob
  AND full_name = :name                               -- uses the index
  AND full_name COLLATE utf8mb4_0900_as_ci = :name    -- the exact rule: accents count
```

The first finds the few candidates through the index `(school_id, date_of_birth, full_name)`. The second removes a name that differs by an accent or a vowel sign. Both ignore the joiners: tested with the same name with and without them in Hindi, Marathi, Malayalam, Urdu and Bengali, and with different names such as रवि and रवी, which stay different (STU-TC-100, 101). The list search uses the normal collation, so typing "Jose" still finds "José". It uses `LIKE`, which does **not** ignore the joiners: a name with one is found only if it is typed with one (STU-TC-102). No rule asks for more. One repository function does this comparison, also for parent names in an import.

### Today

`:today` is the date in the school's time zone (`schools.time_zone`). The service takes the time from the database (`UTC_TIMESTAMP()`), so several servers agree, and converts it in Node with `Intl`. `CONVERT_TZ` is not used, because it returns NULL when the server's time zone tables are not loaded. `CURRENT_DATE` is never used, because it is the UTC date.

## ERD

```mermaid
erDiagram
  schools ||--o{ grades : "runs"
  schools ||--o{ parents : "has"
  schools ||--o{ students : "has"
  schools ||--o{ student_drafts : "has"
  schools ||--o{ student_documents : "stores"
  schools ||--o{ student_imports : "runs"
  schools ||--o{ school_counters : "counts with"
  grades ||--o{ sections : "split into"
  academic_sessions ||--o{ sections : "for"
  users ||--o{ sections : "class teacher of"
  academic_sessions ||--o{ students : "admitted in"
  students ||--|{ student_guardians : "has"
  parents ||--o{ student_guardians : "is guardian in"
  students ||--|{ student_enrolments : "placed by"
  sections ||--o{ student_enrolments : "holds"
  students ||--o{ student_transfers : "leaves by"
  students |o--o{ student_documents : "has"
  student_drafts |o--o{ student_documents : "has"
  student_drafts ||--o{ student_draft_guardians : "has"
  parents |o--o{ student_draft_guardians : "chosen in"
  academic_sessions |o--o{ student_drafts : "planned for"
  grades |o--o{ student_drafts : "planned in"
  sections |o--o{ student_drafts : "planned in"
  academic_sessions ||--o{ student_imports : "imported into"
  student_imports ||--o{ student_import_errors : "lists"
  users |o--o{ students : "last changed"
  users |o--o{ student_guardians : "linked or corrected"
  users |o--o{ student_enrolments : "placed"
  users |o--o{ student_transfers : "confirmed, cancelled"
  users |o--o{ student_drafts : "last changed"
  users |o--o{ student_documents : "uploaded, verified"
  users |o--o{ student_imports : "started"

  schools {
    int id PK "auth"
    varchar code "admission number prefix"
    varchar time_zone "decides today"
  }
  academic_sessions {
    int id PK "auth"
    int school_id FK
    date starts_on
    date ends_on
  }
  users {
    int id PK "auth"
    int school_id FK
    varchar full_name
  }
  grades {
    int id PK
    int school_id FK
    enum level "nursery to grade_12"
  }
  sections {
    int id PK
    int school_id FK
    int grade_id FK
    int academic_session_id FK
    char name "one letter"
    tinyint capacity "1 to 60"
    int class_teacher_user_id FK "one section per session"
  }
  parents {
    int id PK
    int school_id FK
    varchar full_name
    varchar mobile "unique per school, may be NULL"
    varchar email
    varchar occupation
    varchar address
  }
  students {
    int id PK
    int school_id FK
    int admission_session_id FK
    varchar admission_number "unique per school"
    varchar full_name
    date date_of_birth
    enum gender
    enum blood_group
    char nationality
    enum mother_tongue
    enum religion
    varchar previous_school
    varchar medical_note
    date admission_date
    int version "details"
    int guardians_version "guardian links"
    datetime last_changed_at
    int last_changed_by_user_id FK
  }
  student_guardians {
    int id PK "order of linking"
    int school_id FK
    int student_id FK
    int parent_id FK
    enum relationship
    tinyint app_access_slot "1 = primary contact, 2, or NULL"
    datetime last_changed_at
    int last_changed_by_user_id FK
  }
  student_enrolments {
    int id PK
    int school_id FK
    int student_id FK
    int section_id FK
    tinyint roll_number
    date starts_on
    date ends_before "NULL = last placement"
    bool is_seat_held
    tinyint held_roll_number "generated"
    int open_student_id UK "generated"
    int placed_by_user_id FK
  }
  student_transfers {
    int id PK
    int school_id FK
    int student_id FK
    date last_day
    enum reason
    varchar new_school
    varchar tc_number "unique per school"
    int confirmed_by_user_id FK
    datetime cancelled_at
    int cancelled_by_user_id FK
    int open_student_id UK "generated"
  }
  student_drafts {
    int id PK
    int school_id FK
    int academic_session_id FK
    int grade_id FK
    int section_id FK
    varchar full_name "the only required value"
    date date_of_birth
    bool originals_verified
    int version
    datetime last_changed_at "90 days"
    int last_changed_by_user_id FK
  }
  student_draft_guardians {
    int id PK
    int school_id FK
    int draft_id FK
    tinyint position "1 = primary contact"
    int parent_id FK "an existing parent"
    varchar full_name
    varchar mobile
  }
  student_documents {
    int id PK
    int school_id FK
    int student_id FK "or a draft"
    int draft_id FK "or neither: temporary"
    enum document_type
    smallint report_card_year
    char storage_key UK
    varchar file_name
    enum file_type
    int size_bytes
    int uploaded_by_user_id FK
    datetime verified_at
    int verified_by_user_id FK
  }
  student_imports {
    int id PK
    int school_id FK
    int academic_session_id FK
    int created_by_user_id FK
    enum status
    varchar file_name
    char storage_key UK "NULL once deleted"
    smallint processed_rows
    datetime checked_at
    datetime finished_at
  }
  student_import_errors {
    int id PK
    int import_id FK
    smallint row_in_file
    varchar column_name
    varchar message
  }
  school_counters {
    int school_id PK, FK
    enum counter PK
    smallint year PK
    smallint last_number
  }
```

The optional draft fields that repeat `students` and `parents` are left out of the picture. They are in the tables below.

## Tables

### grades

A year level a school runs (STU-BR-06, DEC-006). Read-only in this module; Classes & sections owns it later.

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | |
| school_id | INT UNSIGNED | no | – | `fk_grades_school` → `schools.id` RESTRICT | – | |
| level | ENUM('nursery','kg1','kg2','grade_1','grade_2', … ,'grade_12') | no | – | `uq_grades_school_id_level` | `.valid(...GRADE_LEVELS)` | 15 values in school order. MySQL sorts an ENUM by position, so `ORDER BY level` needs no sort column. The label ("Grade 7") is in `shared/`. |

Indexes:

- `uq_grades_school_id_level (school_id, level)`: lists a school's grades in order, finds an import's grade, serves the school key.
- `uq_grades_school_id_id`: target of the school links.

Trigger: `trg_grades_identity_immutable` (BEFORE UPDATE) refuses a change of `school_id` or `level`. Another level would silently move every section and student of the grade.

### sections

One section of a grade in one academic session (STU-BR-06 to 08). Read-only in this module.

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | |
| school_id | INT UNSIGNED | no | – | part of the keys below | – | Tied to `schools` through `grades`. |
| grade_id | INT UNSIGNED | no | – | `fk_sections_grade` (school) → `grades` RESTRICT | later module | |
| academic_session_id | INT UNSIGNED | no | – | `fk_sections_academic_session` (school) → `academic_sessions` RESTRICT | later module | |
| name | CHAR(1) | no | – | `chk_sections_name`: `REGEXP_LIKE(name, '^[A-Z]\z', 'c')` | in an import: trim, upper case, `/^[A-Z]$/` | The letter. One letter A to Z is **assumed** (Figma shows A to G). |
| capacity | TINYINT UNSIGNED | no | 40 | `chk_sections_capacity`: `capacity BETWEEN 1 AND 60` | later module | STU-BR-07. |
| class_teacher_user_id | INT UNSIGNED | no | – | `fk_sections_class_teacher` (school) → `users` RESTRICT | later module | NOT NULL: every section has one (STU-BR-08). |

Indexes:

- `uq_sections_school_id_grade_id_session_id_name (school_id, grade_id, academic_session_id, name)`: the letter is unique per grade and session; lists a grade's sections; finds an import's section.
- `uq_sections_school_id_session_id_teacher (school_id, academic_session_id, class_teacher_user_id)`: a teacher has one section per session; serves the session key.
- `idx_sections_school_id_class_teacher_user_id`: the teacher's own section (STU-BR-03); serves the teacher key.
- `uq_sections_school_id_id`: target of the school links.
- `uq_sections_school_id_grade_id_id (school_id, grade_id, id)`: target of the draft's key, which proves that a draft's section belongs to its grade.

Trigger: `trg_sections_identity_immutable` (BEFORE UPDATE) refuses a change of `school_id`, `grade_id` or `academic_session_id`, also for an empty section. The letter, the capacity and the class teacher may change.

Notes for Classes & sections, which will write this table:

- That the class teacher has the role `teacher` is a service check.
- Two teachers cannot simply swap sections: MySQL checks a unique index row by row, has no deferred check, and the column is NOT NULL. If swapping is needed, that module makes the column nullable and checks "every section has one" in its service.
- The key to the class teacher is RESTRICT, also for sections of past sessions. So the account of somebody who was ever a class teacher cannot be deleted, only deactivated.
- A capacity below the highest roll number still held must be refused, under the section's row lock. No rule says so yet.

### parents

Parents and guardians of a school (STU-BR-22, 23, 30, 31). One row per person, shared by siblings. This module only adds parents. Correcting them is the Parents module (STU-BR-66); the one exception is a missing address (STU-BR-84).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | |
| school_id | INT UNSIGNED | no | – | `fk_parents_school` → `schools.id` RESTRICT | – | |
| full_name | VARCHAR(100) | no | – | `chk_parents_full_name` ([Names](#names)) | `personName`, required | |
| mobile | VARCHAR(16) | yes | NULL | `uq_parents_school_id_mobile`; `chk_parents_mobile_format`: `REGEXP_LIKE(mobile, '^[+]91[6-9][0-9]{9}\z', 'c')` | auth's mobile rule: 10 digits starting 6 to 9, stored as `+91` and 10 digits | Same as `users.mobile`. A unique index allows many NULLs, so several parents may have none. |
| email | VARCHAR(254) | yes | NULL | `chk_parents_email_lower`, `chk_parents_email_ascii` (as in `users`) | trim, lower case, then `.email({ tlds: false, allowUnicode: false })`, max 254, optional | Not unique: no rule says so. |
| occupation | VARCHAR(100) | yes | NULL | `chk_parents_occupation`: filled in | trim, max `L.occupationMax` = 100, optional | Length **assumed**. |
| address | VARCHAR(300) | yes | NULL | `chk_parents_address`: filled in | trim, max `L.addressMax` = 300; required for the first guardian | One line, as on AD-STU-03. NULL shows "Not added". Length **assumed**. |

Indexes:

- `uq_parents_school_id_mobile`: finds the parent who already has a number, also for an import.
- `idx_parents_school_id_full_name`: the search dialog (AD-STU-17). A search by part of a name or email reads one school's parents, a few thousand rows.
- `uq_parents_school_id_id`: target of the school links.

Triggers: `trg_parents_school_id_immutable` (BEFORE UPDATE). `trg_parents_mobile_in_use` (BEFORE UPDATE) refuses clearing the mobile of a parent who has app access for a student.

For the Parents module:

- **Clearing a mobile:** lock the parent's row, and only then look for app access (`clearParentMobile` in the reference protocol). Everybody who gives a guardian slot 1 or 2 locks the parent too. The two triggers alone are not enough: they read the other table without a lock, so two open transactions miss each other. Without the locks this went wrong in 200 of 200 tries; with them never in 100 (STU-TC-105).
- **Merging two parents:** a link never changes its parent (trigger). Merging is a new link and the deletion of the old one, slots included, under the locks of the student and both parents; and a new `parent_id` in the drafts. Two links of one student to both parents become one.

Later, by the Parents module's own migration: `user_id` (DEC-003), alternate number, app language, preferred contact, ID proof.

### students

A registered student. Every row is complete (STU-BR-13) and stays after the student leaves (STU-BR-45).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | In `/students/:studentId`. Another school's id answers 404. |
| school_id | INT UNSIGNED | no | – | `fk_students_school` → `schools.id` RESTRICT | – | |
| admission_session_id | INT UNSIGNED | no | – | `fk_students_admission_session` (school) → `academic_sessions` RESTRICT | optional on registration: current or next session | Gives the year of the number. Never changes. |
| admission_number | VARCHAR(20) | no | – | `uq_students_school_id_admission_number`; `chk_students_admission_number`: `REGEXP_LIKE(admission_number, '^[A-Z]{2,10}-[0-9]{4}-[0-9]{4}\z', 'c')` | refused in every request | 20 = the longest school code (10) and 10 more. Never changes (STU-BR-18). |
| full_name | VARCHAR(100) | no | – | `chk_students_full_name` | `personName`, required | One field, as on AD-STU-02. An import joins `first_name` and `last_name` with a space. |
| date_of_birth | DATE | no | – | – | `YYYY-MM-DD`, a real date before today | "In the past" cannot be a CHECK. |
| gender | ENUM('male','female','other') | no | – | – | `.valid(...GENDERS)`, required | |
| blood_group | ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') | yes | NULL | – | `.valid(...BLOOD_GROUPS)`, optional | Stored with a plain hyphen; the screen shows "A−". |
| nationality | CHAR(2) | yes | NULL | `chk_students_nationality`: `REGEXP_LIKE(nationality, '^[A-Z]{2}\z', 'c')` | `.valid(...COUNTRY_CODES)`; required, except in an import | ISO country code (`IN`). Not an ENUM, because the list is long and changes. NULL only after an import (STU-BR-39, 60). |
| mother_tongue | ENUM of 24 values | yes | NULL | – | `.valid(...MOTHER_TONGUES)`, optional | assamese, bengali, bodo, dogri, gujarati, hindi, kannada, kashmiri, konkani, maithili, malayalam, manipuri, marathi, nepali, odia, punjabi, sanskrit, santali, sindhi, tamil, telugu, urdu, english, other. |
| religion | ENUM('hindu','muslim','christian','sikh','buddhist','jain','other') | yes | NULL | – | `.valid(...RELIGIONS)`, optional | Only in edit; the wizard has no such field. |
| previous_school | VARCHAR(150) | yes | NULL | `chk_students_previous_school`: filled in | trim, max `L.previousSchoolMax` = 150, optional | When set, a transfer certificate is expected (STU-BR-51). Length **assumed**, as `schools.name`. |
| medical_note | VARCHAR(1000) | yes | NULL | `chk_students_medical_note`: filled in | trim, max `L.medicalNoteMax` = 1000, optional | Only in edit. Length **assumed**. |
| admission_date | DATE | no | – | `chk_students_admission_date`: `admission_date > date_of_birth` | in edit: `YYYY-MM-DD`, after the date of birth, not after the end of the student's session | STU-BR-17, 61. |
| version | INT UNSIGNED | no | 1 | – | required with an edit: integer ≥ 1 | Raised only by "Edit student" ([Two people, one record](#two-people-one-record)). |
| guardians_version | INT UNSIGNED | no | 1 | – | required with a guardian correction | Raised only by changes of the guardian links. |
| last_changed_at | DATETIME | no | CURRENT_TIMESTAMP | – | – | STU-BR-63. Set by registration, import and edit. |
| last_changed_by_user_id | INT UNSIGNED | yes | NULL | `fk_students_last_changed_by` → `users.id` **SET NULL** | – | Same school: trigger, because SET NULL on a composite key would also clear `school_id`. NULL only if that account was deleted; the profile then shows the date without a name. |

There is no `status` column: "Enrolled", "New admission", "Leaving" and "Left" are read from dates.

Indexes:

- `uq_students_school_id_admission_number`: unique number; search by admission number.
- `idx_students_school_id_full_name`: the name search.
- `idx_students_school_id_date_of_birth_full_name`: the duplicate warning (STU-BR-19, 62) and the import's check (STU-BR-36).
- `idx_students_school_id_admission_session_id` and `idx_students_last_changed_by_user_id`: serve the foreign keys.
- `uq_students_school_id_id`: target of the school links.

Triggers: `trg_students_identity_immutable` (BEFORE UPDATE) refuses a change of `school_id`, `admission_number` or `admission_session_id`. `trg_students_changed_by_insert` and `trg_students_changed_by_update` refuse an account of another school.

Later: `user_id` for the student's own sign-in (DEC-003); transport with Transportation.

### student_guardians

A parent as guardian of one student (STU-BR-22 to 29, 64, 65).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | Also the order of linking ("the next guardian linked", STU-BR-26). |
| school_id | INT UNSIGNED | no | – | part of both keys | – | |
| student_id | INT UNSIGNED | no | – | `fk_student_guardians_student` (school) → `students` RESTRICT | from the path | |
| parent_id | INT UNSIGNED | no | – | `fk_student_guardians_parent` (school) → `parents` RESTRICT | integer, positive | |
| relationship | ENUM('mother','father','guardian','grandmother','grandfather') | no | – | – | `.valid(...RELATIONSHIPS)`, required | On the link, so it can differ per sibling (STU-BR-64). |
| app_access_slot | TINYINT UNSIGNED | yes | NULL | `uq_student_guardians_student_id_app_access_slot`; `chk_student_guardians_app_access_slot`: `app_access_slot IN (1, 2)` | – | **1** = primary contact, who always has app access. **2** = the other guardian with app access. **NULL** = no app access. |
| last_changed_at | DATETIME | no | CURRENT_TIMESTAMP | – | – | When the guardian was linked or the link was last corrected (STU-BR-85). |
| last_changed_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_guardians_last_changed_by` → `users.id` **SET NULL** | – | Who did that. Same school: trigger. |

One column replaces `is_primary_contact` and `has_app_access`. Its unique index proves three rules at once: at most one primary contact, at most 2 guardians with app access, and the primary contact is one of them. With two flags, MySQL could not prove the limit of 2. The model gives the code readable names (`isPrimaryContact`, `hasAppAccess`), and the API never shows the slot.

Indexes:

- `uq_student_guardians_school_id_student_id_parent_id`: a parent is linked once per student; lists the student's guardians; serves the student key.
- `uq_student_guardians_student_id_app_access_slot`: the rules above; finds the primary contact for the list.
- `idx_student_guardians_school_id_parent_id`: the parent's students; serves the parent key.
- `idx_student_guardians_last_changed_by_user_id`: serves the foreign key.

Triggers: `trg_student_guardians_mobile_insert` and `trg_student_guardians_mobile_update` refuse a slot for a parent without a mobile (STU-BR-22, 65). `trg_student_guardians_changed_by_insert` and `trg_student_guardians_changed_by_update` refuse an account of another school. `trg_student_guardians_link_immutable` (BEFORE UPDATE) refuses a change of school, student or parent.

Changing slots: the unique index is checked row by row, so the service first clears the slots that change and then sets them. Example for STU-BR-27 (A has 1, B has 2, C becomes the primary contact): B to NULL, A to 2, C to 1. Every row whose slot or relationship changes gets `last_changed_at` and `last_changed_by_user_id`.

"At least one primary contact" cannot be a constraint, because the student row must exist before its guardian. The service keeps it.

Later: pick-up permission (Parents).

### student_enrolments

The placement history, the roll number and the waiting class change (STU-BR-09, 10, 42, 43). It also supports promotion (R1-Q5).

A row says: from `starts_on` until the day before `ends_before`, the student is in this section with this roll number. The rows of one student follow each other without a gap, and the last one has no end.

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | – | |
| school_id | INT UNSIGNED | no | – | part of both keys | – | |
| student_id | INT UNSIGNED | no | – | `fk_student_enrolments_student` (school) → `students` RESTRICT | from the path | |
| section_id | INT UNSIGNED | no | – | `fk_student_enrolments_section` (school) → `sections` RESTRICT | integer, positive, required | Grade and academic session come from the section and are not stored again. |
| roll_number | TINYINT UNSIGNED | no | – | `chk_student_enrolments_roll_number`: `roll_number BETWEEN 1 AND 60` | refused in every request | At most the section's capacity: trigger. |
| starts_on | DATE | no | – | – | in a class change: `YYYY-MM-DD`, today or later | First row: the registration or import day, **not** the admission date, because the seat is held from that day. |
| ends_before | DATE | yes | NULL | `chk_student_enrolments_dates`: `ends_before > starts_on` | – | The first day this placement no longer counts. The next row starts on the same date. |
| is_seat_held | BOOLEAN | no | 1 | – | – | Only for the unique index below. **Never used to show or count anything.** |
| held_roll_number | TINYINT UNSIGNED | yes | generated | `IF(is_seat_held, roll_number, NULL)` VIRTUAL | – | |
| open_student_id | INT UNSIGNED | yes | generated | `IF(ends_before IS NULL, student_id, NULL)` VIRTUAL | – | |
| placed_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_enrolments_placed_by` → `users.id` **SET NULL** | – | Who registered or imported the student, or changed the class (STU-BR-85). Same school: trigger. The time is `created_at`. |

Indexes:

- `uq_student_enrolments_school_id_section_id_held_roll_number`: a roll number is held once per section. With "never above the capacity" nobody can be given a seat that does not exist. Also lists a section's students and serves the section key.
- `uq_student_enrolments_school_id_student_id_starts_on`: the student's placement on a date; serves the student key.
- `uq_student_enrolments_open_student_id`: one last placement per student, so two class changes at once cannot both be stored.
- `idx_student_enrolments_placed_by_user_id`: serves the foreign key.

Triggers: `trg_student_enrolments_no_overlap_insert` (BEFORE INSERT) and `trg_student_enrolments_no_overlap_update` (BEFORE UPDATE, when `ends_before` changes) refuse two placements of a student on the same day. So the order of writing matters: end or delete the old row first, then add the new one; for an undo, delete the waiting row first. `trg_student_enrolments_capacity` (BEFORE INSERT) refuses a roll number above the section's capacity. `trg_student_enrolments_placed_by_same_school` (BEFORE INSERT) refuses an account of another school. `trg_student_enrolments_placement_immutable` (BEFORE UPDATE) refuses a change of school, student, section, roll number, `starts_on` or `placed_by_user_id`, and holding a released seat again.

**Why `is_seat_held` exists.** An index cannot know today's date, so an expired placement would block its roll number for ever. Whoever needs a seat first releases the expired ones of that section, in the same transaction ([Giving a seat](#giving-a-seat)). Nothing has to run at midnight.

A class change on date D:

| Case | What is written |
| ---- | --------------- |
| D is later than the day the current row began | The current row gets `ends_before = D`. A new row starts on D with the new seat and roll number |
| D is today, and the current row also began today | The current row is deleted, because it never counted for a whole day. The new one starts today |
| A change is already waiting (a row of **the same session** with `starts_on > :today`) | The waiting row is deleted first, then as above (STU-BR-43) |
| Undo, before the date | The waiting row is deleted and the current row gets the `ends_before` that the waiting row had. Its seat was still held, so this always works |
| A promotion is already there (a row of the **next** session) | It is never touched. The new row ends where the promotion begins, instead of having no end. Undo gives the current row that same end. D must be before that day |

D is never after the last day of the session (STU-BR-86). Once the session is over, no class change is possible in it, also not for today.

**Not recorded:** who undid a waiting class change, and who entered one that was then replaced. Those rows are deleted, so they leave no person behind.

**Promotion later** writes the same kind of row: the current row ends on the first day of the next session, and a new one starts there. STU-TC-116 writes such a row by hand and shows that class changes and undos leave it alone. A student then has one unbroken line of placements over all sessions. "Promoted" or "held back" becomes a column of that module.

### student_transfers

A student leaving the school (STU-BR-44 to 48).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | – | |
| school_id | INT UNSIGNED | no | – | part of the key | – | |
| student_id | INT UNSIGNED | no | – | `fk_student_transfers_student` (school) → `students` RESTRICT | from the path | |
| last_day | DATE | no | – | – | `YYYY-MM-DD`, today or later, not after the end of the student's session; only today if that session is over (STU-BR-87) | |
| reason | ENUM('family_relocating','change_of_school','other') | no | – | – | `.valid(...TRANSFER_REASONS)`, required | |
| new_school | VARCHAR(150) | yes | NULL | `chk_student_transfers_new_school`: filled in | trim, max `L.newSchoolMax` = 150, optional | Length **assumed**, as `schools.name`. |
| tc_number | VARCHAR(12) | yes | NULL | `uq_student_transfers_school_id_tc_number`; `chk_student_transfers_tc_number`: `REGEXP_LIKE(tc_number, '^TC-[0-9]{4}-[0-9]{4}\z', 'c')`; `chk_student_transfers_tc_year`: `CAST(SUBSTRING(tc_number, 4, 4) AS UNSIGNED) = YEAR(last_day)` | the request sends `issueTc: Joi.boolean()` | NULL = the TC box was not ticked. |
| confirmed_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_transfers_confirmed_by` → `users.id` **SET NULL** | – | Who confirmed it (STU-BR-85). The time is `created_at`. Never changes. |
| cancelled_at | DATETIME | yes | NULL | – | – | A cancelled transfer stays, with its number. |
| cancelled_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_transfers_cancelled_by` → `users.id` **SET NULL** | – | Who cancelled it (STU-BR-85). Only with `cancelled_at`: trigger, because MySQL allows no CHECK on a SET NULL column. |
| open_student_id | INT UNSIGNED | yes | generated | `IF(cancelled_at IS NULL, student_id, NULL)` VIRTUAL; `uq_student_transfers_open_student_id` | – | One transfer per student that is not cancelled. Every list and seat query joins on it. |

Indexes: the two unique ones above, and `idx_student_transfers_school_id_student_id`, `idx_student_transfers_confirmed_by_user_id` and `idx_student_transfers_cancelled_by_user_id` for the foreign keys.

Triggers: `trg_student_transfers_people_insert` and `trg_student_transfers_people_update` refuse an account of another school, and a canceller without `cancelled_at`. `trg_student_transfers_only_cancel` (BEFORE UPDATE) allows one change only: setting `cancelled_at` and `cancelled_by_user_id`, once and together. To change the last day, staff cancel and enter a new transfer.

A transfer **writes nothing** in `student_enrolments`. From the day after the last day, the date check frees the seat, the roll number and the seat of a waiting class change. So cancelling has nothing to restore.

Re-admission later: a new column `readmitted_on`, which `open_student_id` then also looks at, and a new placement row. A re-admission **dated in the future** needs more: the student has left until that day, and a generated column cannot know today. Either it is stored only on the day itself, or the queries also compare `readmitted_on` with today. The old placement then ends after the last day, so the line of placements has a gap.

### student_drafts

A saved registration that is not finished (STU-BR-11, 12, 20, 21, 68, 69). Only the name is required.

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | In `/students/register/:draftId/…`. InnoDB does not give a deleted row's id to a new row, so an old link never opens another child's draft. |
| school_id | INT UNSIGNED | no | – | `fk_student_drafts_school` → `schools.id` RESTRICT | – | |
| academic_session_id | INT UNSIGNED | yes | NULL | `fk_student_drafts_academic_session` (school) → `academic_sessions` RESTRICT | optional | NULL = the current session when the student is registered (STU-BR-16). |
| full_name | VARCHAR(100) | no | – | `chk_student_drafts_full_name` | `personName`, required | |
| date_of_birth, gender, blood_group, nationality, mother_tongue, previous_school | as in `students` | yes | NULL | `chk_student_drafts_nationality`, `chk_student_drafts_previous_school` | the student rules, all optional | Religion and medical note are not in the wizard. |
| grade_id | INT UNSIGNED | yes | NULL | `fk_student_drafts_grade` (school) → `grades` RESTRICT | optional | |
| section_id | INT UNSIGNED | yes | NULL | `fk_student_drafts_section` (`school_id`, `grade_id`, `section_id`) → `sections` (`school_id`, `grade_id`, `id`) RESTRICT; `chk_student_drafts_section`: `section_id IS NULL OR grade_id IS NOT NULL` | optional | A choice, not a seat. A key with a NULL part is not checked, so a grade alone is fine. |
| originals_verified | BOOLEAN | no | 0 | – | `Joi.boolean()` | The tick of step 4. On Register it verifies the files (STU-BR-53). |
| version | INT UNSIGNED | no | 1 | – | required to save, register or delete: integer ≥ 1 | |
| last_changed_at | DATETIME | no | CURRENT_TIMESTAMP | – | – | The 90 days count from here. |
| last_changed_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_drafts_last_changed_by` → `users.id` **SET NULL** | – | For the "changed by" message. Same school: trigger. |

Indexes:

- `idx_student_drafts_school_id_full_name`: the Drafts list.
- `idx_student_drafts_school_id_date_of_birth_full_name`: the duplicate warning.
- `idx_student_drafts_last_changed_at`: the clean-up.
- `idx_student_drafts_school_id_academic_session_id`, `idx_student_drafts_school_id_grade_id_section_id`, `idx_student_drafts_last_changed_by_user_id`: serve the foreign keys.
- `uq_student_drafts_school_id_id`: target of the school links.

Triggers: `trg_student_drafts_school_id_immutable` (BEFORE UPDATE), `trg_student_drafts_changed_by_insert`, `trg_student_drafts_changed_by_update`.

Registering deletes the draft in the same transaction, so a registered draft and a deleted one both answer "not found" (STU-BR-68).

### student_draft_guardians

The guardians of a draft: typed in, or chosen from the existing parents. No parent record is made (STU-BR-12).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | – | |
| school_id | INT UNSIGNED | no | – | part of both keys | – | |
| draft_id | INT UNSIGNED | no | – | `fk_student_draft_guardians_draft` (school) → `student_drafts` **CASCADE** | – | Goes with its draft. |
| position | TINYINT UNSIGNED | no | – | `uq_student_draft_guardians_school_id_draft_id_position`; `chk_student_draft_guardians_position`: `position >= 1` | the order in the request | 1 is the first guardian, who becomes the primary contact. |
| parent_id | INT UNSIGNED | yes | NULL | `fk_student_draft_guardians_parent` (school) → `parents` RESTRICT | optional | Set when an existing parent was chosen. |
| relationship | ENUM, as in `student_guardians` | yes | NULL | – | optional | |
| full_name, mobile, email, occupation | as in `parents` | yes | NULL | the same format CHECKs (`chk_student_draft_guardians_full_name`, `_mobile_format`, `_email_lower`, `_email_ascii`, `_occupation`); `chk_student_draft_guardians_existing`: `parent_id IS NULL OR (full_name IS NULL AND mobile IS NULL AND email IS NULL AND occupation IS NULL)` | the parent rules, all optional | A chosen parent's details are always read from `parents`, never copied. |
| address | VARCHAR(300) | yes | NULL | `chk_student_draft_guardians_address`: filled in | optional | May be filled for a chosen parent who has none (STU-BR-84). |

Indexes: the unique one above, and `idx_student_draft_guardians_school_id_parent_id` for the parent key. A mobile is **not** unique here; it is checked when saving and again on Register. The same parent or mobile twice in one draft is a Joi rule. No rule limits the number of guardians; `L.draftGuardiansMax` = 20 is a technical maximum for one request (**assumed**).

This is a table and not one JSON column. So a chosen parent is a real link inside the same school, every value has its CHECK, and the Drafts list can show and sort by guardian.

### student_documents

Every document (STU-BR-49 to 54, 71). The file itself is in private storage under `UPLOAD_DIR`; the row describes it.

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | A replaced file gets a **new row**. Someone who verifies or deletes the old one gets "not found" and never touches a file they did not see. |
| school_id | INT UNSIGNED | no | – | `fk_student_documents_school` → `schools.id` RESTRICT | – | |
| student_id | INT UNSIGNED | yes | NULL | `fk_student_documents_student` (school) → `students` RESTRICT | from the path | |
| draft_id | INT UNSIGNED | yes | NULL | `fk_student_documents_draft` (school) → `student_drafts` RESTRICT; `chk_student_documents_owner`: `student_id IS NULL OR draft_id IS NULL` | – | **Both NULL = temporary upload.** RESTRICT and not CASCADE: a cascade would remove the row and forget the file on disk. |
| document_type | ENUM('birth_certificate','transfer_certificate','photo','report_card','medical_fitness_certificate') | no | – | – | `.valid(...DOCUMENT_TYPES)`, required | |
| report_card_year | SMALLINT UNSIGNED | yes | NULL | `chk_student_documents_report_card_year`: `(document_type = 'report_card') = (report_card_year IS NOT NULL)`; `chk_student_documents_report_card_year_range`: `BETWEEN 1990 AND 2100` (STU-BR-92) | integer, `L.reportCardYearMin` to `L.reportCardYearMax`; required for a report card only | Start year: 2025 shows as "Report card 2025–2026". |
| report_card_key | SMALLINT UNSIGNED | yes | generated | `IFNULL(report_card_year, 0)` VIRTUAL | – | For the unique indexes, which treat every NULL as different. |
| storage_key | CHAR(36) ascii_bin | no | – | `uq_student_documents_storage_key`; `chk_student_documents_storage_key`: a lower-case UUID | – | Random UUID, the name of the file on disk. Never the original name, never sent to the browser. |
| file_name | VARCHAR(255) | no | – | – | trim, 1 to `L.fileNameMax` = 255 | The original name, shown and searched on AD-STU-23. |
| file_type | ENUM('pdf','jpg','png') | no | – | `chk_student_documents_photo_type`: `document_type <> 'photo' OR file_type <> 'pdf'` | read from the file's first bytes, not from its name | |
| size_bytes | INT UNSIGNED | no | – | `chk_student_documents_size`: `size_bytes BETWEEN 1 AND 5242880` | max 5 MB | `UPLOAD_MAX_FILE_SIZE_MB` may not allow more than 5 here. |
| verified_at | DATETIME | yes | NULL | `chk_student_documents_verified`: `verified_at IS NULL OR student_id IS NOT NULL` | – | NULL = "Awaiting review". |
| uploaded_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_documents_uploaded_by` → `users.id` **SET NULL** | – | AD-STU-23 shows "3 Jun 2019 · Priya Menon". For a temporary upload: the only person who may use it. Same school: trigger. |
| verified_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_documents_verified_by` → `users.id` **SET NULL** | – | Who verified it (STU-BR-85): on Register the registrar, later the person who verifies. Only with `verified_at`: trigger. |

`created_at` is the upload time. "Missing" is never stored: it is a type expected by STU-BR-51 without a row.

Indexes:

- `uq_student_documents_school_id_student_id_type_report_card_key (school_id, student_id, document_type, report_card_key)`: one file per type, and one report card per session; the documents tab; serves the key to the student.
- `uq_student_documents_school_id_draft_id_type_report_card_key (school_id, draft_id, document_type, report_card_key)`: the same for a draft. Temporary uploads have NULL in both, so they are not limited.
- `idx_student_documents_student_id_draft_id_created_at`: finds temporary uploads older than 24 hours.
- `idx_student_documents_uploaded_by_user_id`, `idx_student_documents_verified_by_user_id`: serve the foreign keys.

Triggers: `trg_student_documents_people_insert` and `trg_student_documents_people_update` refuse an uploader or verifier of another school, and a verifier without `verified_at`. `trg_student_documents_file_immutable` (BEFORE UPDATE) refuses a change of school, storage key, uploader, upload time, type or file details. It also refuses moving a student's document, moving a draft's document anywhere except to a student, and changing a verification that was given (STU-BR-89): to correct it, the file is replaced.

The file is `UPLOAD_DIR/students/<storage key>.<pdf, jpg or png>` (an import's CSV: `.csv`). It never moves on disk. Saving or registering only fills `draft_id` or `student_id`. The one function that builds the path refuses a key that is not a lower-case UUID, an unknown extension, and a path outside the folder (STU-TC-123).

### student_imports

One CSV import (STU-BR-32, 38, 40, 41).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | integer, positive | In `/students/import/:importId`. |
| school_id | INT UNSIGNED | no | – | `fk_student_imports_school` → `schools.id` RESTRICT | – | |
| academic_session_id | INT UNSIGNED | no | – | `fk_student_imports_academic_session` (school) → `academic_sessions` RESTRICT | required: current or next session | |
| created_by_user_id | INT UNSIGNED | yes | NULL | `fk_student_imports_created_by` → `users.id` **SET NULL** | – | Becomes "last changed by" of the imported students. The work runs without a request, so it must be stored. |
| file_name | VARCHAR(255) | no | – | – | trim, 1 to 255, ends with `.csv` | Shown on AD-STU-08. |
| storage_key | CHAR(36) ascii_bin | yes | NULL | `uq_student_imports_storage_key`; `chk_student_imports_storage_key`: a lower-case UUID | file of max `L.importMaxBytes` = 5 MB | NULL = the CSV was deleted. |
| status | ENUM('checking','checked','importing','finished','failed') | no | 'checking' | `chk_student_imports_finished`: `(status IN ('finished','failed')) = (finished_at IS NOT NULL)`; `chk_student_imports_file_deleted`: `status NOT IN ('finished','failed') OR storage_key IS NULL`; `chk_student_imports_checked`: `status IN ('checking','failed') OR checked_at IS NOT NULL` | – | `failed` = the work stopped and cannot go on. Rows already imported stay. |
| total_rows | SMALLINT UNSIGNED | yes | NULL | `chk_student_imports_rows`: `total_rows <= 2000 AND processed_rows <= total_rows AND imported_rows <= processed_rows` | max 2,000 rows | NULL until the rows are counted. |
| processed_rows | SMALLINT UNSIGNED | no | 0 | see `total_rows` | – | Progress of the current step, and where to go on after a restart. Back to 0 when importing starts. |
| imported_rows | SMALLINT UNSIGNED | no | 0 | see `total_rows` | – | Students created. |
| claimed_until | DATETIME | yes | NULL | – | – | The server process that does the work renews this. After a crash another process takes over. |
| checked_at | DATETIME | yes | NULL | see `status` | – | Set from `checked` on. An import can fail before the check has ended. |
| finished_at | DATETIME | yes | NULL | see `status` | – | |

**The time limit (STU-BR-41 and 90).** There is one clock, from the upload (`created_at`): 24 hours later the import is over, whatever it was doing. This also covers a file that was checked and never imported: it is deleted 24 hours after the upload, which is never later than 24 hours after the check. Nothing is imported after that moment, also if the clean-up has not run. The clean-up then sets `failed`, `finished_at = created_at + 24 hours`, and deletes the CSV. Students already imported stay.

The 30 days of the report count from `finished_at`, which every import has after 24 hours at the latest. "Need fixing" is the number of different rows in the errors.

Indexes: `idx_student_imports_status_claimed_until` (the next work to take). `idx_student_imports_school_id_academic_session_id` and `idx_student_imports_created_by_user_id` (foreign keys). The clean-up reads the whole table, which stays small.

Triggers: `trg_student_imports_creator_same_school` (BEFORE INSERT). `trg_student_imports_owner_immutable` (BEFORE UPDATE) refuses a change of school, session or creator.

### student_import_errors

The table of rows to fix and the error report (AD-STU-08 / Errors found).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| id | INT UNSIGNED | no | auto | PK | – | |
| import_id | INT UNSIGNED | no | – | `fk_student_import_errors_import` → `student_imports.id` **CASCADE** | – | No `school_id`: the row links to nothing else and is only read through its import. |
| row_in_file | SMALLINT UNSIGNED | no | – | – | – | The line in the file as a spreadsheet shows it: the headers are line 1, the first student is line 2. Not `row_number`, which is a reserved word in MySQL 8. |
| student_name | VARCHAR(210) | yes | NULL | – | – | As written, cut to 210. NULL shows "—". |
| column_name | VARCHAR(30) | no | – | – | – | The header, for example `parent_mobile`. |
| value_in_file | VARCHAR(255) | yes | NULL | – | – | As written, cut to 255. NULL shows "(empty)". |
| message | VARCHAR(500) | no | – | – | – | The finished text, filled from the shared message. Stored because it can name a parent or student as they were at that moment. |

Only `created_at`, because rows are never updated. Index: `idx_student_import_errors_import_id_row_in_file` (the table in file order, the report, and the rows to skip when importing).

There is **no** table of valid rows. The CSV is read again when importing, so children's data is not copied into a second place.

### school_counters

The last number given (STU-BR-18, 46).

| Column | Type | Null | Default | Constraint | Joi | Notes |
| ------ | ---- | ---- | ------- | ---------- | --- | ----- |
| school_id | INT UNSIGNED | no | – | PK part 1; `fk_school_counters_school` → `schools.id` RESTRICT | – | |
| counter | ENUM('admission','transfer_certificate') | no | – | PK part 2 | – | |
| year | SMALLINT UNSIGNED | no | – | PK part 3 | – | Start year of the admission session, or year of the last day. |
| last_number | SMALLINT UNSIGNED | no | – | `chk_school_counters_last_number`: `last_number BETWEEN 0 AND 9999` | – | 0 = the row exists and no number was given yet. 4 digits: a 10,000th number in one year is refused. |

Trigger: `trg_school_counters_never_back` (BEFORE UPDATE) refuses a lower number and a change of the key.

This is a counter and not `MAX(number) + 1`. The maximum would give a number again if its row were ever removed, and two requests at once would read the same maximum.

## Two people, one record

The developer's requirement (2026-12-03): two people can open the same draft, or edit the same student, at the same time. The second save must not silently overwrite the first. It is refused, what the person typed stays on screen, and they are told that the record changed.

**A `version` number, compared and raised in one statement:**

```sql
UPDATE students
   SET full_name = :fullName, /* other fields */
       version = version + 1, last_changed_at = UTC_TIMESTAMP(), last_changed_by_user_id = :user
 WHERE id = :id AND school_id = :school AND version = :versionTheScreenRead;
```

One row affected means saved. No row: the service reads the row again and answers "changed" or "not found". Two saves at once need nothing more: the second waits for the first one's row lock and then finds another version. The version always changes, so the number of affected rows can be trusted. For a draft, this statement comes first; it also locks the draft while its guardians and documents are written in the same transaction.

| Way | Verdict |
| --- | ------- |
| **`version` column with our own check** | Chosen. Exact, easy to test, and it covers a draft whose guardians and files are in other tables. |
| Compare `updated_at` | Rejected. `DATETIME` has whole seconds here, so two saves in one second look the same. MySQL does not change it when no value changes, and does change it for unrelated writes to the row. |
| Sequelize's `version: true` (6.37) | Rejected. It compares the version the **server** has just read, not the one the person saw, unless that is overwritten by hand. It works in `instance.save()` and not in `Model.update()`. It is one version for the whole row, so it cannot separate details from guardians. |
| Lock the record while someone has it open | Rejected. A closed laptop would block colleagues. |

### Which writes check and raise the version

| Write | Checks | Raises |
| ----- | ------ | ------ |
| Save as draft, and Continue in a saved draft (details, guardians, class and documents together) | draft `version` | `version`, `last_changed_at`, `last_changed_by_user_id` |
| Removing a file that is already part of a saved draft | draft `version` | the same; the answer carries the new version |
| A draft save or student edit where nothing differs | `version` | nothing. Looking through the steps refuses nobody and does not restart the 90 days |
| Choosing a file in step 4 (temporary upload) | – | –, because it belongs to no draft yet |
| Register from a draft | draft `version`, under its row lock | –, because the draft is deleted in the same transaction |
| Delete a draft | draft `version`, under its row lock | – |
| 90-day clean-up | `last_changed_at`, again under the row lock | – |
| Edit student | student `version` | `version`, `last_changed_at`, `last_changed_by_user_id` |
| Change a relationship; make primary contact; link a parent **as** primary contact | `guardians_version` | `guardians_version` |
| Link a parent without making them the primary contact | –, because it replaces nothing | `guardians_version` |
| Upload, replace, verify or delete a student's document | the document's `id` (see `student_documents`) | – |
| Class change, undo, transfer, cancel transfer | their own rules, under the student's row lock | – |
| Seat release, import, clean-up | – | – |

- **Guardian links need the same protection, with their own number.** Two people can overwrite each other's relationship or primary contact. With one shared number, linking a grandmother would refuse a colleague's edit of the medical note.
- **"Save anyway"** after the duplicate warning sends the same version again, so a change made while the warning was open is noticed.
- **Registering an older draft.** Register sends the version shown on Review. If a colleague saved since, it is refused. The server registers the saved draft, not a second copy from the browser.
- **Two people register the same draft.** Register starts by locking the draft's row (`FOR UPDATE`, by primary key) and deletes it at the end. The second one waits, finds no row and gets "not found". There are never two students.
- **The draft was registered or deleted meanwhile.** Saving answers 404 and the page keeps the entries. It does not make a new draft from them by itself, because the child may be registered already.
- **One person with two tabs** is treated the same way and sees their own name.
- **The 90 days** (STU-BR-21) and **"Last updated … by …"** (STU-BR-63) read `last_changed_at` and `last_changed_by_user_id`, which are always written together with the version.

API in one line: a read returns `version` (guardians: `guardiansVersion`), a save sends it back, and a mismatch answers **409 `CONFLICT`** with the filled shared message and `details: { reason: 'record_changed', changedBy, changedAt }` (guardians: only `reason`). The answer does not carry the new version, so a page cannot simply send the old entries again.

### Message texts

Approved by the developer on 2026-12-03. They move to `shared/src/messages/` in stage 4.

Dates and times are in the school's time zone. If the account was deleted, the text starts with "This draft was changed on …" or "This student’s details were changed on …".

| Case | Text |
| ---- | ---- |
| Saving a draft | "Meera Nair changed this draft on 3 Dec 2026 at 2:05 PM, so your changes were not saved. They are still on this page. Open the draft in a new tab to see the latest version, then make your changes there." |
| Registering a draft | "Meera Nair changed this draft on 3 Dec 2026 at 2:05 PM, so the student was not registered. Open the draft again, check the details and choose Register." |
| Deleting a draft | "Meera Nair changed this draft on 3 Dec 2026 at 2:05 PM, so it was not deleted. Open the draft and check it before you delete it." |
| Saving a draft that is gone (404) | "This draft was registered or deleted, so your changes were not saved. They are still on this page. Check the student list before you register this student again." |
| Editing a student | "Meera Nair changed this student’s details on 3 Dec 2026 at 2:05 PM, so your changes were not saved. They are still on this page. Open the student in a new tab to see the latest details, then make your changes there." |
| Correcting a guardian | "The guardians of this student changed, so your change was not saved. Check the guardians and try again." |

The rules are STU-BR-72 to 77 in the [spec](README.md).

## How date rules take effect

Nothing here waits for a job. `t` is the student's transfer that is not cancelled.

| Rule | Read as |
| ---- | ------- |
| New admission (STU-BR-17) | `admission_date > :today` |
| Enrolled (STU-BR-55) | no `t`, or `t.last_day >= :today` |
| Left (STU-BR-45) | `t.last_day < :today`. Every write to a student checks this under the student's row lock |
| Class shown | The placement with `starts_on <= d` and (`ends_before IS NULL` or `ends_before > d`). `d` is today, or the last day for a student who left. There is always exactly one |
| Waiting class change (STU-BR-43) | The placement with `starts_on > :today`, if `t` does not end before it |
| Seat and roll number held | (`ends_before IS NULL` or `ends_before > :today`) and the student has not left. So a waiting change holds its new seat at once, and the old seat is held until the date |
| Academics tab | The last placement that counted in each session |
| Draft older than 90 days (STU-BR-21) | Not found and not listed, even before it is deleted |
| Temporary upload older than 24 hours (STU-BR-71) | Cannot be attached |
| Import not finished 24 hours after the **upload** (STU-BR-41, 90) | Failed: no row more is imported, also in the middle of the work |
| Session over (STU-BR-86 to 88) | `ends_on < :today`, also if it is still marked as current. Nobody is registered or imported into it, no class change is possible, and a transfer only with today as the last day |
| Error report older than 30 days (STU-BR-41) | Not served |

Background work that is still needed. If a job runs late, data stays on the server a little longer, but nobody sees it and no rule breaks.

| Job | How often (assumed) | Does |
| --- | ------------------- | ---- |
| Drafts | daily | Deletes drafts after 90 days, with their documents and files |
| Temporary uploads | hourly | Deletes unattached documents and files after 24 hours |
| Old imports | hourly | Sets every import that is not finished 24 hours after its upload to `failed`, then deletes its CSV (`failOldImports`) |
| Error reports | daily | Deletes imports after 30 days, with their errors (STU-BR-41) |
| Lost files | daily | Deletes files older than 24 hours that no row names, left by a crash between the row and the file |
| Import worker | at start and every minute | Takes over an import whose `claimed_until` has passed |

Each job finds ids with a plain read, then locks each row by primary key and checks the condition again. Files are deleted **after** the commit, so a failed transaction never loses a document.

## Student list

About 3,500 students per school, 25 per page. The page query and its count share this shape. The list holds only students who have not left, so the class shown is always today's:

```sql
FROM students s
LEFT JOIN student_transfers t ON t.open_student_id = s.id
JOIN student_enrolments e     ON e.school_id = s.school_id AND e.student_id = s.id
                             AND e.starts_on <= :today AND (e.ends_before IS NULL OR e.ends_before > :today)
JOIN sections sec             ON sec.school_id = e.school_id AND sec.id = e.section_id
JOIN grades g                 ON g.school_id = sec.school_id AND g.id = sec.grade_id
JOIN student_guardians sg     ON sg.student_id = s.id AND sg.app_access_slot = 1
JOIN parents p                ON p.school_id = sg.school_id AND p.id = sg.parent_id
WHERE s.school_id = :school AND (t.id IS NULL OR t.last_day >= :today)
```

- Sort by student: `s.full_name, s.id`. By class: `g.level, sec.name, s.full_name, s.id`. By guardian: `p.full_name, s.id`. MySQL sorts one school's rows in memory for all three. `s.id` keeps the pages stable when names are equal.
- Search matches part of a name or the admission number. A part in the middle cannot use an index for the text, but only the school's own rows are read. `%` and `_` typed by a person are escaped.
- Filters: `g.id`, `sec.id`. A teacher adds `sec.class_teacher_user_id = :me AND sec.academic_session_id = (SELECT id FROM academic_sessions WHERE current_school_id = :school)` (STU-BR-78): never a section of a past or the next session.
- Drafts are another query on `student_drafts` with the same filters. A draft has no admission number, and perhaps no class or guardian.
- Class, status and guardian are not copied onto `students`. The joins are cheap, and a copy would need a job on every date.

**Measured** with `EXPLAIN ANALYZE` on MySQL 8.0.45 on a developer laptop, best of 3 warm runs: 5,000 students in the school, 5,000 in a second school, and two placements per student (STU-TC-090). These are times of the server alone, without the network and the app:

| Query | Time |
| ----- | ---- |
| Page sorted by student: first, last | 52 ms, 59 ms |
| Page sorted by class | 60 ms |
| Page sorted by guardian | 52 ms |
| Name search, page sorted by student | 6 ms |
| Name search with no match | 6 ms |
| Admission number search | 7 ms |
| The own section of a class teacher | under 1 ms |
| Count of all, count of a search | 46 ms, 7 ms |

Without a search MySQL starts from the placements and sorts; it does not read the name index in order. With a search it uses `idx_students_school_id_full_name`. This is fast enough for 3,500 students, so there is no extra index.

## Who enforces each rule

"DB" means MySQL refuses it even if the code has a bug. "Service" means the code checks it, safely for two requests at once where [Locks](#locks-and-transactions) says how.

| STU-BR | Who | How |
| ------ | --- | --- |
| 01, 55 | Service | Display, sorting and paging |
| 02 | DB + service | `(school_id, id)` keys between linked rows; triggers for "who did it" columns and against moving a row to another school. The service takes the school from the account and filters every read by it |
| 03, 04 | Service | Permission, and class teacher of the class shown |
| 05 | DB + service | Stored without extra spaces: shared functions, and a CHECK behind them; compared with `utf8mb4_0900_as_ci` |
| 06 | DB | `level` ENUM; letter unique per grade and session |
| 07 | DB | CHECK 1 to 60, default 40 |
| 08 | DB | NOT NULL, same-school key, unique per session. The role `teacher`: service of Classes & sections |
| 09 | DB + service | Held roll numbers are unique and at most the capacity, so no seat is given that does not exist. The service checks first, under the section's lock, and gives the message |
| 10 | DB + service | Unique, within the capacity and never edited: index and triggers. The lowest free one: service, under the section's lock |
| 11, 12 | DB + service | Own tables: only `full_name` is NOT NULL; there is no number, seat or parent row. Formats: Joi and CHECKs |
| 13 | DB + service | NOT NULL for name, date of birth, gender and session. Nationality, guardian, address and class: service, in one transaction |
| 14 | Service | Joi, compared with the school's today |
| 15, 51 | Service | Missing is worked out, never stored |
| 16 | Service | The current session, or the one with the next `starts_on`. The section must be in the chosen session |
| 17 | Service | The later of today and the session's first day |
| 18 | DB + service | Counter row lock; unique number, format CHECK, and a trigger against changes |
| 19, 62 | Service | It never blocks, so it is no constraint. It reads the name and date-of-birth indexes of students and drafts; an edit leaves out its own id |
| 20, 21 | Service | Permission; age read from `last_changed_at`; a job deletes |
| 22 | DB + service | App access needs a mobile: triggers on both tables. Formats: CHECKs |
| 23 | DB | `uq_parents_school_id_mobile`, which allows many NULLs. The service turns the error into the message with the parent's name |
| 24 | DB + service | At most one primary contact: slot 1. At least one: written with the student in one transaction |
| 25 | DB | Two slots, and the primary contact is slot 1 |
| 26, 27 | Service | Who gets slot 2, under the student's lock. At registration: by `id` order. When a guardian is linked later: only the new one, if slot 2 is empty; no other row changes, unless the new one becomes the primary contact (27). A parent marked "No app access" for any child of the school is passed over (93) |
| 28, 64, 65 | DB + service | Permission and `guardians_version`: service. Mobile needed: trigger |
| 29, 49 | DB | ENUMs |
| 30 | Service | The address is only on `parents`, and is read through slot 1 |
| 31 | DB | There is no account column |
| 32, 33, 34 | Service | CSV reader and Joi. 2,000 rows also by CHECK |
| 35 | DB + service | Unique mobile, so a sibling's row finds the first one's parent. Comparing the name: service |
| 36 | Service | Checked again under the parent's row lock, so two imports at once cannot both pass |
| 37 | DB + service | As 09 |
| 38 | Service | Checking writes only errors. Only `checked` can become `importing`, in one conditional UPDATE |
| 39 | DB | Both columns may be NULL |
| 40 | Service | Progress is stored with each row |
| 41 | DB + service | A finished import cannot still point to its CSV (CHECK). 24 hours and 30 days: read by date, deleted by a job. The 24 hours count from the upload, as 90 |
| 42 | Service | Same session, today or later, and (assumed) another section than now |
| 43 | DB + service | New seat held at once, and one last placement: unique indexes. Two placements never overlap: triggers. One waiting change (in the same session), and undo: student's lock |
| 44 | DB + service | NOT NULL, ENUM, one open transfer. Last day: service |
| 45 | Service | By date, under the student's lock |
| 46 | DB + service | Counter row; unique; the year must match the last day. A cancelled row keeps its number, and the counter never goes back |
| 47 | Service | Permission and date, under the student's and the sections' locks |
| 48 | – | Nothing yet. Fees adds the check |
| 50 | DB + service | CHECKs for type, size and photo. The real content: service |
| 52, 54 | DB + service | One file per type: unique index. The old file is deleted after the commit |
| 53 | DB + service | Only a student's document can be verified: CHECK |
| 56 | DB + service | ENUMs; the country list: Joi |
| 57, 59, 60 | DB + service | Permission and refused fields: service. Numbers and session: triggers |
| 58, 61 | DB + service | After the date of birth: CHECK. Not after the session's end: service |
| 63 | DB + service | `last_changed_at`, `last_changed_by_user_id`, written with the version |
| 66, 67 | – | Parents module. The mobile trigger and the slots already protect its writes |
| 93 | – | The mark "No app access" on a guardian link: the Parents module adds the column in its own migration and decides how it is enforced. Until then no link is marked. Automatic access must look at **all** links of the parent in the school, not only at this student's, and read them under the parent's lock. The column needs a default of "not marked", because registration and import add links without naming it |
| 94 | Service | Who loses slot 2 is read with `guardians_version`; the save checks that version under the student's lock (as 28, 64, 65), so the named guardian is still the right one |
| 68 | Service | School and permission. A registered draft has no row |
| 69, 70 | Service, screen | Continue saves with the version. Unsaved entries are only in the page's memory |
| 71 | DB + service | No owner = temporary. Attaching is one conditional UPDATE (own upload, not attached, under 24 hours, one row affected), so it works once |
| 72 to 77 | Service | The version is compared and raised in one UPDATE, or under the row lock. One student per draft: row lock, and the draft is deleted in the same transaction |
| 78 | Service | The teacher filter uses only sections of the current session |
| 79 | Service | The draft's section must belong to the chosen session (or the current one). The draft may keep an old section until then |
| 80 | Service | The duplicate check runs again inside the registration, **after** the parents are locked or inserted. The same registration sent twice waits there and then finds the first one's student. The request says which matches the person confirmed |
| 81 | Service | Under the student's lock, compared with the class of today |
| 82 | – | Nothing refuses it: no CHECK compares the last day with the admission date |
| 83 | Service | By date, under the student's lock, as 45; also for attaching an upload |
| 84 | DB + service | A draft may hold only an address for a chosen parent: CHECK. `UPDATE parents … WHERE address IS NULL`, under the parent's lock, only for the first guardian |
| 85 | DB + service | Same school, and only together with the action: triggers. That the person is filled in: service |
| 86, 87 | Service | Compared with the end of the session of today's placement, under the student's lock. A transfer reads today again after its number, because the counter can make it wait past midnight |
| 88 | Service | `ends_on` is compared with today, not only the flag |
| 89 | DB | Trigger against changes: a verification is never withdrawn or given to another person |
| 90 | DB + service | Every row of an import checks `created_at` under the import's lock. A finished or failed import has no CSV: CHECK |
| 91 | DB + service | The shared functions clean and judge the name; a CHECK refuses what they would change or refuse |
| 92 | DB | CHECK, with the shared limits |

## Locks and transactions

`backend/src/test/studentsProtocol.js` holds this protocol in its smallest form. It is **the reference for stage 5**: the concurrency and date tests run it on real separate connections.

**Isolation.** Every transaction that gives a seat, a number or a guardian link runs at `READ COMMITTED`. With MySQL's default level, a plain read can still show the section as it was before the lock was taken. `READ COMMITTED` also avoids most gap locks, which caused the deadlocks found in auth.

**For placements it is a must.** A trigger that reads its **own** table takes shared locks (seen on 8.0.45 with row-based binary logging); a trigger that reads another table takes none. So the overlap triggers wait for another transaction that writes placements of the same student. With MySQL's default level they also lock the gap next to the student's rows, and people who register different children then block each other: 229 deadlocks in 600 direct inserts from 10 connections, and none with `READ COMMITTED`.

**Order.** Locks are always taken in this order, by primary key, and several rows of one table by ascending id:

1. the draft, or the import
2. the student
3. the parents: existing ones first, then new ones in order of mobile number
4. the sections
5. the counter

Sections and counters are last, because other registrations wait for them. Auth's rules also apply: find rows with a plain read and lock them by primary key; every query inside a transaction uses that transaction; run the whole transaction again after a deadlock (1213) or a collision on a unique number.

**Who needs which lock:**

- **Whoever gives a guardian slot 1 or 2** locks those parents by id, after the student: registration, make primary contact, link with app access (`linkGuardian` in the reference protocol). Otherwise the mobile could be cleared in the same moment ([parents](#parents)).
- **Whoever attaches an upload** locks the student, and refuses if the student left (STU-BR-83), or the draft.
- **Whoever writes placements** locks the student first. The overlap triggers are behind that, not instead of it.

**Trying again.** A transaction is repeated at most 5 times in all, with a short random pause (5 to 85 ms) so that two that met do not meet again. If it still fails, or waits too long for a lock (1205), the person gets a clear refusal ("try again", 409; text in stage 4), never a raw database error.

### Giving a seat

One shared function, used by registration, import and class change:

1. Lock the section's row (`FOR UPDATE`). Others wait here, and the capacity cannot change.
2. Work out `:today` **after** the lock, so nobody works with an older date than the one before.
3. Release the expired seats of this section: a plain read of the rows with `is_seat_held = 1` whose `ends_before <= :today` or whose student left before today, then an UPDATE by id.
4. Read the held roll numbers (at most 60). If there are as many as the capacity, the section is full: refuse.
5. Take the lowest missing number for the new placement.

Counting seats for a screen uses the dates, without a lock. It can be out of date by the time of saving; step 4 decides.

Cancelling a transfer and undoing a class change lock the student, then the sections where the student has a seat, and only then work out today. So a seat cannot be released and kept in the same moment.

### Giving a number

```sql
UPDATE school_counters SET last_number = last_number + 1
WHERE school_id = :school AND counter = :counter AND year = :year;

SELECT last_number FROM school_counters
WHERE school_id = :school AND counter = :counter AND year = :year;
```

The row stays locked until the commit, so the next request waits. If the transaction fails, the number was never given and the next student gets it. After a commit it is never given again, also not after a cancelled transfer.

**The row is made before it is used.** If the UPDATE finds no row (the first number of a school and year), the transaction is rolled back, one small statement of its own adds the row with 0, and the transaction starts again:

```sql
INSERT INTO school_counters (school_id, counter, year, last_number)
VALUES (:school, :counter, :year, 0)
ON DUPLICATE KEY UPDATE last_number = last_number;
```

Why not `INSERT … ON DUPLICATE KEY UPDATE` inside the transaction: if the first one rolls back, its row disappears, all who waited get a lock on the same gap, all want to insert, and all but one end in a deadlock. Retrying only makes that rarer. With the row already there everybody simply waits in turn. A counter row with 0 may stay behind when a registration is refused; it means nothing.

### Registration and import

- **Registration** is one transaction: lock the draft and compare its version; check everything again; lock or insert the parents; **then** look for duplicates, and refuse with the warning unless the person confirmed exactly those (STU-BR-80); take the seat, in a section of the chosen session; take the number; insert the student, guardians and placement; attach the documents, verified if ticked; delete the draft.
- **A mobile taken at the same moment:** the unique index makes the second insert fail. The service finds the parent and answers with that name. An import compares the name and links (STU-BR-35).
- **Import** is one transaction **per row**: lock the import, check that `processed_rows` is the row before, create the student and raise `processed_rows` together. After a crash it goes on with the next row. No row is imported twice, even if two processes work on it. A row that was valid when checked can fail now, because the last seat was taken. It leaves nothing behind and is added to the errors in a second, small transaction. The same goes for a section that does not exist any more or is in another session, and for a name that cannot be stored. That one counts the row with `WHERE processed_rows = :rowBefore`, because another process may have done the row in between; only the process that counted it writes the error.
- **The same child in two imports** has the same parent mobile. The row locks that parent, or inserts it and the second import waits. Then it looks for the student again. So the same file imported twice at once makes no second student.

### MySQL limits checked for this design

Checked on 2026-12-03 in the MySQL 8.4 manual and proved on MySQL 8.0.45 by the migrations and tests. MySQL 8.4 itself was not tested.

| Limit | Effect here |
| ----- | ----------- |
| CHECKs and generated columns accept only deterministic functions and columns of the same row | No CHECK or index knows "today". Hence `is_seat_held` and the service checks |
| The manual forbids referential actions on columns used in a CHECK | No CHECK uses a column of a CASCADE or SET NULL key. `student_id`, `draft_id`, `parent_id`, `grade_id` and `section_id` are in CHECKs only where their key is RESTRICT, as auth does |
| The base column of a STORED generated column cannot have a CASCADE or SET NULL key | All generated columns are VIRTUAL |
| A foreign key cannot reference a VIRTUAL column | None does |
| Foreign key actions do not fire triggers | Wanted: SET NULL on "who did it" passes the triggers against changes. Cascades only reach rows without a file |
| A trigger cannot change the table that fired it, and cannot use a generated column through `NEW` | The triggers only read and refuse, and use base columns. Reading the own table takes shared locks ([above](#locks-and-transactions)) |
| `$` in a regular expression accepts a line break at the end | `\z` in every format |
| MySQL 8.4 wants a unique index on the referenced columns | Every target has one |
| A unique index allows many NULLs and is checked row by row | Used for the mobile, the slots and temporary uploads. Slots are cleared before they are set |
| DDL is not transactional | Each migration removes what it created if a step fails, as in auth |

Two limits that the tests showed:

- `fk_students_school` and `fk_student_imports_school` can never be the key that refuses a row: the key to the academic session, which includes the school, answers first. They stay, because they say plainly who owns the row.
- "App access needs a mobile" is checked by triggers on two tables. They read the other table without a lock, so two transactions at once miss each other. The parent's lock on both sides closes this (STU-TC-105).

### What was proved at the same moment

On 10 separate connections, `backend/src/models/__tests__/students.concurrency.test.js` (STU-TC-057 to 073 and 103 to 109):

| Race | Result |
| ---- | ------ |
| 10 people register into a section with 3 free seats, with the protocol (20 rounds) | Always 3 students with the lowest free roll numbers 1, 3 and 5 and the admission numbers 0001 to 0003; 7 refused with nothing left behind |
| The same without any lock or check, with the default isolation, where a deadlocked insert is simply sent again (3 variants, 20 rounds each) | Always exactly the free seats: 3, or 1 when all want the same number |
| The same registration sent twice, with an existing and with a new parent; two drafts of one child (20 rounds each) | One student. The other gets the duplicate warning, or the name of the parent who has the mobile |
| Make primary contact against clearing that parent's mobile (100 rounds) | Never both. Both outcomes happen |
| Register against save of one draft, in both orders (20 rounds each) | The first one wins |
| A file is attached to a draft that is being registered, in both orders | It goes to the student, or stays a temporary upload. Never lost |
| A transfer is cancelled, or a class change undone, while someone takes the seat at midnight (60 rounds each) | Never both. If midnight passes between them, both can be refused |
| Two people register one draft; 10 saves with one version; 10 registrations with one new mobile; one upload attached 10 times (20 rounds each) | One wins, the others are refused cleanly |
| The first number of a year: 10 connections, 300 new counters, every third transaction rolled back | 2,000 numbers, 0 raw errors, no number twice, no gap |
| 10 whole registrations, then 10 whole transfers, as the first of a year (20 rounds) | 0001 to 0010 each time |
| 300 transactions on one counter, 100 of them rolled back | 1 to 200, no number twice, no gap |
| The same CSV imported twice, one of them by two processes (20 rounds) | Every child once |
| 400 mixed actions | Only clean refusals, and a sound school |

No transaction had to be repeated because of a deadlock in the five races that count it. The retries stay in the protocol for cases that they did not hit.

Each fix of the protocol was also taken out once, to see its test fail (20 of 20).

## Personal data and retention

This is children's data. It is never in logs, and nothing but the id is in an address.

| Where | What | Kept |
| ----- | ---- | ---- |
| `students` | Name, date of birth, gender, blood group, nationality, mother tongue, **religion**, previous school, **medical note** | Also after the student leaves. How long is open for the school's data protection owner (no effect on the tables) |
| `parents`, `student_guardians` | Name, mobile, email, occupation, address, relationship | No rule deletes a parent yet |
| `student_enrolments`, `student_transfers` | Class history, leaving date, reason, new school | With the student |
| `student_documents` and the files | Certificates, photo, report cards, health certificate, file names | With the student. Replaced or deleted files: at once. Temporary uploads: 24 hours |
| `student_drafts`, `student_draft_guardians`, their documents | The same data, unfinished | 90 days after the last change, or until registered or deleted |
| `student_imports` and the CSV | File name; the CSV has names, dates of birth, mobiles and emails | CSV: until the import ends, at most 24 hours after the upload (STU-BR-90). Import row: 30 days (STU-BR-41) |
| `student_import_errors` | Student names, wrong values, names in messages | 30 days |
| "Who did it" columns: last change of students, drafts and guardian links; placements; confirmed and cancelled transfers; uploaded and verified documents; imports | Staff accounts: who did what, and when (STU-BR-85) | With the row. Emptied if the account is deleted. No screen shows the new ones yet |

- `grades`, `sections` and `school_counters` hold no personal data except the class teacher.
- `medical_note` and `religion` are read only for the profile, never for lists, exports or searches.
- Deleting a student on request has no rule yet. RESTRICT means that nobody does it by accident. It will be its own service that deletes the parts in order, then the files.
- Backups keep deleted data until they expire. That belongs to the hosting decision.

## Migrations

In `backend/src/migrations/`, after the auth baseline, which is never edited. Same style: QueryInterface API, marked helpers for generated columns and triggers (`lib/schemaKit.cjs`, part of the frozen history), an `up` that removes what it made if a step fails, and a full `down`.

1. `20261203160000-add-school-keys-to-auth-tables.cjs`: `uq_users_school_id_id` and `uq_academic_sessions_school_id_id`. Nothing else in auth.
2. `20261203160100-create-grades-and-sections.cjs`
3. `20261203160200-create-parents-and-students.cjs`: `parents`, `students`, `student_guardians`, `school_counters`
4. `20261203160300-create-student-enrolments-and-transfers.cjs`
5. `20261203160400-create-student-drafts.cjs`: `student_drafts`, `student_draft_guardians`
6. `20261203160500-create-student-documents.cjs`
7. `20261203160600-create-student-imports.cjs`: `student_imports`, `student_import_errors`

One file per group and not one large file: each can fail and be repeated on its own, and is small enough to review.

The database now has 45 CHECKs, 34 foreign keys and 29 triggers for these 13 tables. Each has a test that it refuses the wrong value and accepts the right one, except the keys that cannot answer first: the two named [above](#mysql-limits-checked-for-this-design), and the 9 "who did it" keys, where the trigger answers first and SET NULL is tested instead. Another test fails if a new constraint or trigger has no test (STU-TC-001 to 052). The overlap triggers answer before two unique indexes of the placements, so those two are proved in a copy of the table without triggers.

Changed with them:

- The auth tests **AUTH-TC-001** and **AUTH-TC-045** read the whole database. They now look only at auth's 12 tables, with the same expected lists. STU-TC-086 shows that without this module's migrations the database holds exactly auth's tables.
- The undo of the auth sample seeder empties the students tables of its school first, because of the RESTRICT keys. `backend/src/seeders/helpers/deleteStudentsData.cjs` is the one place that knows the order.
- The 29 new triggers need the same MySQL privileges as auth's 9 (`docs/ARCHITECTURE.md`).

## Sample data

`backend/src/seeders/sample/20261203170000-students-dev-sample.cjs`, opt-in and protected like auth's (never production). `npm run db:seed:sample -w backend` runs both sample seeders, and `db:seed:sample:undo` undoes them in the right order. The undo removes every student of the two sample schools, also those registered through the app, with their files. Everything is invented: names, `.example` emails, mobiles in the `+9190000…` range, small generated files.

- Session 2027–2028 as the next one, and all 15 grades.
- 8 sections in 2026–2027 (Nursery A; Grade 1 A and B; Grade 7 A, B, C and D; Grade 12 A) and 3 in 2027–2028. The existing sample teacher gets Grade 7 B, and 7 more teachers are added, because each section needs its own.
- One full section (capacity 3), one with a single free seat, the others with 40.
- 30 students that show each state: complete; imported (no nationality, address or documents); new admission; waiting class change; planned leaving date; left with a TC; cancelled transfer.
- Siblings with one parent; a student with 3 guardians of whom 2 have app access; a guardian without a mobile.
- 3 drafts: only a name; complete; same name and date of birth as a student.
- One finished import with 2 errors.

Dates are worked out from the day the seeder runs, so "waiting" stays in the future. They stay inside the sample session 2026–2027: outside it the seeder counts from its first or last weeks (STU-TC-122). A second sample school (`riverside`, with a school admin, a teacher and 2 students) shows isolation: one of its parents has the same mobile as a parent of the first school, and one student the same name and date of birth. The 5,000 students for measuring the list come from a test helper, not from this seeder.

## Assumptions

Approved with the design on 2026-12-03. Reversible.

1. A section name is one capital letter, A to Z.
2. Lengths that no source gives: address 300, occupation 100, medical note 1,000, previous and new school 150, file name 255.
3. "Last updated … by …" on the Personal details card means the personal details: registration, import and edit. A guardian, document, class change or transfer does not change it.
4. A placement starts on the registration or import day, also when the admission date is later or is corrected afterwards.
5. A placement that was replaced on the day it began is not kept as history.
6. Until a class change takes effect, the old seat cannot be given to anyone, not even for a later date. Otherwise undo could fail.
7. A class change to the section the student is already in is refused (now STU-BR-81).
8. A transfer's last day may be before the admission date (now STU-BR-82).
9. A read-only profile (STU-BR-45) also means no changes to guardians and documents (now STU-BR-83).
10. More than 9,999 admission or TC numbers in one school and year do not happen; the next one is refused.
11. `first_name` and `last_name` of an import row together have at most 100 characters.
12. A save that changes nothing does not raise the version or restart the 90 days.
13. The 24 hours of a file count from the upload (now STU-BR-90), and the 30 days of the report from the end of the import. For a file that was never imported, that end is 24 hours after the upload.
14. STU-BR-36 compares with the mobiles of **all** guardians of a student, and also with students who left.
15. The "previous report card" of the wizard belongs to the session before the admission session.
16. How often the jobs run.
17. At most 20 guardians in one request. It is a technical limit, not a rule.
18. After 5 failed attempts the person is asked to try again.
19. The same child with two **different** new parents, registered in exactly the same moment, is not noticed: no row is there that both requests would lock. STU-BR-80 is about the same registration sent twice, which has the same parent. Both students are then found by the next duplicate check.

Two assumptions of the spec are used as they are: a last day is not after the end of the session, and a class change after the last day is dropped. Here "dropped" needs no write.

## Developer decisions

Answered by the developer on 2026-12-03.

| ID | Question | Answer |
| -- | -------- | ------ |
| STU-DB-Q-01 | May this module add one index to two auth tables? | Yes: `UNIQUE (school_id, id)` on `users` and `academic_sessions`, in a new migration, and nothing else in auth. Later modules can use them too. Rejected: up to 10 more triggers here, and more in every later module |
| STU-DB-Q-02 | An existing parent without an address is chosen as first guardian | The wizard asks for the address, and it is saved on the parent only where it is empty (STU-BR-84). A parent without a **mobile** still cannot be the first guardian |
| STU-DB-Q-03 | How is the session of a report card stored? | As its start year. Report cards are often from another school or from before the school used this system, so there is no row in `academic_sessions` to point to |
| STU-DB-Q-04 | Record who transferred, moved or verified? | Yes (STU-BR-85), because such names cannot be added for the past later. Same pattern as the other "who did it" columns. No screen shows them now |
| STU-DB-Q-05 | How long is the import itself kept? | It is deleted with its error report after 30 days (STU-BR-41). Its page then answers "not found". The students stay |

The gaps found in the spec during the design are now STU-BR-78 to 83, and those found in the reviews STU-BR-86 to 92. Re-admitting a student who left is a condition for going live and needs no table change now; how it would be stored is in [student_transfers](#student_transfers).
