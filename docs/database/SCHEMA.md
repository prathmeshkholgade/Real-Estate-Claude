# Database Schema (global view)

Maintained by `/db-design`. Table details live in each `docs/modules/<module>/db.md`. Rules: `.claude/rules/database.md`.

> **Status:** everything drawn here is approved and implemented.
>
> - **auth:** 12 tables (2026-11-30, migration `20261130120000-create-auth-schema.cjs`, DEC-004), in [`docs/modules/auth/db.md`](../modules/auth/db.md).
> - **students:** 13 tables (2026-12-03, migrations `20261203160000` to `20261203160600`, DEC-006 and DEC-007), in [`docs/modules/students/db.md`](../modules/students/db.md). They include grades, sections, parents and guardian links, which the Classes & sections and Parents modules extend later with new migrations.
> - **parents:** 1 new table and 6 new columns (2026-12-04, migration `20261204160000-extend-parents.cjs`, DEC-008), in [`docs/modules/parents/db.md`](../modules/parents/db.md).

## ERD

Keys and the most important columns only. The "who did it" links of the students tables to `users` are listed below the diagram, not drawn.

```mermaid
erDiagram
  %% ---------- auth (implemented) ----------
  schools ||--o{ academic_sessions : "has"
  schools |o--o{ users : "employs (NULL = super admin)"
  users ||--o{ user_roles : "holds"
  roles ||--o{ user_roles : "granted through"
  roles ||--o{ role_permissions : "has"
  permissions ||--o{ role_permissions : "granted through"
  users ||--o{ sign_in_sessions : "signs in on a device"
  sign_in_sessions ||--|{ refresh_tokens : "rotates"
  refresh_tokens |o--o| refresh_tokens : "replaced by"
  users ||--o{ login_challenges : "starts two-step"
  users ||--o{ password_reset_tokens : "requests"
  users |o--o{ auth_events : "about"
  schools |o--o{ auth_events : "at"

  %% ---------- students (implemented) ----------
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

  %% ---------- parents (implemented) ----------
  students ||--o{ guardian_unlinkings : "lost a guardian in"
  parents ||--o{ guardian_unlinkings : "was unlinked in"

  schools {
    int id PK
    varchar slug UK "subdomain"
    varchar code UK "GIS, starts admission numbers"
    varchar name
    enum status
  }
  academic_sessions {
    int id PK
    int school_id FK
    varchar name "2026–2027"
    bool is_current "one per school"
  }
  users {
    int id PK
    int school_id FK "NULL = super admin"
    varchar email "UK per school"
    varchar staff_id "UK per school"
    varchar mobile "+91 and 10 digits, UK per school"
    enum status
  }
  roles {
    int id PK
    varchar code UK
    enum scope
    bool is_staff_role
    bool requires_two_step
  }
  permissions {
    int id PK
    varchar code UK "module.action"
  }
  role_permissions {
    int role_id PK,FK
    int permission_id PK,FK
  }
  user_roles {
    int user_id PK,FK
    int role_id PK,FK
    enum scope FK
  }
  sign_in_sessions {
    bigint id PK
    int user_id FK
    bool keep_logged_in
    datetime expires_at
  }
  refresh_tokens {
    bigint id PK
    bigint sign_in_session_id FK
    char token_hash UK
    bigint replaced_by_id FK
  }
  login_challenges {
    int id PK
    int user_id FK
    char token_hash UK
    char code_hash
    int pending_user_id UK "virtual: one pending per account"
  }
  password_reset_tokens {
    int id PK
    int user_id FK
    enum purpose "reset, invitation"
    char token_hash UK
    int requested_by_user_id FK "inviting admin"
    int pending_user_id UK "virtual: one live link per account"
  }
  auth_events {
    bigint id PK
    enum event_type
    int user_id FK
    int school_id FK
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
    varchar alternate_number "only for contact"
    int version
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
  guardian_unlinkings {
    int id PK
    int school_id FK
    int student_id FK
    int parent_id FK
    enum relationship
    bool had_no_app_access
    datetime unlinked_at
  }
```

Notes:

