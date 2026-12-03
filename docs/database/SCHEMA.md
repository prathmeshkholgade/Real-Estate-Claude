# Database Schema (global view)

Maintained by `/db-design`. Table details live in each `docs/modules/<module>/db.md`. Rules: `.claude/rules/database.md`.

> **Status:** auth tables **approved and implemented** (2026-11-30, migration `backend/src/migrations/20261130120000-create-auth-schema.cjs`, DEC-004). Auth tables are specified in [`docs/modules/auth/db.md`](../modules/auth/db.md). Students, parents and classes tables are **planned**: only their main entities, keys and links are shown, so they connect cleanly to auth later. Their columns are designed in their own modules (`/db-design students`, `/db-design parents`).

> **Change decided on 2026-12-03 (DEC-006), drawn here in students stage 3:** the planned `classes` table becomes `grades`, and the students module creates `grades`, `sections`, `parents` and `student_guardians` as well as its own tables. Section capacity is set per section (1 to 60, default 40).

## ERD

Solid lines: auth tables (implemented). Dashed lines: links that involve a planned table. Planned entities show keys only and say which module will own them.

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

  %% ---------- planned: students, parents, classes ----------
  schools ||..o{ students : "enrols"
  schools ||..o{ parents : "has"
  users |o..o| students : "student account (later)"
  users |o..o| parents : "parent app account (later)"
  students ||..o{ student_guardians : "has guardians"
  parents ||..o{ student_guardians : "is guardian in"
  students ||..o{ student_documents : "has"
  students ||..o{ student_transfers : "leaves by"
  students ||..o{ student_enrolments : "placed by"
  academic_sessions ||..o{ student_enrolments : "within"
  sections ||..o{ student_enrolments : "into"
  academic_sessions ||..o{ students : "admitted in"
  schools ||..o{ classes : "runs"
  classes ||..o{ sections : "split into"
  academic_sessions ||..o{ sections : "for"
  users |o..o{ sections : "class teacher"

  schools {
    int id PK
    varchar slug UK "subdomain"
    varchar code UK "GIS (assumed)"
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

  students {
    int id PK "PLANNED students module"
    int school_id FK
    int user_id FK,UK "optional (DEC-003)"
    int admission_session_id FK
    varchar admission_number "UK per school"
    enum status "draft, active, transferred"
  }
  parents {
    int id PK "PLANNED parents module"
    int school_id FK
    int user_id FK,UK "optional (DEC-003)"
    varchar mobile "UK per school"
  }
  student_guardians {
    int student_id PK,FK "PLANNED parents module"
    int parent_id PK,FK
    enum relationship
    bool is_primary_contact "one per student"
    bool has_app_access "max 2 per student"
  }
  student_documents {
    int id PK "PLANNED students module"
    int student_id FK
    enum document_type
  }
  student_transfers {
    int id PK "PLANNED students module"
    int student_id FK
  }
  student_enrolments {
    int id PK "PLANNED students module"
    int student_id FK
    int section_id FK
    int academic_session_id FK
    date effective_from
  }
  classes {
    int id PK "PLANNED Classes and sections module"
    int school_id FK
    varchar grade "Nursery .. Grade 12"
  }
  sections {
    int id PK "PLANNED Classes and sections module"
    int class_id FK
    int academic_session_id FK
    int class_teacher_user_id FK
    varchar name "A .. G"
  }
```

Notes on the planned part (from Figma AD-STU-01..24 and AD-PAR-01..05; nothing here is approved):

- **Auth integrity in the database (DEC-004):** per-school unique keys through `users.school_key`; 9 triggers keep every tenant row in its school (accounts and academic sessions never move, sessions, tokens, attempts and links never change account, invitations and security events never cross schools, the security log is append-only); composite FKs on `user_roles` keep school and platform roles apart; one pending two-step attempt and one live emailed link per account through unique `pending_user_id` columns.
- **Where planned modules hang off auth:** every planned school-owned table carries `school_id` → `schools` (DEC-002). `students.user_id` and `parents.user_id` are optional and unique → `users` (DEC-003), `ON DELETE SET NULL` (the domain record stays when an account is removed). `academic_sessions` is owned by auth now and referenced by admissions, sections and enrolments. Class teachers are staff accounts: `sections.class_teacher_user_id` → `users`. A separate staff profile table (User management) may come later and would also point to `users`.
- **students:** full name, date of birth, gender (Male, Female, Other), blood group (optional), admission number (generated, unique per school, not editable, for example `GIS-2019-0142`; the `GIS` prefix is the assumed `schools.code`), previous school, mother tongue, nationality, religion, admission date, address, medical note. Status includes a draft for the 5-step wizard's "Save as draft". The emergency contact is one of the student's guardians (a flag or FK, to design in the module).
- **student_enrolments:** class and section allocation history with "effective from"; roll number unique per section and at most the section capacity; promotion and "held back" create the next session's row; a fee hold blocking promotion comes from the future Fees module.
- **student_transfers:** last day, reason (Family relocating, Change of school, Other), new school (optional), issue TC flag.
- **student_documents:** birth certificate, transfer certificate, passport photo, previous report card; PDF/JPG/PNG up to 5 MB (`UPLOAD_MAX_FILE_SIZE_MB`); "originals verified" flag; a deleted document shows as Missing.
- **classes / sections:** grades Nursery, KG1, KG2, Grade 1–12; sections A–D (Nursery–KG2), A–G (Grades 1–8), A–F (Grades 9–12); 40 seats each; one class teacher per section. Assumed: sections are per academic session (teachers change yearly).
- **parents:** full name, mobile (10 digits, unique per school, the future parent app identity), alternate number, email (optional), occupation, app language (English, Hindi, Kannada), preferred contact, home address, ID proof (for example Aadhaar, verified date), app status (App active, Invite sent, Not invited), last seen (can come from `users.last_login_at` / `sign_in_sessions.last_used_at`).
- **student_guardians:** relationship, primary contact (exactly one per student; the same generated-column-plus-unique pattern as `academic_sessions.current_school_id`), pick-up permission, app access (at most 2 per student, assumed in Figma: needs a service check or trigger, MySQL cannot express it as a constraint). One parent can be linked to several children. **Relationship values (decided 2026-11-30):** Mother, Father, Guardian, Grandmother, Grandfather everywhere, as on AD-PAR; the designer is asked to replace "Grandparent" on AD-STU-03 (AUTH-Q-005).
- **Transport** (school bus or own transport, bus route, pickup stop) belongs to the Transportation module, which is not planned; it is left out of this ERD.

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
| students              | students           | planned  | Enrolled children, admission number, status |
| student_enrolments    | students           | planned  | Class and section allocation history, roll numbers, promotions |
| student_documents     | students           | planned  | Uploaded student documents and verification |
| student_transfers     | students           | planned  | Transfers out and TC |
| parents               | parents            | planned  | Parents and guardians of a school |
| student_guardians     | parents            | planned  | Student–parent link: relationship, primary contact, pick-up, app access |
| classes               | classes & sections | planned  | Grades run by a school |
| sections              | classes & sections | planned  | Sections of a grade per session, capacity, class teacher |