- **Auth integrity in the database (DEC-004):** per-school unique keys through `users.school_key`; 9 triggers keep every tenant row in its school (accounts and academic sessions never move, sessions, tokens, attempts and links never change account, invitations and security events never cross schools, the security log is append-only); composite FKs on `user_roles` keep school and platform roles apart; one pending two-step attempt and one live emailed link per account through unique `pending_user_id` columns.
- **School isolation for other modules (DEC-007):** `users` and `academic_sessions` have a unique index on `(school_id, id)` (`uq_users_school_id_id`, `uq_academic_sessions_school_id_id`, migration `20261203160000`). A table that points to them with `(school_id, <column>)` cannot point to another school. Every parent table of the students module has the same kind of index.
- **"Who did it" links**, each `ON DELETE SET NULL` with a same-school trigger: `students`, `student_guardians` and `student_drafts` (`last_changed_by_user_id`), `student_enrolments` (`placed_by_user_id`), `student_transfers` (`confirmed_by_user_id`, `cancelled_by_user_id`), `student_documents` (`uploaded_by_user_id`, `verified_by_user_id`), `student_imports` (`created_by_user_id`); from the parents module: `parents` (`last_changed_by_user_id`), `guardian_unlinkings` (`unlinked_by_user_id`).
- **No status column on students:** upcoming, active, transfer pending and left are read from the placement and transfer dates. A draft is a row in `student_drafts`, not a student.
- **"No app access" (DEC-008):** a mark on `student_guardians` for one guardian and one child. A CHECK keeps a marked guardian out of both slots.
- **Triggers:** 9 of auth, 29 of students and 4 of parents. The privileges they need are in `docs/ARCHITECTURE.md`.

Still to come, not in the database:

- **Parent app and student accounts (DEC-003):** `students.user_id` and `parents.user_id`, optional and unique, `ON DELETE SET NULL`.
- **Parents module, later:** app language, preferred contact, ID proof, invite status and last seen on `parents`.
- **Classes & sections module:** its screens, and any columns they need, on `grades` and `sections`.
- **Promotion and "held back":** new rows in `student_enrolments`. A fee hold that blocks promotion comes from the future Fees module.
- **Transport** (school bus or own transport, route, pickup stop) belongs to the Transportation module.
- A separate staff profile table (User management) may come later and would point to `users`.

## Table index

| Table                 | Module             | Status   | Purpose |
| --------------------- | ------------------ | -------- | ------- |
| schools               | auth               | implemented | A school on the platform: subdomain slug, branding, time zone, status |
| academic_sessions     | auth               | implemented | School years of a school (2026–2027); at most one current (none for a new school) |
| users                 | auth               | implemented | Every account (staff, super admin; parents and students later), password hash, status, lockout |
| roles                 | auth               | implemented | Seeded roles with staff and two-step flags; global now, per-school later |
| permissions           | auth               | implemented | Seeded `<module>.<action>` permissions |
| role_permissions      | auth               | implemented | Which permissions each role has |
| user_roles            | auth               | implemented | Which roles each account holds (scope-checked) |
| sign_in_sessions      | auth               | implemented | One sign-in session per device: keep-logged-in, absolute end, revocation |
| refresh_tokens        | auth               | implemented | Hashed refresh tokens of a session, rotation chain for reuse detection |
| login_challenges      | auth               | implemented | Two-step attempts: latest code hash, tries, resends, expiry |
| password_reset_tokens | auth               | implemented | Hashed single-use links: password reset and first-password invitation |
| auth_events           | auth               | implemented | Security event log, kept 1 year |
| grades                | students           | implemented | Year levels a school runs, Nursery to Grade 12 |
| sections              | students           | implemented | Sections of a grade in one academic session: capacity (1 to 60), class teacher |
| parents               | students           | implemented | Parents and guardians of a school; mobile unique per school. The parents module added the alternate number, the version and who changed it last |
| students              | students           | implemented | Registered children: details, admission number, versions for saving at the same time |
| student_guardians     | students           | implemented | Student–parent link: relationship, primary contact, app access (at most 2). The parents module added the mark "No app access" and the pick-up permission |
| student_enrolments    | students           | implemented | Placements: section, roll number, dates, seat held or released |
| student_transfers     | students           | implemented | Transfers out with the TC number; cancelled ones stay |
| student_drafts        | students           | implemented | Unfinished registrations, deleted after 90 days without a change |
| student_draft_guardians | students           | implemented | Guardians typed or chosen in a draft |
| student_documents     | students           | implemented | Uploaded files of a student or draft, and temporary uploads; verification |
| student_imports       | students           | implemented | CSV imports: file, progress, result; kept 30 days |
| student_import_errors | students           | implemented | Rows of an import that were not imported, and why |
| school_counters       | students           | implemented | Last admission number and TC number given, per school and year |
| guardian_unlinkings   | parents            | implemented | Who unlinked a guardian, when, and what the link was; never changed |
