# auth – Database

> **Status: Approved by the developer on 2026-11-30 and implemented.** Migrations `backend/src/migrations/20261130120001..12-*.cjs`, models in `backend/src/models/`, seeders `20261130130001-auth-roles-permissions.cjs` (reference data, every environment, `npm run db:seed`) and `sample/20261130130002-auth-dev-sample.cjs` (synthetic, opt-in `npm run db:seed:sample`, never production). Schema tests: `backend/src/models/__tests__/auth.schema.test.js` (AUTH-TC-001..037). Decisions: DEC-004. Designed by the `db-architect` agent with `/db-design`.

## Review fixes (`/db-design-review auth`, 2026-12-01)

No blockers. Fixed before the first commit (the migrations had only run on `_test`, so they were corrected in place and the up → down → up round trip was repeated):

1. **Login lookup uses the unique indexes:** `User.findByIdentifier(schoolKey, { email | staffId })` filters on the generated `school_key` (0 on the platform portal). EXPLAIN shows `const` on `uq_users_school_key_email` / `uq_users_school_key_staff_id`; a filter on `school_id` scans the whole school. Services must use this helper (AUTH-TC-031).
2. **Sample data is opt-in:** the sample seeder moved to `src/seeders/sample/`, runs only through `npm run db:seed:sample -w backend`, and writes only to the `*_test` database (`DB_NAME_TEST`) or to the one database named in `SAMPLE_SEED_DATABASE` (a developer's own database); it refuses `NODE_ENV=production`, any other database (so `--env production` or an unset `NODE_ENV` cannot reach a production database) and a database without the reference roles (qa-review, AUTH-TC-029). `npm run db:seed` now seeds reference data only, in every environment.
3. **An account never changes school:** trigger `trg_users_school_id_immutable` (BEFORE UPDATE on `users`) refuses any change of `school_id`, including to or from NULL (AUTH-TC-032). Deployment: The auth migration `20261130120006-create-users.cjs` creates the trigger `trg_users_school_id_immutable`. With binary logging on (the MySQL 8 default), the account that runs migrations needs the `TRIGGER` privilege and either `SUPER` (or `SET_USER_ID`/`SYSTEM_USER` for a different DEFINER) or the server setting `log_bin_trust_function_creators=1`; managed MySQL services often require the setting. The trigger runs as its DEFINER (the migration account): never drop that account, or every `UPDATE users` fails. Verified only with `root` on the local test server (2026-12-01).
4. **At most one pending two-step attempt and one live emailed link per account:** `pending_user_id = IF(status = 'pending', user_id, NULL)` with a UNIQUE index on `login_challenges` and `password_reset_tokens` (AUTH-TC-033). These are **VIRTUAL** generated columns: MySQL refuses `ON DELETE CASCADE` on a column that feeds a STORED generated column, and the cascade from `users` must stay. A new link of either purpose ends the previous one.
5. **Role assignment:** `User.assignRole(userId, roleCode)` sets `user_roles.scope` from the role; the `belongsToMany` association is read-only (its mixins cannot set `scope`) (AUTH-TC-035).

qa-reviewer (2026-12-01): `User.findByIdentifier` is a regular function using `this`, so `User.scope('withPassword').findByIdentifier(...)` returns the hash a login needs (AUTH-TC-038); exact permission sets for admissions officers and teachers are tested (AUTH-TC-039); the reference seeder runs twice against the test DB in the test suite (AUTH-TC-040).

Also applied: `chk_users_email_ascii` (AUTH-TC-034); permission action part limited to 29 characters so a code fits VARCHAR(60) (AUTH-TC-037); `password_reset_tokens.requested_by_user_id` (the admin who sent an invitation, FK ON DELETE SET NULL) and `idx_password_reset_tokens_expires_at` (purge); the reference seeder checks every role got all its permissions; `SEED_DEV_PASSWORD` is limited to 72 bytes; a test of deleting a session with a 3-token chain (AUTH-TC-036).

## Rules for services (the database does not enforce these)

- The school comes only from the request host (or the access token), never from the request body (AUTH-BR-35). Look accounts up only with `User.findByIdentifier`.
- Lookups by `token_hash` (refresh, two-step, reset, invitation) are global: after each one, check the account's school equals the portal's school and the school is `active`.
- `auth_events.school_id` is always the portal's school, and `user_id` comes only from a lookup scoped to that school (the DB does not cross-check them).
- `password_reset_tokens.requested_by_user_id` is an admin of the same school as the invited account (or a super admin); the DB does not cross-check it.
- `User.assignRole` throws on an unknown role code; never insert into `user_roles` directly.
- Refresh rotation: `UPDATE refresh_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL` and check one row changed; otherwise it is reuse (AUTH-BR-21).
- Before inserting a two-step attempt or an emailed link, end the account's pending one in the same transaction; the unique index turns a concurrent second insert into an error, which the service retries or reports.
- The 3-per-hour limit counts `purpose = 'reset'` only. Ending every pending link: a new link, a completed reset, an accepted invitation, an email change, or disabling the account.
- The refresh cookie is host-only (no `Domain` attribute), so one school's cookie is never sent to another school's subdomain.
- The MySQL server's own time zone is SYSTEM; Sequelize sets `+00:00` per connection. Rows written by other clients (Workbench, CLI) must set UTC explicitly, or the server should run with `default-time-zone='+00:00'`.
- Stage 4 moves `AUTH_EVENT_TYPES`, `LOGIN_CHALLENGE_STATUSES`, `PASSWORD_TOKEN_PURPOSES`, `PASSWORD_TOKEN_STATUSES` and `SIGN_IN_SESSION_REVOKE_REASONS` from the model files to `shared/`; the models then import them.

## Developer decisions (2026-11-30)

The proposal was approved with the six recommendations and these conditions:

1. **DB-Q-16:** admissions officers get `parents.view` and `parents.create` (adding guardians while registering), not edit or unlink.
2. **DB-Q-06:** mobile is unique per school among accounts (`uq_users_school_key_mobile`; super admins share the platform key 0).
3. **DB-Q-07:** new staff accounts set their first password through an emailed invitation link. Implemented as `password_reset_tokens.purpose = 'invitation'` (same table, same single-use and hash rules) and two security events `invitation_sent` / `invitation_accepted`; `users.password_hash` stays nullable.
4. **DB-Q-17:** office staff and accountants get no students or parents permissions yet.
5. **DB-Q-04:** `schools.code` is added now (unique, 2–10 capital letters).
6. **Grandparent mismatch:** the relationship values are Mother, Father, Guardian, Grandmother, Grandfather everywhere; the designer is asked to change "Grandparent" on AD-STU-03 (AUTH-Q-005).
7. School-level data isolation stays strict (AUTH-BR-35, DEC-002).
8. Composite FK on a generated column: **supported** by the installed MySQL 8.0.45 (checked 2026-11-30, `fk_user_roles_user` and `fk_user_roles_role` exist with 2 columns each and reject mismatches, AUTH-TC-016). The code-level role-scope fallback was therefore not needed.

The other DB-Q items were accepted as recommended.

Global view: [`docs/database/SCHEMA.md`](../../database/SCHEMA.md). Rules: `.claude/rules/database.md`. Spec: [README.md](README.md) (AUTH-BR-01..38). Terms follow `GLOSSARY.md`.

Every item is marked **confirmed** (from the spec, DEC-002/DEC-003 or the developer) or **assumed** (proposed by this design, to approve or change). Open questions are numbered `DB-Q-nn` at the end.

## Conventions used in every table

- Engine InnoDB, `utf8mb4` / `utf8mb4_0900_ai_ci` (from `backend/src/config/database.cjs`), all `DATETIME` columns in UTC (`timezone: '+00:00'`), `underscored` names.
- Hash columns (`*_hash`) are `CHAR(64) CHARACTER SET ascii COLLATE ascii_bin` (hex SHA-256 / HMAC-SHA-256, as `hashToken()` in `backend/src/utils/jwt.js` produces). ASCII keeps them 64 bytes, binary collation makes the comparison exact.
- Booleans are `TINYINT(1)` (`BOOLEAN`).
- **Every FK uses `ON UPDATE RESTRICT`.** Primary keys are surrogate auto-increment values that are never updated, so a cascade would never do anything useful; `RESTRICT` makes an accidental key change fail loudly. It is also required by MySQL here: a column used by a cascading referential action cannot appear in a `CHECK` constraint, and the base column of a stored generated column cannot have a cascading FK (both happen on `users.school_id`). The `ON DELETE` choice is justified per FK.
- **Schools are never hard-deleted** (they get `status = 'inactive'`), so every FK to `schools` is `ON DELETE RESTRICT`. **Accounts are normally disabled, not deleted** (AUTH-BR-06). If an account row is deleted anyway (for example to erase personal data), its pure auth artefacts (roles held, sign-in sessions, two-step attempts, reset tokens) are deleted with it (`CASCADE`) and its security events stay with `user_id = NULL` (`SET NULL`).
- `CHECK` constraints need MySQL 8.0.16+ (required by DEC-001). Generated columns, `CHECK` constraints, functional details and ASCII hash columns are not expressible through `queryInterface.createTable` options alone; the migrations will add them with `queryInterface.sequelize.query()` raw DDL inside the same migration. Sequelize models must never write generated columns (`school_key`, `scope`, `current_school_id`, `module`).
- Case-sensitive checks: under the `_ci` collation, `email = LOWER(email)` is always true. The checks below compare with `COLLATE utf8mb4_bin`, or use `REGEXP_LIKE(..., 'c')` (case-sensitive match), so they really reject upper-case values.
- Shared limits are written `L.<name>` below, for example `L.emailMax = 254`. Stage 4 adds them to `shared/src/limits.js` for the Zod schemas; the migrations keep these numbers as literals (they are frozen history), so the shared values must equal them.

## ERD

```mermaid
erDiagram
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
  users |o--o{ auth_events : "about (nullable)"
  schools |o--o{ auth_events : "at (nullable)"

  schools {
    int id PK
    varchar slug UK "subdomain"
    varchar code "short prefix, e.g. GIS (assumed)"
    varchar name
    varchar short_name
    varchar logo_path
    char primary_color
    varchar portal_description
    varchar access_note
    varchar time_zone
    enum status "active, inactive"
  }
  academic_sessions {
    int id PK
    int school_id FK
    varchar name "2026–2027"
    date starts_on
    date ends_on
    bool is_current
    int current_school_id UK "generated: one current per school"
  }
  users {
    int id PK
    int school_id FK "NULL = super admin"
    int school_key "generated IFNULL(school_id,0)"
    enum scope "generated: school or platform"
    varchar full_name
    varchar email "UK with school_key"
    varchar staff_id "UK with school_key"
    varchar mobile "E.164, UK with school_key"
    char password_hash
    enum status "active, disabled"
    tinyint failed_login_count
    datetime locked_until
  }
  roles {
    int id PK
    varchar code UK
    varchar name
    enum scope "school, platform"
    bool is_staff_role
    bool requires_two_step
    bool is_system
  }
  permissions {
    int id PK
    varchar code UK "module.action"
    varchar module "generated"
    varchar description
  }
  role_permissions {
    int role_id PK,FK
    int permission_id PK,FK
  }
  user_roles {
    int user_id PK,FK
    int role_id PK,FK
    enum scope FK "must match user and role"
  }
  sign_in_sessions {
    bigint id PK
    int user_id FK
    bool keep_logged_in
    datetime expires_at "absolute: 12 h or 30 days"
    datetime revoked_at
    enum revoke_reason
  }
  refresh_tokens {
    bigint id PK
    bigint sign_in_session_id FK
    char token_hash UK
    char jti UK
    datetime expires_at
    datetime used_at
    bigint replaced_by_id FK
  }
  login_challenges {
    int id PK
    int user_id FK
    char token_hash UK
    char code_hash
    datetime code_expires_at
    datetime code_sent_at
    tinyint wrong_code_count
    tinyint resend_count
    bool keep_logged_in
    datetime expires_at "password step + 15 min"
    enum status
  }
  password_reset_tokens {
    int id PK
    int user_id FK
    char token_hash UK
    datetime expires_at
    enum status
  }
  auth_events {
    bigint id PK
    enum event_type
    int user_id FK
    int school_id FK
    varchar ip_address
    varchar user_agent
    datetime created_at
  }
```

## Tables

Changes against the expected list in the brief: **added `sign_in_sessions`** (the parent of `refresh_tokens`; see its notes). Everything else is kept.

### schools

One school on the platform (confirmed: DEC-002, AUTH-BR-29, AUTH-BR-30). Branding is read without signing in through `GET /api/schools/current/branding`, which returns only `name`, `short_name`, `logo_path` (as a URL), `primary_color`, `portal_description`, `access_note` and the current academic session.

| Column             | Type                        | Null | Default          | Constraint                                                                                                                                     | Zod rule (shared)                                                                                       | Notes                                                                                                                                                                                                                                                                                                   |
| ------------------ | --------------------------- | ---- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                 | INT UNSIGNED                | no   | auto             | PK                                                                                                                                             | –                                                                                                       |                                                                                                                                                                                                                                                                                                         |
| slug               | VARCHAR(63)                 | no   | –                | `uq_schools_slug`; `chk_schools_slug_format`: `REGEXP_LIKE(slug, '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$', 'c')`; `chk_schools_slug_reserved`: `slug NOT IN ('admin','www','api')` | `z.string().trim().toLowerCase().min(1).max(L.schoolSlugMax = 63).regex(slug)` + not reserved           | Confirmed. The subdomain (`greenfield`). 63 = maximum length of one DNS label. `admin` is the platform portal (DEC-002); the reserved list is assumed (DB-Q-03).                                                                                                                                        |
| code               | VARCHAR(10)                 | no   | –                | `uq_schools_code`; `chk_schools_code_format`: `REGEXP_LIKE(code, '^[A-Z]{2,10}$', 'c')`                                                        | `z.string().trim().toUpperCase().regex(/^[A-Z]{2,10}$/)` (max `L.schoolCodeMax = 10`)                   | **Assumed** (DB-Q-04). The prefix seen in Figma in admission numbers (`GIS-2019-0142`) and staff IDs (`GIS-STF-0042`). Not used by auth itself; added now so students can generate admission numbers without changing an auth table later.                                                            |
| name               | VARCHAR(150)                | no   | –                | –                                                                                                                                              | `z.string().trim().min(1).max(L.schoolNameMax = 150)`                                                   | Confirmed ("Greenfield International School").                                                                                                                                                                                                                                                          |
| short_name         | VARCHAR(30)                 | no   | –                | –                                                                                                                                              | `z.string().trim().min(1).max(L.schoolShortNameMax = 30)`                                               | Confirmed. Used in `Brand / Logo` and in the not-staff message ("Please use the {school short name} parent app", AUTH-BR-05).                                                                                                                                                                         |
| logo_path          | VARCHAR(255)                | yes  | NULL             | –                                                                                                                                              | set by the upload code (School settings module), not typed                                              | Confirmed field, assumed storage: a path relative to `UPLOAD_DIR`; the branding endpoint turns it into a URL. NULL = show the short name only.                                                                                                                                                         |
| primary_color      | CHAR(7)                     | no   | `'#1F6FEB'`      | `chk_schools_primary_color`: `REGEXP_LIKE(primary_color, '^#[0-9A-F]{6}$', 'c')`                                                                | `z.string().trim().toUpperCase().regex(/^#[0-9A-F]{6}$/)`                                               | Confirmed field. Stored upper-case `#RRGGBB`. The default is a placeholder (assumed); take the real one from the Figma brand variable.                                                                                                                                                                 |
| portal_description | VARCHAR(300)                | yes  | NULL             | –                                                                                                                                              | `z.string().trim().max(L.portalDescriptionMax = 300).optional()`                                        | Confirmed field, length assumed.                                                                                                                                                                                                                                                                        |
| access_note        | VARCHAR(300)                | yes  | NULL             | –                                                                                                                                              | `z.string().trim().max(L.accessNoteMax = 300).optional()`                                               | Confirmed field, length assumed.                                                                                                                                                                                                                                                                        |
| time_zone          | VARCHAR(64)                 | no   | `'Asia/Kolkata'` | –                                                                                                                                              | `z.string().max(L.timeZoneMax = 64).refine(tz => Intl.supportedValuesOf('timeZone').includes(tz))`       | Confirmed field (AUTH-BR-10 shows the unlock time in it). IANA name; 64 covers every IANA zone. Default assumed (India first).                                                                                                                                                                         |
| status             | ENUM('active','inactive')   | no   | `'active'`       | –                                                                                                                                              | `z.enum(['active','inactive'])`                                                                         | Confirmed (AUTH-BR-29: an inactive school cannot be logged into). `inactive`, not `disabled`, because "Disabled account" is an account term in the glossary.                                                                                                                                           |
| created_at         | DATETIME                    | no   | CURRENT_TIMESTAMP | –                                                                                                                                             | –                                                                                                       |                                                                                                                                                                                                                                                                                                         |
| updated_at         | DATETIME                    | no   | CURRENT_TIMESTAMP | –                                                                                                                                             | –                                                                                                       |                                                                                                                                                                                                                                                                                                         |

Indexes:

- `uq_schools_slug (slug)`: finds the school from the request host on every request to a school portal (DEC-002) and the public branding endpoint.
- `uq_schools_code (code)`: keeps admission-number and staff-ID prefixes unambiguous across schools (assumed, DB-Q-04).

### academic_sessions

A school year of one school, for example 2026–2027 (confirmed: AUTH-BR-31). Owned by auth now; the students and classes modules reference it.

| Column            | Type         | Null | Default           | Constraint                                                                          | Zod rule (shared)                                                                                         | Notes                                                                                                                                                                                                                   |
| ----------------- | ------------ | ---- | ----------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                | INT UNSIGNED | no   | auto              | PK                                                                                  | –                                                                                                         |                                                                                                                                                                                                                         |
| school_id         | INT UNSIGNED | no   | –                 | `fk_academic_sessions_school` → `schools.id` ON DELETE RESTRICT ON UPDATE RESTRICT  | never from the request (AUTH-BR-35)                                                                       | RESTRICT: schools are never deleted; it is also required because `school_id` is the base of the generated `current_school_id`.                                                                                         |
| name              | VARCHAR(20)  | no   | –                 | `uq_academic_sessions_school_id_name (school_id, name)`                             | `z.string().trim().regex(/^\d{4}–\d{4}$/)` + refine second year = first + 1 (max `L.sessionNameMax = 20`) | Confirmed format "2026–2027" (en dash, as in Figma). 20 leaves room for a different format later.                                                                                                                       |
| starts_on         | DATE         | no   | –                 | –                                                                                   | `z.iso.date()`                                                                                            | Assumed (needed to place admissions, allocations and promotions in a session).                                                                                                                                          |
| ends_on           | DATE         | no   | –                 | `chk_academic_sessions_dates`: `ends_on > starts_on`                                | `z.iso.date()` + `.refine(ends_on > starts_on, { path: ['endsOn'] })`                                     | Assumed. Overlap between sessions of one school cannot be a MySQL constraint (no exclusion constraints): checked in the service.                                                                                        |
| is_current        | BOOLEAN      | no   | 0                 | –                                                                                   | `z.boolean()`                                                                                             | Confirmed rule: exactly one current per school.                                                                                                                                                                         |
| current_school_id | INT UNSIGNED | yes  | generated         | `GENERATED ALWAYS AS (IF(is_current, school_id, NULL)) STORED`; `uq_academic_sessions_current_school_id` | –                                                                                    | **How the DB enforces "only one current":** the column holds the school id only on the current row and NULL elsewhere; a UNIQUE index allows many NULLs but only one row per school id. "At least one" cannot be enforced by MySQL: switching the current session is one transaction (clear old, set new), and a school with no current session shows no session label (DB-Q-05). |
| created_at        | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                   | –                                                                                                         |                                                                                                                                                                                                                         |
| updated_at        | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                   | –                                                                                                         |                                                                                                                                                                                                                         |

Indexes:

- `uq_academic_sessions_school_id_name (school_id, name)`: no duplicate session names in a school; also serves the FK and "list the sessions of my school".
- `uq_academic_sessions_current_school_id (current_school_id)`: one current session per school; also serves `WHERE current_school_id = ?` for the branding endpoint.

### users

Every account (confirmed: DEC-003): staff and super admins now, parents and students later. A domain record (staff profile, parent, student) points here through its own optional unique `user_id`; `users` never points to them.

| Column              | Type                        | Null | Default           | Constraint                                                                                                                                                                           | Zod rule (shared)                                                                                                                       | Notes |
| ------------------- | --------------------------- | ---- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| id                  | INT UNSIGNED                | no   | auto              | PK                                                                                                                                                                                   | –                                                                                                                                       | INT is enough: even 1 000 schools × 5 000 people is 5 million rows. |
| school_id           | INT UNSIGNED                | yes  | NULL              | `fk_users_school` → `schools.id` ON DELETE RESTRICT ON UPDATE RESTRICT                                                                                                               | never from the request                                                                                                                  | Confirmed: NULL only for a super admin (AUTH-BR-01). RESTRICT is required (base column of generated columns, used in CHECKs). |
| school_key          | INT UNSIGNED                | no   | generated         | `GENERATED ALWAYS AS (IFNULL(school_id, 0)) STORED`                                                                                                                                  | –                                                                                                                                       | **Fixes the NULL hole in uniqueness.** `UNIQUE(school_id, email)` treats every NULL as distinct, so two super admins could share an email. Unique indexes use `school_key` instead: 0 means "the platform" and is never a real school id (auto-increment starts at 1). |
| scope               | ENUM('school','platform')   | no   | generated         | `GENERATED ALWAYS AS (IF(school_id IS NULL, 'platform', 'school')) STORED`                                                                                                           | –                                                                                                                                       | Derived, never written. Target of the composite FK from `user_roles` so a school account can hold only school roles and a platform account only platform roles. |
| full_name           | VARCHAR(100)                | no   | –                 | –                                                                                                                                                                                    | `z.string().trim().min(1).max(L.fullNameMax = 100)`                                                                                    | Confirmed need: AD-LOG-02 shows "for Meera Nair". Display name only; profile details belong to the owning module (DEC-003). |
| email               | VARCHAR(254)                | yes  | NULL              | `uq_users_school_key_email (school_key, email)`; `chk_users_email_lower`: `email COLLATE utf8mb4_bin = LOWER(email) COLLATE utf8mb4_bin`                                               | `z.email().trim().toLowerCase().max(L.emailMax = 254)`                                                                                  | Confirmed: unique per school, super admins unique among themselves, stored lower-case (AUTH-BR-02). 254 = practical maximum of an address (RFC 5321 path). Nullable because later parent and student accounts may have none (parent email is optional in AD-PAR); every staff account must have one (AUTH-BR-28): checked in the service because it depends on the role. |
| staff_id            | VARCHAR(20)                 | yes  | NULL              | `uq_users_school_key_staff_id (school_key, staff_id)`; `chk_users_staff_id_format`: `REGEXP_LIKE(staff_id, '^[A-Z0-9-]{1,20}$', 'c')`; `chk_users_staff_id_school`: `staff_id IS NULL OR school_id IS NOT NULL` | `z.string().trim().toUpperCase().min(1).max(L.staffIdMax = 20).regex(/^[A-Z0-9-]+$/)`                                                 | Confirmed: unique per school ignoring case (AUTH-BR-02). **Assumed:** stored upper-case (`GIS-STF-0042`) so the stored value and the comparison agree; the `_ci` collation also makes the unique index case-insensitive. No "@" possible, so AUTH-BR-03 (identifier with "@" = email) is unambiguous. |
| mobile              | VARCHAR(16)                 | yes  | NULL              | `chk_users_mobile_format`: `REGEXP_LIKE(mobile, '^[+]91[6-9][0-9]{9}$')`; `uq_users_school_key_mobile (school_key, mobile)` (**assumed**, DB-Q-06)                                     | input `z.string().trim().regex(/^[6-9]\d{9}$/)` (10 digits), transformed to `'+91' + value`                                             | Confirmed: E.164, India only for now (REQUIREMENTS). 16 = E.164 maximum (+ and 15 digits), so other countries later only change the CHECK and the Zod regex. Required for admin roles (AUTH-BR-13): checked in the service because it depends on the role. |
| password_hash       | CHAR(60) ascii_bin          | yes  | NULL              | –                                                                                                                                                                                    | the password itself: `z.string().min(L.passwordMin = 8).max(L.passwordMax = 72).regex(letter).regex(digit)` + byte refine (see notes) | Confirmed: bcrypt only (AUTH-BR-07); a bcrypt hash is always 60 ASCII characters. **Nullable (assumed, DB-Q-07):** NULL = no password set yet (new account waiting for its first password, or a later parent account that signs in by phone); such an account cannot pass the password step. bcrypt reads only the first **72 bytes**: a password of 72 characters with non-ASCII letters is longer than 72 bytes, so the Zod rule needs a UTF-8 byte-length refine (or the max is enforced in bytes). |
| status              | ENUM('active','disabled')   | no   | `'active'`        | –                                                                                                                                                                                    | `z.enum(['active','disabled'])`                                                                                                         | Confirmed (AUTH-BR-06). |
| failed_login_count  | TINYINT UNSIGNED            | no   | 0                 | –                                                                                                                                                                                    | –                                                                                                                                       | Confirmed (AUTH-BR-08/09). Wrong passwords in a row. Service: on the 5th, set `locked_until` and reset the count to 0; a correct login or a reset sets it to 0; attempts during a lock change nothing (AUTH-BR-10). Wrong codes never touch it (AUTH-BR-11). |
| locked_until        | DATETIME                    | yes  | NULL              | –                                                                                                                                                                                    | –                                                                                                                                       | Confirmed. Locked while `locked_until > now`. The length (5 min) and threshold (5) are settings, not columns (DB-Q-08). |
| last_login_at       | DATETIME                    | yes  | NULL              | –                                                                                                                                                                                    | –                                                                                                                                       | Assumed. Set when tokens are issued. Useful for the planned parent "last seen" and for user management. |
| password_changed_at | DATETIME                    | yes  | NULL              | –                                                                                                                                                                                    | –                                                                                                                                       | Assumed. Set on reset or change. Lets `authenticate` later refuse access tokens issued before it (today they live up to 15 min after a reset). |
| created_at          | DATETIME                    | no   | CURRENT_TIMESTAMP | –                                                                                                                                                                                    | –                                                                                                                                       |       |
| updated_at          | DATETIME                    | no   | CURRENT_TIMESTAMP | –                                                                                                                                                                                    | –                                                                                                                                       |       |

Table checks:

- `chk_users_platform_identity`: `school_id IS NOT NULL OR (email IS NOT NULL AND mobile IS NOT NULL)`. A super admin always logs in by email and always gets an SMS code (BR-LOG-03), so both are required for platform accounts. **Assumed.**
- `chk_users_has_identifier`: `email IS NOT NULL OR staff_id IS NOT NULL OR mobile IS NOT NULL`. Every account can be found by something.

Indexes:

- `uq_users_school_key_email (school_key, email)`: login by email (`WHERE school_key = ? AND email = ?`; `school_key = 0` on the platform portal) and forgot password.
- `uq_users_school_key_staff_id (school_key, staff_id)`: login and forgot password by staff ID.
- `uq_users_school_key_mobile (school_key, mobile)`: one account per mobile per school (assumed, DB-Q-06); later the parent app login by phone.
- `uq_users_id_scope (id, scope)`: target of the composite FKs from `user_roles`. Required by InnoDB, never queried directly.
- `idx_users_school_id_status (school_id, status)`: serves the FK to `schools` and user lists filtered by status (User management, later).

Trigger: `trg_users_school_id_immutable` (BEFORE UPDATE) refuses any change of `school_id` (strict school isolation; see "Review fixes" for the privilege it needs).

### roles

The seeded role catalogue (confirmed: AUTH-BR-32). **Roles are global now** (no `school_id`): one row per role shared by every school, flagged `is_system = 1`.

| Column            | Type                       | Null | Default           | Constraint                                                                                                                           | Zod rule (shared)                                                              | Notes |
| ----------------- | -------------------------- | ---- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ----- |
| id                | INT UNSIGNED               | no   | auto              | PK                                                                                                                                   | –                                                                              |       |
| code              | VARCHAR(40)                | no   | –                 | `uq_roles_code`; `chk_roles_code_format`: `REGEXP_LIKE(code, '^[a-z][a-z0-9_]{1,39}$', 'c')`                                          | `z.enum(ROLE_CODES)` for seeded roles; custom roles later: `regex + max(L.roleCodeMax = 40)` | Confirmed values: `super_admin`, `principal`, `school_admin`, `office_staff`, `admissions_officer`, `accountant`, `teacher`, `parent`, `student`. VARCHAR, not ENUM, so custom roles can be added later without ALTER. The JWT and `authorize(...roles)` use the code. |
| name              | VARCHAR(60)                | no   | –                 | –                                                                                                                                    | `z.string().trim().min(1).max(L.roleNameMax = 60)`                             | Display name ("School admin"). |
| scope             | ENUM('school','platform')  | no   | `'school'`        | `chk_roles_platform_not_staff`: `scope = 'school' OR is_staff_role = 0`                                                              | `z.enum(['school','platform'])`                                                | Confirmed meaning: `super_admin` is the only `platform` role (AUTH-BR-05). |
| is_staff_role     | BOOLEAN                    | no   | 0                 | –                                                                                                                                    | –                                                                              | Confirmed: 1 for principal, school_admin, office_staff, admissions_officer, accountant, teacher = may log in on a school portal (AUTH-BR-05). 0 for super_admin (it uses the platform portal by `scope`), parent, student. |
| requires_two_step | BOOLEAN                    | no   | 0                 | –                                                                                                                                    | –                                                                              | Confirmed: 1 for super_admin, principal, school_admin (AUTH-BR-12). An account needs two-step if **any** of its roles has the flag. |
| is_system         | BOOLEAN                    | no   | 1                 | –                                                                                                                                    | –                                                                              | Assumed. Seeded roles cannot be renamed or deleted by the later Roles & permissions screens. |
| created_at        | DATETIME                   | no   | CURRENT_TIMESTAMP | –                                                                                                                                    | –                                                                              |       |
| updated_at        | DATETIME                   | no   | CURRENT_TIMESTAMP | –                                                                                                                                    | –                                                                              |       |

Indexes:

- `uq_roles_code (code)`: role lookup by code (seeder, `authorize`).
- `uq_roles_id_scope (id, scope)`: target of the composite FK from `user_roles`.

How per-school custom roles fit later (assumed, DB-Q-09), as one additive migration: add `school_id INT UNSIGNED NULL` (FK RESTRICT; NULL = system role for all schools) and a generated `school_key = IFNULL(school_id, 0)`, replace `uq_roles_code` by `uq_roles_school_key_code (school_key, code)`, add `chk_roles_system_global: is_system = (school_id IS NULL)`. A custom role of school A held by an account of school B is then prevented by extending the `user_roles` composite FK with the school. No existing row changes.

### permissions

One action in one module, named `<module>.<action>` (confirmed: AUTH-BR-33). Seeded; changed only by migrations or seeders.

| Column      | Type         | Null | Default           | Constraint                                                                                             | Zod rule (shared)                     | Notes |
| ----------- | ------------ | ---- | ----------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------- | ----- |
| id          | INT UNSIGNED | no   | auto              | PK                                                                                                     | –                                     |       |
| code        | VARCHAR(60)  | no   | –                 | `uq_permissions_code`; `chk_permissions_code_format`: `REGEXP_LIKE(code, '^[a-z][a-z_]{1,29}[.][a-z][a-z_]{1,28}$', 'c')` | `z.enum(PERMISSION_CODES)` in shared  | The list of codes is a constant in `shared/` so the backend checks and the frontend sidebar use the same strings. 60 = 30 for the module + "." + 29 for the action. |
| module      | VARCHAR(30)  | no   | generated         | `GENERATED ALWAYS AS (SUBSTRING_INDEX(code, '.', 1)) STORED`                                           | –                                     | Groups permissions by module for the Roles screen and the sidebar (AUTH-BR-34). |
| description | VARCHAR(150) | no   | –                 | –                                                                                                      | –                                     | Seeded text. |
| created_at  | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                                      | –                                     |       |
| updated_at  | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                                      | –                                     |       |

Indexes:

- `uq_permissions_code (code)`: lookup by code.
- `idx_permissions_module (module)`: list permissions of one module.

### role_permissions

Which permissions a role has (confirmed: AUTH-BR-33).

| Column        | Type         | Null | Default           | Constraint                                                                            | Zod rule (shared) | Notes |
| ------------- | ------------ | ---- | ----------------- | ------------------------------------------------------------------------------------- | ----------------- | ----- |
| role_id       | INT UNSIGNED | no   | –                 | PK part 1; `fk_role_permissions_role` → `roles.id` ON DELETE CASCADE ON UPDATE RESTRICT | –                 | CASCADE: the link has no meaning without its role. A role in use cannot be deleted anyway (`user_roles` RESTRICT). |
| permission_id | INT UNSIGNED | no   | –                 | PK part 2; `fk_role_permissions_permission` → `permissions.id` ON DELETE CASCADE ON UPDATE RESTRICT | –                 | CASCADE: removing a permission from the catalogue (a migration) removes it from every role. |
| created_at    | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                     | –                 | No `updated_at`: a link is inserted or deleted, never updated. |

Indexes:

- `PRIMARY (role_id, permission_id)`: one link per pair; serves "permissions of these roles" when building `req.user.permissions`.
- `idx_role_permissions_permission_id (permission_id)`: serves the FK and "which roles have this permission".

### user_roles

Which roles an account holds (confirmed: AUTH-BR-32, several roles per account at its school).

| Column     | Type                      | Null | Default           | Constraint                                                                                                     | Zod rule (shared) | Notes |
| ---------- | ------------------------- | ---- | ----------------- | -------------------------------------------------------------------------------------------------------------- | ----------------- | ----- |
| user_id    | INT UNSIGNED              | no   | –                 | PK part 1                                                                                                      | –                 |       |
| role_id    | INT UNSIGNED              | no   | –                 | PK part 2                                                                                                      | `z.enum(ROLE_CODES)` (by code, from the later User management screens) |       |
| scope      | ENUM('school','platform') | no   | –                 | `fk_user_roles_user (user_id, scope)` → `users (id, scope)` ON DELETE CASCADE ON UPDATE RESTRICT; `fk_user_roles_role (role_id, scope)` → `roles (id, scope)` ON DELETE RESTRICT ON UPDATE RESTRICT | –                 | **Enforces in the DB that a school account holds only school roles and a super admin only platform roles** (AUTH-BR-01, AUTH-BR-05): one `scope` value must match both parents. The service sets it from the role. CASCADE on the user: role assignments go with a deleted account. RESTRICT on the role: deleting a role in use must fail instead of silently removing access. |
| created_at | DATETIME                  | no   | CURRENT_TIMESTAMP | –                                                                                                              | –                 | No `updated_at` (insert/delete only). Who assigned it is not stored (DB-Q-10). |

Indexes:

- `PRIMARY (user_id, role_id)`: one assignment per pair; serves "roles of this account" at login, refresh and `/me`.
- `idx_user_roles_user_id_scope (user_id, scope)`: required by InnoDB for `fk_user_roles_user`.
- `idx_user_roles_role_id_scope (role_id, scope)`: required for `fk_user_roles_role`; also serves "accounts with this role".

Rules the DB cannot hold (checked in the service): an account with an admin role must have a mobile (AUTH-BR-13); a staff account must have an email (AUTH-BR-28); removing all staff roles revokes every sign-in session (AUTH-BR-22).

### sign_in_sessions (added)

One sign-in session: one login on one device, from the password (or code) step until logout, expiry or revocation (glossary "Sign-in session"; confirmed rules AUTH-BR-20..23).

**Why a separate table** instead of a `family_id` on `refresh_tokens`: keep-logged-in, the absolute end (12 h or 30 days), the revocation and its reason, and the device belong to the session, not to each of its tokens. A session table stores them once, revokes a whole chain with one row update (logout, reuse, reset), and gives "my devices" for free. `refresh_tokens` keeps only the rotation chain. Alternative: one table with `family_id`, `keep_logged_in` and `session_expires_at` copied into every token row (DB-Q-11).

| Column         | Type                | Null | Default           | Constraint                                                                                | Zod rule (shared) | Notes |
| -------------- | ------------------- | ---- | ----------------- | ----------------------------------------------------------------------------------------- | ----------------- | ----- |
| id             | BIGINT UNSIGNED     | no   | auto              | PK                                                                                        | –                 | BIGINT: one row per login, kept a while after the end. |
| user_id        | INT UNSIGNED        | no   | –                 | `fk_sign_in_sessions_user` → `users.id` ON DELETE CASCADE ON UPDATE RESTRICT              | –                 | CASCADE: a session cannot outlive its account. |
| keep_logged_in | BOOLEAN             | no   | 0                 | –                                                                                         | `z.boolean()` (login body `keepLoggedIn`) | Confirmed (AUTH-BR-20). Decides the cookie: persistent (expires = `expires_at`) or browser-session (no expires). |
| expires_at     | DATETIME            | no   | –                 | `chk_sign_in_sessions_expiry`: `expires_at > created_at`                                  | –                 | Confirmed: absolute end = start + 12 h (unticked) or + 30 days (ticked). Never extended by refreshes. |
| last_used_at   | DATETIME            | no   | CURRENT_TIMESTAMP | –                                                                                         | –                 | Last refresh. |
| ip_address     | VARCHAR(45)         | no   | –                 | –                                                                                         | – (server value)  | IP at sign-in. 45 = longest text form of an IPv6 address. |
| user_agent     | VARCHAR(512)        | yes  | NULL              | –                                                                                         | – (server value)  | Truncated to 512 by the service. |
| revoked_at     | DATETIME            | yes  | NULL              | `chk_sign_in_sessions_revoked`: `(revoked_at IS NULL) = (revoke_reason IS NULL)`          | –                 | Confirmed: logout, reuse, reset, disable, roles removed (AUTH-BR-21/22). |
| revoke_reason  | ENUM('logout','refresh_token_reused','password_reset','password_changed','account_disabled','roles_removed','admin_revoked') | yes | NULL | – | – | Confirmed causes from AUTH-BR-21/22; `admin_revoked` is assumed (for a later "sign out everywhere" in User management). Expiry is not a revocation: it is read from `expires_at`. |
| created_at     | DATETIME            | no   | CURRENT_TIMESTAMP | –                                                                                         | –                 | Sign-in time. |
| updated_at     | DATETIME            | no   | CURRENT_TIMESTAMP | –                                                                                         | –                 |       |

Indexes:

- `idx_sign_in_sessions_user_id_revoked_at (user_id, revoked_at)`: serves the FK and "revoke every active session of this account" (`WHERE user_id = ? AND revoked_at IS NULL`).
- `idx_sign_in_sessions_expires_at (expires_at)`: the purge job.

### refresh_tokens

One refresh token of a sign-in session; every refresh replaces it (confirmed: AUTH-BR-19, AUTH-BR-21). Maps `signRefreshToken()` output `{ token, jti, expiresAt }`: `hashToken(token)` → `token_hash`, `jti` → `jti`, `expiresAt` → `expires_at`. The token itself is never stored.

| Column             | Type               | Null | Default           | Constraint                                                                                           | Zod rule (shared) | Notes |
| ------------------ | ------------------ | ---- | ----------------- | ---------------------------------------------------------------------------------------------------- | ----------------- | ----- |
| id                 | BIGINT UNSIGNED    | no   | auto              | PK                                                                                                   | –                 | BIGINT: one row every 15 minutes of activity per device. |
| sign_in_session_id | BIGINT UNSIGNED    | no   | –                 | `fk_refresh_tokens_sign_in_session` → `sign_in_sessions.id` ON DELETE CASCADE ON UPDATE RESTRICT     | –                 | The token family (chain). CASCADE: purging a session purges its chain. |
| token_hash         | CHAR(64) ascii_bin | no   | –                 | `uq_refresh_tokens_token_hash`                                                                       | –                 | Confirmed: hash only. |
| jti                | CHAR(36) ascii_bin | no   | –                 | `uq_refresh_tokens_jti`                                                                              | –                 | The token's UUID (`crypto.randomUUID()`), not secret on its own; lets logs refer to a token without its hash. |
| expires_at         | DATETIME           | no   | –                 | –                                                                                                    | –                 | Token expiry = the session's `expires_at` (the util must take the expiry as input; see DB-Q-12). |
| used_at            | DATETIME           | yes  | NULL              | –                                                                                                    | –                 | Set when this token is exchanged. A second use of a row with `used_at` set = reuse: revoke the session with `refresh_token_reused` and record an event (AUTH-BR-21). |
| replaced_by_id     | BIGINT UNSIGNED    | yes  | NULL              | `uq_refresh_tokens_replaced_by_id`; `fk_refresh_tokens_replaced_by` → `refresh_tokens.id` ON DELETE SET NULL ON UPDATE RESTRICT | –                 | Confirmed: rotation chain. Unique: a token is replaced at most once. SET NULL: only matters if a single row is deleted; a whole chain goes with its session. |
| created_at         | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                                    | –                 | Issue time. |
| updated_at         | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                                    | –                 |       |

Indexes:

- `uq_refresh_tokens_token_hash (token_hash)`: the refresh and logout lookup (`WHERE token_hash = ?`).
- `uq_refresh_tokens_jti (jti)`: uniqueness; lookup from a decoded token in logs.
- `uq_refresh_tokens_replaced_by_id (replaced_by_id)`: serves the self-FK and keeps the chain linear.
- `idx_refresh_tokens_sign_in_session_id (sign_in_session_id)`: serves the FK and "tokens of this session".

### login_challenges

One two-step attempt: created after the right password for an account that needs two-step, ended by the right code, 3 wrong codes, expiry or a newer login (confirmed: AUTH-BR-12..18). Holds only the **latest** code's hash, so sending a new code makes every older code stop working by construction (AUTH-BR-16).

| Column           | Type               | Null | Default           | Constraint                                                                       | Zod rule (shared) | Notes |
| ---------------- | ------------------ | ---- | ----------------- | -------------------------------------------------------------------------------- | ----------------- | ----- |
| id               | INT UNSIGNED       | no   | auto              | PK                                                                               | –                 | Low volume (admin logins only). Never sent to the browser. |
| user_id          | INT UNSIGNED       | no   | –                 | `fk_login_challenges_user` → `users.id` ON DELETE CASCADE ON UPDATE RESTRICT     | –                 | CASCADE: an attempt is meaningless without its account. |
| token_hash       | CHAR(64) ascii_bin | no   | –                 | `uq_login_challenges_token_hash`                                                 | `challengeToken: z.string().length(L.challengeTokenLength = 64)` (verify and resend bodies) | **Assumed:** the login response returns a random challenge token (32 bytes, hex); verify and resend send it back. Only its hash is stored, so the attempt cannot be guessed or enumerated by id. |
| code_hash        | CHAR(64) ascii_bin | no   | –                 | –                                                                                | the code itself: `z.string().trim().regex(/^\d{6}$/)` | Confirmed: hash only (AUTH-BR-14). **Must be an HMAC-SHA-256 with a server secret** (new env variable, for example `TWO_STEP_CODE_SECRET`), not a plain SHA-256: there are only 1 000 000 codes, so a plain hash is reversed instantly if the table leaks. |
| code_sent_at     | DATETIME           | no   | –                 | –                                                                                | –                 | Last SMS. Resend allowed when `now >= code_sent_at + 30 s` (AUTH-BR-16). |
| code_expires_at  | DATETIME           | no   | –                 | `chk_login_challenges_code_expiry`: `code_expires_at > code_sent_at`             | –                 | `code_sent_at + 5 min` (AUTH-BR-14). |
| wrong_code_count | TINYINT UNSIGNED   | no   | 0                 | `chk_login_challenges_wrong_codes`: `wrong_code_count <= 3`                      | –                 | Confirmed: counted per attempt, not per code; the 3rd wrong code ends the attempt (AUTH-BR-15). |
| resend_count     | TINYINT UNSIGNED   | no   | 0                 | `chk_login_challenges_resends`: `resend_count <= 5`                              | –                 | Confirmed: at most 5 resends per attempt (AUTH-BR-16). |
| keep_logged_in   | BOOLEAN            | no   | 0                 | –                                                                                | `z.boolean()` (from the login body) | Confirmed: the choice made on the login page is carried to the session created after the code. |
| expires_at       | DATETIME           | no   | –                 | `chk_login_challenges_expiry`: `expires_at > created_at`                         | –                 | `created_at + 15 min` (AUTH-BR-17, assumption in the spec). |
| status           | ENUM('pending','passed','failed','expired','superseded') | no | `'pending'` | `chk_login_challenges_ended`: `(status = 'pending') = (ended_at IS NULL)` | – | `passed`: right code (single use); `failed`: 3 wrong codes; `expired`: found expired on use; `superseded`: a newer password login of the same account started a new attempt (**assumed**). Only `pending` rows accept a code. |
| ended_at         | DATETIME           | yes  | NULL              | –                                                                                | –                 |       |
| created_at       | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                | –                 | The password-step time. |
| updated_at       | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                | –                 |       |

Indexes:

- `uq_login_challenges_token_hash (token_hash)`: verify and resend lookup.
- `idx_login_challenges_user_id_status (user_id, status)`: serves the FK and "end the pending attempts of this account" on a new login.
- `idx_login_challenges_expires_at (expires_at)`: the purge job.
- `uq_login_challenges_pending_user_id (pending_user_id)`: at most one pending attempt per account; `pending_user_id` is a VIRTUAL generated column `IF(status = 'pending', user_id, NULL)` (VIRTUAL because MySQL refuses `ON DELETE CASCADE` on the base column of a STORED one).

### password_reset_tokens

One reset link (confirmed: AUTH-BR-24..28).

| Column       | Type                                     | Null | Default           | Constraint                                                                        | Zod rule (shared) | Notes |
| ------------ | ---------------------------------------- | ---- | ----------------- | --------------------------------------------------------------------------------- | ----------------- | ----- |
| id           | INT UNSIGNED                             | no   | auto              | PK                                                                                | –                 |       |
| user_id      | INT UNSIGNED                             | no   | –                 | `fk_password_reset_tokens_user` → `users.id` ON DELETE CASCADE ON UPDATE RESTRICT | –                 | CASCADE: a link is meaningless without its account. |
| purpose      | ENUM('reset','invitation')               | no   | `'reset'`         | `uq_password_reset_tokens_pending_user_id` on the VIRTUAL column `pending_user_id = IF(status = 'pending', user_id, NULL)`: one live link per account; `requested_by_user_id` INT UNSIGNED NULL → `users.id` ON DELETE SET NULL (the inviting admin) | –                 | Confirmed (developer decision 3): `reset` = forgot password (30 min, max 3 per hour); `invitation` = a new account's first password. The invitation lifetime is a setting decided in stage 4 (assumed 72 hours); the 3-per-hour limit applies to `reset` only. |
| token_hash   | CHAR(64) ascii_bin                       | no   | –                 | `uq_password_reset_tokens_token_hash`                                             | `token: z.string().length(L.resetTokenLength = 64).regex(/^[0-9a-f]+$/)` (reset body) | Confirmed: hash only. The token is 32 random bytes (hex) in the link; plain SHA-256 is safe here because the token has 256 bits of entropy. |
| expires_at   | DATETIME                                 | no   | –                 | `chk_password_reset_tokens_expiry`: `expires_at > created_at`                     | –                 | `created_at + 30 min`. |
| status       | ENUM('pending','used','superseded')      | no   | `'pending'`       | `chk_password_reset_tokens_ended`: `(status = 'pending') = (ended_at IS NULL)`    | –                 | `used`: single use; `superseded`: a newer request (or a completed reset) ended it (AUTH-BR-25). Expiry is read from `expires_at`. |
| ended_at     | DATETIME                                 | yes  | NULL              | –                                                                                 | –                 |       |
| requested_ip | VARCHAR(45)                              | no   | –                 | –                                                                                 | – (server value)  | Assumed; helps a security review together with `auth_events`. |
| created_at   | DATETIME                                 | no   | CURRENT_TIMESTAMP | –                                                                                 | –                 | Request time; also the rate-limit clock. |
| updated_at   | DATETIME                                 | no   | CURRENT_TIMESTAMP | –                                                                                 | –                 |       |

Indexes:

- `uq_password_reset_tokens_token_hash (token_hash)`: the reset lookup.
- `idx_password_reset_tokens_user_id_created_at (user_id, created_at)`: serves the FK, "at most 3 requests per hour per account" (`COUNT(*) WHERE user_id = ? AND created_at > now - 1 h`, AUTH-BR-26) and "supersede the pending links of this account". A 4th request in the hour creates no row and sends nothing (an event is still recorded).
- `uq_password_reset_tokens_pending_user_id (pending_user_id)`: at most one live link per account, whatever its purpose (VIRTUAL generated column, as on `login_challenges`).
- `idx_password_reset_tokens_requested_by_user_id (requested_by_user_id)`: serves the FK.
- `idx_password_reset_tokens_expires_at (expires_at)`: the purge job.

Added column (review fixes): `requested_by_user_id` INT UNSIGNED NULL, `fk_password_reset_tokens_requested_by` → `users.id` ON DELETE SET NULL ON UPDATE RESTRICT: the admin who sent an invitation; NULL for a self-service reset.

### auth_events

The security event log (confirmed: AUTH-BR-36). Append-only, high volume, kept 1 year.

| Column     | Type            | Null | Default           | Constraint                                                                       | Zod rule (shared) | Notes |
| ---------- | --------------- | ---- | ----------------- | -------------------------------------------------------------------------------- | ----------------- | ----- |
| id         | BIGINT UNSIGNED | no   | auto              | PK                                                                               | –                 | BIGINT: several events per login, failures and attacks included (order of tens of millions per year at 1 000 schools). |
| event_type | ENUM (below)    | no   | –                 | –                                                                                | `z.enum(AUTH_EVENT_TYPES)` in shared (for a later log viewer filter) |       |
| user_id    | INT UNSIGNED    | yes  | NULL              | `fk_auth_events_user` → `users.id` ON DELETE SET NULL ON UPDATE RESTRICT         | –                 | NULL when the identifier matched no account. SET NULL: the log outlives a deleted account. |
| school_id  | INT UNSIGNED    | yes  | NULL              | `fk_auth_events_school` → `schools.id` ON DELETE RESTRICT ON UPDATE RESTRICT     | –                 | The school of the portal used; NULL on the platform portal. |
| reason     | VARCHAR(40)     | yes  | NULL              | `chk_auth_events_reason_format`: `REGEXP_LIKE(reason, '^[a-z_]+$', 'c')`          | –                 | **Assumed.** A short machine code from a shared constant, for example `too_many_wrong_codes`, `expired`, `resend_limit` on `two_step_attempt_ended`. Never free text, never a secret. |
| ip_address | VARCHAR(45)     | no   | –                 | –                                                                                | – (server value)  |       |
| user_agent | VARCHAR(512)    | yes  | NULL              | –                                                                                | – (server value)  | Truncated to 512. |
| created_at | DATETIME        | no   | CURRENT_TIMESTAMP | –                                                                                | –                 | No `updated_at`: rows are never updated (documented exception to the timestamp convention). |

`event_type` values (each mapped to AUTH-BR-36; **assumed** additions marked):

| Value                          | AUTH-BR-36 item                | Notes |
| ------------------------------ | ------------------------------ | ----- |
| `login_succeeded`              | login success                  | When tokens are issued (after the code for admin roles). |
| `login_failed`                 | login failure                  | Wrong password or unknown identifier. |
| `login_refused_locked`         | (assumed)                      | Attempt during a lock (AUTH-BR-10). |
| `login_refused_disabled`       | login refused (disabled)       |       |
| `login_refused_not_staff`      | login refused (not staff)      | Also a non-super-admin on the platform portal. |
| `login_refused_no_mobile`      | login refused (no mobile)      | AUTH-BR-13. |
| `account_locked`               | account locked                 |       |
| `two_step_code_sent`           | code sent                      | First code. |
| `two_step_code_resent`         | code sent (assumed split)      | Resend. |
| `two_step_code_wrong`          | code wrong                     |       |
| `two_step_passed`              | code passed                    |       |
| `two_step_attempt_ended`       | attempt ended                  | `reason` says why. |
| `logout`                       | logout                         |       |
| `refresh_token_reused`         | refresh token reuse            |       |
| `password_reset_requested`     | reset requested                | Recorded even when no account matches (`user_id` NULL). |
| `password_reset_limited`       | (assumed)                      | 4th request within an hour, not sent. |
| `password_reset_completed`     | reset done                     |       |
| `invitation_sent`              | (developer decision 3)         | First-password link emailed to a new account. |
| `invitation_accepted`          | (developer decision 3)         | First password set through the link. |

New values are appended at the end of the ENUM (an instant ALTER in MySQL 8); later modules (User management) may append, for example, `account_disabled`.

Not stored, on purpose: the typed identifier of a failed login (people sometimes type their password into it), passwords, codes, tokens, hashes (DB-Q-13).

Indexes:

- `idx_auth_events_user_id_created_at (user_id, created_at)`: serves the FK and "security history of this account".
- `idx_auth_events_school_id_created_at (school_id, created_at)`: serves the FK and "events at my school", newest first.
- `idx_auth_events_created_at (created_at)`: the 1-year purge and platform-wide views.

Purge: a daily job deletes rows older than 1 year in batches (`DELETE ... WHERE created_at < ? ORDER BY created_at LIMIT 5000`, repeated). Monthly partitions would make the purge cheaper but MySQL does not allow foreign keys on partitioned tables (DB-Q-14).

## Seed data (approved, seeded by `20261130130001-auth-roles-permissions.cjs`)

Roles (all `is_system = 1`):

| code               | name               | scope    | is_staff_role | requires_two_step | Status    |
| ------------------ | ------------------ | -------- | ------------- | ----------------- | --------- |
| super_admin        | Super admin        | platform | 0             | 1                 | confirmed |
| principal          | Principal          | school   | 1             | 1                 | confirmed |
| school_admin       | School admin       | school   | 1             | 1                 | confirmed |
| office_staff       | Office staff       | school   | 1             | 0                 | confirmed |
| admissions_officer | Admissions officer | school   | 1             | 0                 | confirmed |
| accountant         | Accountant         | school   | 1             | 0                 | confirmed |
| teacher            | Teacher            | school   | 1             | 0                 | confirmed |
| parent             | Parent             | school   | 0             | 0                 | confirmed |
| student            | Student            | school   | 0             | 0                 | confirmed |

Permissions (`<module>.<action>`):

| Code                        | Module    | Meaning                                                                   | Status |
| --------------------------- | --------- | ------------------------------------------------------------------------- | ------ |
| `schools.view`              | schools   | Platform: list and open schools                                           | assumed (platform portal has no design, AUTH-Q-004) |
| `schools.manage`            | schools   | Platform: create schools, edit branding, set active/inactive              | assumed |
| `users.view`                | users     | List and open accounts of own school                                      | assumed (User management module, later) |
| `users.create`              | users     | Create an account                                                         | assumed |
| `users.edit`                | users     | Change name, email, staff ID, mobile                                      | assumed |
| `users.disable`             | users     | Disable and re-enable an account (revokes its sessions)                   | assumed |
| `users.assign_roles`        | users     | Give and remove roles                                                     | assumed |
| `roles.view`                | roles     | See roles and their permissions                                           | assumed (Roles & permissions module, later) |
| `roles.manage`              | roles     | Create and edit custom roles (later)                                      | assumed |
| `students.view`             | students  | List and open students (teachers: own classes only, checked in service)   | confirmed (Figma Students role line) |
| `students.create`           | students  | Register a student (5-step wizard incl. initial class & section, drafts)  | confirmed ("register") |
| `students.edit`             | students  | Edit student details                                                      | confirmed for principal/admins ("everything"); split from create is assumed |
| `students.import`           | students  | Import students from a file                                               | confirmed ("import") |
| `students.manage_documents` | students  | Upload, replace, delete documents; mark originals verified                | confirmed ("documents") |
| `students.allocate_class`   | students  | Change class, section and roll number (allocation history)                | assumed split of "everything" |
| `students.promote`          | students  | Promote or hold back between academic sessions                            | assumed split of "everything" |
| `students.transfer`         | students  | Transfer out, issue TC                                                    | assumed split of "everything" |
| `parents.view`              | parents   | List and open parents incl. contact details (teachers: own classes only)  | confirmed (Figma Parents role line) |
| `parents.create`            | parents   | Add a parent and link to a student                                        | confirmed ("add") |
| `parents.edit`              | parents   | Edit parent details and the guardian link (relationship, primary, pick-up) | confirmed ("edit") |
| `parents.unlink`            | parents   | Unlink a parent from a student                                            | confirmed ("unlink") |
| `parents.invite`            | parents   | Send or resend the parent app invite                                      | assumed (Figma app status "Invite sent") |

Default role → permission matrix (✓ = granted; C = confirmed by a Figma role line or PROJECT.md; A = assumed):

| Permission                  | super_admin | principal | school_admin | office_staff | admissions_officer | accountant | teacher | parent | student |
| --------------------------- | ----------- | --------- | ------------ | ------------ | ------------------ | ---------- | ------- | ------ | ------- |
| `schools.view`              | ✓ A         |           |              |              |                    |            |         |        |         |
| `schools.manage`            | ✓ A         |           |              |              |                    |            |         |        |         |
| `users.view`                |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.create`              |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.edit`                |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.disable`             |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.assign_roles`        |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `roles.view`                |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `roles.manage`              |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `students.view`             |             | ✓ C       | ✓ C          | – A          | ✓ A                | – A        | ✓ C     | – A    | – A     |
| `students.create`           |             | ✓ C       | ✓ C          |              | ✓ C                |            |         |        |         |
| `students.edit`             |             | ✓ C       | ✓ C          |              | – A                |            |         |        |         |
| `students.import`           |             | ✓ C       | ✓ C          |              | ✓ C                |            |         |        |         |
| `students.manage_documents` |             | ✓ C       | ✓ C          |              | ✓ C                |            |         |        |         |
| `students.allocate_class`   |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `students.promote`          |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `students.transfer`         |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `parents.view`              |             | ✓ C       | ✓ C          | – A          | ✓ A                |            | ✓ C     |        |         |
| `parents.create`            |             | ✓ C       | ✓ C          |              | ✓ A                |            |         |        |         |
| `parents.edit`              |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `parents.unlink`            |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `parents.invite`            |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |

Reading notes:

- "Principal, admins: everything" is read as principal and school_admin (C). The super admin has no school and gets no school permissions (A, DB-Q-15).
- Admissions officer: register, import, documents are C. `students.view` is A (they cannot work on a list they cannot see). `parents.view` and `parents.create` are A because the registration wizard's step 2 is Guardians, but the Figma Parents line says only principal and admins add parents: **conflict** (DB-Q-16).
- Teachers: view only, limited to their own classes in the students and parents services (AUTH-BR-35), C.
- Office staff and accountant: Figma lists them only as roles that log in; their modules (office work, Fees) are not designed. No students or parents permission now (A, DB-Q-17).
- Parent and student: no web permissions; their own-record access in the later apps is checked in services (BR-STU-03), not by permissions (A).
- Every school-level permission is also limited to the account's own school by the service (AUTH-BR-35); permissions never cross schools.

## Personal data and retention

| Table.column                                                           | Why it is stored                                             | Retention (proposed) |
| ---------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------- |
| `users.full_name`, `email`, `staff_id`, `mobile`                       | Sign-in identity, SMS code, reset email, screen greeting     | While the account exists. Deleting accounts of people who left is not defined (DB-Q-18). |
| `users.password_hash`                                                  | Password check (bcrypt)                                      | While the account exists; replaced on reset. Never logged or returned. |
| `users.last_login_at`, `locked_until`, `failed_login_count`            | Lockout and account overview                                 | While the account exists. |
| `sign_in_sessions.ip_address`, `user_agent`                            | Device list, security review                                 | Purge 30 days after `expires_at` or `revoked_at` (assumed); its `refresh_tokens` go with it. |
| `refresh_tokens.token_hash`, `jti`                                     | Rotation and reuse detection                                 | With their session (above). |
| `login_challenges.code_hash`, `token_hash`                             | Two-step check                                               | Purge 7 days after `expires_at` (assumed); the outcome stays in `auth_events`. |
| `password_reset_tokens.token_hash`, `requested_ip`                     | Reset link, 3-per-hour limit                                 | Purge 7 days after `expires_at` (assumed; at least 1 hour is needed for the limit). |
| `auth_events.ip_address`, `user_agent`, `user_id`                      | Security log                                                 | 1 year (confirmed, AUTH-BR-36), then deleted by the daily job. |
| `schools.*`                                                            | Branding (public on purpose)                                 | While the school exists. No personal data. |

Never stored anywhere: plain passwords, verification codes, refresh or reset tokens, challenge tokens, or the identifier typed in a failed login. Never written to logs: any of the above, nor full email or mobile (mask them).

## Notes for the migrations and code (after approval)

- Migration order: `schools` → `academic_sessions` → `roles` → `permissions` → `role_permissions` → `users` → `user_roles` → `sign_in_sessions` → `refresh_tokens` → `login_challenges` → `password_reset_tokens` → `auth_events`. Roles and permissions seeders follow; a development seeder adds one synthetic school with a current session and one synthetic account per role.
- Raw DDL needed in the migrations: generated columns (`users.school_key`, `users.scope`, `academic_sessions.current_school_id`, `permissions.module`), every `chk_*`, the ASCII hash columns, and the composite FKs of `user_roles`. Each needs a matching `down`.
- Sequelize models: declare the generated columns as read-only attributes (or leave them out) so inserts never write them.
- `backend/src/utils/jwt.js` and `backend/env.example` (outside the schema, flagged for the build stage): `signRefreshToken` uses the fixed `JWT_REFRESH_EXPIRES_IN=7d`, but sessions last 12 h or 30 days, so it needs an `expiresAt` input; the access token needs `schoolId` for `req.user.schoolId` (AUTH-BR-35). New settings proposed: `AUTH_LOCK_THRESHOLD=5`, `AUTH_LOCK_MINUTES=5`, `TWO_STEP_CODE_SECRET`.
- Decisions to record in `docs/DECISIONS.md` once approved: `school_key` generated column for per-school uniqueness with a NULL school; global system roles now, `school_id` on roles later; `sign_in_sessions` + `refresh_tokens` split; scope-matching composite FK on `user_roles`; `ON UPDATE RESTRICT` everywhere.

## Assumptions and open questions

All DB-Q items below were answered on 2026-11-30: accepted as recommended, with DB-Q-04, 06, 07, 16 and 17 confirmed explicitly (see "Developer decisions"). DB-Q-18 (account retention after a person leaves) stays open for the school's data protection owner; it has no schema impact now. The list is kept for the reasoning:

- **DB-Q-01** Hard delete: may schools or accounts ever be deleted? Recommended: no for schools (`status = 'inactive'`, every FK RESTRICT); accounts are disabled, and the FK rules above only define what happens if an account is deleted for data erasure. No `deleted_at` (soft delete is not a confirmed requirement).
- **DB-Q-02** Is the branding endpoint allowed to return a school whose status is `inactive`? Recommended: no, it answers "school not found" (AUTH-BR-29). No schema impact if accepted.
- **DB-Q-03** Reserved subdomains: which slugs can never be a school? Recommended: `admin`, `www`, `api` in a CHECK now; more can be added by migration.
- **DB-Q-04** Add `schools.code` (for example `GIS`, unique, 2–10 capital letters) now, as the prefix of admission numbers and staff IDs? Recommended: yes, NOT NULL. If no, students add it later as an auth-table change.
- **DB-Q-05** "Exactly one current session": the DB enforces at most one. May a school exist with none (new school)? Recommended: yes; the login page then shows no session label.
- **DB-Q-06** Is a mobile number unique per school among accounts? Recommended: yes (`uq_users_school_key_mobile`), because it becomes the parent app identity later (BR-PAR-03) and avoids SMS codes going to a shared phone. If two staff may share a number, drop the index.
- **DB-Q-07** How does a new staff account get its first password: set by the administrator, or by an emailed set-password link? Recommended: link (reuse `password_reset_tokens`), so `password_hash` stays nullable. If administrators type it, it can be NOT NULL for staff.
- **DB-Q-08** Is the lock length (and threshold) a platform setting (env) or a per-school setting (column on `schools`)? Recommended: env now (`AUTH_LOCK_THRESHOLD`, `AUTH_LOCK_MINUTES`); per-school later by an additive column.
- **DB-Q-09** Roles: global now, `school_id` added later for custom roles (path described under `roles`)? Recommended: yes.
- **DB-Q-10** Must role assignments record who assigned them (`assigned_by_user_id`) and when? Recommended: not now; the later User management module can add it with its own audit needs.
- **DB-Q-11** Accept the added `sign_in_sessions` table, or keep one `refresh_tokens` table with a `family_id`? Recommended: the split.
- **DB-Q-12** Refresh token lifetime: the token expires with its session (12 h or 30 days), replacing `JWT_REFRESH_EXPIRES_IN=7d`? Recommended: yes; the env variable becomes the 30-day value or goes away.
- **DB-Q-13** Store the typed identifier of failed logins with an unknown account (to spot attacks)? Recommended: no (it may contain a mistyped password, and it is personal data); per-IP counts are enough.
- **DB-Q-14** `auth_events` purge: keep FKs and delete in batches, or drop the FKs and partition by month? Recommended: FKs and batch delete now; revisit if the table grows beyond about 50 million rows.
- **DB-Q-15** Does the super admin get any school-level permission (for example to help a school)? Recommended: no; platform permissions only.
- **DB-Q-16** Conflict: the Students registration wizard has a Guardians step and admissions officers register students, but the Figma Parents line says only principal and admins add parents. Recommended: admissions officers get `parents.view` and `parents.create` (adding guardians while registering), not edit or unlink.
- **DB-Q-17** Office staff and accountant: any students or parents permission now (for example `students.view`)? Recommended: none until their modules are designed; then they get permissions by seeder.
- **DB-Q-18** Retention of accounts and their personal data after a person leaves the school (disabled for ever, or erased after N years)? Recommended: ask the school's data protection owner; no schema impact now beyond the FK rules.
, 'c')` | `z.enum(PERMISSION_CODES)` in shared  | The list of codes is a constant in `shared/` so the backend checks and the frontend sidebar use the same strings. 60 = 30 for the module + "." + 29 for the action. |
| module      | VARCHAR(30)  | no   | generated         | `GENERATED ALWAYS AS (SUBSTRING_INDEX(code, '.', 1)) STORED`                                           | –                                     | Groups permissions by module for the Roles screen and the sidebar (AUTH-BR-34). |
| description | VARCHAR(150) | no   | –                 | –                                                                                                      | –                                     | Seeded text. |
| created_at  | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                                      | –                                     |       |
| updated_at  | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                                      | –                                     |       |

Indexes:

- `uq_permissions_code (code)`: lookup by code.
- `idx_permissions_module (module)`: list permissions of one module.

### role_permissions

Which permissions a role has (confirmed: AUTH-BR-33).

| Column        | Type         | Null | Default           | Constraint                                                                            | Zod rule (shared) | Notes |
| ------------- | ------------ | ---- | ----------------- | ------------------------------------------------------------------------------------- | ----------------- | ----- |
| role_id       | INT UNSIGNED | no   | –                 | PK part 1; `fk_role_permissions_role` → `roles.id` ON DELETE CASCADE ON UPDATE RESTRICT | –                 | CASCADE: the link has no meaning without its role. A role in use cannot be deleted anyway (`user_roles` RESTRICT). |
| permission_id | INT UNSIGNED | no   | –                 | PK part 2; `fk_role_permissions_permission` → `permissions.id` ON DELETE CASCADE ON UPDATE RESTRICT | –                 | CASCADE: removing a permission from the catalogue (a migration) removes it from every role. |
| created_at    | DATETIME     | no   | CURRENT_TIMESTAMP | –                                                                                     | –                 | No `updated_at`: a link is inserted or deleted, never updated. |

Indexes:

- `PRIMARY (role_id, permission_id)`: one link per pair; serves "permissions of these roles" when building `req.user.permissions`.
- `idx_role_permissions_permission_id (permission_id)`: serves the FK and "which roles have this permission".

### user_roles

Which roles an account holds (confirmed: AUTH-BR-32, several roles per account at its school).

| Column     | Type                      | Null | Default           | Constraint                                                                                                     | Zod rule (shared) | Notes |
| ---------- | ------------------------- | ---- | ----------------- | -------------------------------------------------------------------------------------------------------------- | ----------------- | ----- |
| user_id    | INT UNSIGNED              | no   | –                 | PK part 1                                                                                                      | –                 |       |
| role_id    | INT UNSIGNED              | no   | –                 | PK part 2                                                                                                      | `z.enum(ROLE_CODES)` (by code, from the later User management screens) |       |
| scope      | ENUM('school','platform') | no   | –                 | `fk_user_roles_user (user_id, scope)` → `users (id, scope)` ON DELETE CASCADE ON UPDATE RESTRICT; `fk_user_roles_role (role_id, scope)` → `roles (id, scope)` ON DELETE RESTRICT ON UPDATE RESTRICT | –                 | **Enforces in the DB that a school account holds only school roles and a super admin only platform roles** (AUTH-BR-01, AUTH-BR-05): one `scope` value must match both parents. The service sets it from the role. CASCADE on the user: role assignments go with a deleted account. RESTRICT on the role: deleting a role in use must fail instead of silently removing access. |
| created_at | DATETIME                  | no   | CURRENT_TIMESTAMP | –                                                                                                              | –                 | No `updated_at` (insert/delete only). Who assigned it is not stored (DB-Q-10). |

Indexes:

- `PRIMARY (user_id, role_id)`: one assignment per pair; serves "roles of this account" at login, refresh and `/me`.
- `idx_user_roles_user_id_scope (user_id, scope)`: required by InnoDB for `fk_user_roles_user`.
- `idx_user_roles_role_id_scope (role_id, scope)`: required for `fk_user_roles_role`; also serves "accounts with this role".

Rules the DB cannot hold (checked in the service): an account with an admin role must have a mobile (AUTH-BR-13); a staff account must have an email (AUTH-BR-28); removing all staff roles revokes every sign-in session (AUTH-BR-22).

### sign_in_sessions (added)

One sign-in session: one login on one device, from the password (or code) step until logout, expiry or revocation (glossary "Sign-in session"; confirmed rules AUTH-BR-20..23).

**Why a separate table** instead of a `family_id` on `refresh_tokens`: keep-logged-in, the absolute end (12 h or 30 days), the revocation and its reason, and the device belong to the session, not to each of its tokens. A session table stores them once, revokes a whole chain with one row update (logout, reuse, reset), and gives "my devices" for free. `refresh_tokens` keeps only the rotation chain. Alternative: one table with `family_id`, `keep_logged_in` and `session_expires_at` copied into every token row (DB-Q-11).

| Column         | Type                | Null | Default           | Constraint                                                                                | Zod rule (shared) | Notes |
| -------------- | ------------------- | ---- | ----------------- | ----------------------------------------------------------------------------------------- | ----------------- | ----- |
| id             | BIGINT UNSIGNED     | no   | auto              | PK                                                                                        | –                 | BIGINT: one row per login, kept a while after the end. |
| user_id        | INT UNSIGNED        | no   | –                 | `fk_sign_in_sessions_user` → `users.id` ON DELETE CASCADE ON UPDATE RESTRICT              | –                 | CASCADE: a session cannot outlive its account. |
| keep_logged_in | BOOLEAN             | no   | 0                 | –                                                                                         | `z.boolean()` (login body `keepLoggedIn`) | Confirmed (AUTH-BR-20). Decides the cookie: persistent (expires = `expires_at`) or browser-session (no expires). |
| expires_at     | DATETIME            | no   | –                 | `chk_sign_in_sessions_expiry`: `expires_at > created_at`                                  | –                 | Confirmed: absolute end = start + 12 h (unticked) or + 30 days (ticked). Never extended by refreshes. |
| last_used_at   | DATETIME            | no   | CURRENT_TIMESTAMP | –                                                                                         | –                 | Last refresh. |
| ip_address     | VARCHAR(45)         | no   | –                 | –                                                                                         | – (server value)  | IP at sign-in. 45 = longest text form of an IPv6 address. |
| user_agent     | VARCHAR(512)        | yes  | NULL              | –                                                                                         | – (server value)  | Truncated to 512 by the service. |
| revoked_at     | DATETIME            | yes  | NULL              | `chk_sign_in_sessions_revoked`: `(revoked_at IS NULL) = (revoke_reason IS NULL)`          | –                 | Confirmed: logout, reuse, reset, disable, roles removed (AUTH-BR-21/22). |
| revoke_reason  | ENUM('logout','refresh_token_reused','password_reset','password_changed','account_disabled','roles_removed','admin_revoked') | yes | NULL | – | – | Confirmed causes from AUTH-BR-21/22; `admin_revoked` is assumed (for a later "sign out everywhere" in User management). Expiry is not a revocation: it is read from `expires_at`. |
| created_at     | DATETIME            | no   | CURRENT_TIMESTAMP | –                                                                                         | –                 | Sign-in time. |
| updated_at     | DATETIME            | no   | CURRENT_TIMESTAMP | –                                                                                         | –                 |       |

Indexes:

- `idx_sign_in_sessions_user_id_revoked_at (user_id, revoked_at)`: serves the FK and "revoke every active session of this account" (`WHERE user_id = ? AND revoked_at IS NULL`).
- `idx_sign_in_sessions_expires_at (expires_at)`: the purge job.

### refresh_tokens

One refresh token of a sign-in session; every refresh replaces it (confirmed: AUTH-BR-19, AUTH-BR-21). Maps `signRefreshToken()` output `{ token, jti, expiresAt }`: `hashToken(token)` → `token_hash`, `jti` → `jti`, `expiresAt` → `expires_at`. The token itself is never stored.

| Column             | Type               | Null | Default           | Constraint                                                                                           | Zod rule (shared) | Notes |
| ------------------ | ------------------ | ---- | ----------------- | ---------------------------------------------------------------------------------------------------- | ----------------- | ----- |
| id                 | BIGINT UNSIGNED    | no   | auto              | PK                                                                                                   | –                 | BIGINT: one row every 15 minutes of activity per device. |
| sign_in_session_id | BIGINT UNSIGNED    | no   | –                 | `fk_refresh_tokens_sign_in_session` → `sign_in_sessions.id` ON DELETE CASCADE ON UPDATE RESTRICT     | –                 | The token family (chain). CASCADE: purging a session purges its chain. |
| token_hash         | CHAR(64) ascii_bin | no   | –                 | `uq_refresh_tokens_token_hash`                                                                       | –                 | Confirmed: hash only. |
| jti                | CHAR(36) ascii_bin | no   | –                 | `uq_refresh_tokens_jti`                                                                              | –                 | The token's UUID (`crypto.randomUUID()`), not secret on its own; lets logs refer to a token without its hash. |
| expires_at         | DATETIME           | no   | –                 | –                                                                                                    | –                 | Token expiry = the session's `expires_at` (the util must take the expiry as input; see DB-Q-12). |
| used_at            | DATETIME           | yes  | NULL              | –                                                                                                    | –                 | Set when this token is exchanged. A second use of a row with `used_at` set = reuse: revoke the session with `refresh_token_reused` and record an event (AUTH-BR-21). |
| replaced_by_id     | BIGINT UNSIGNED    | yes  | NULL              | `uq_refresh_tokens_replaced_by_id`; `fk_refresh_tokens_replaced_by` → `refresh_tokens.id` ON DELETE SET NULL ON UPDATE RESTRICT | –                 | Confirmed: rotation chain. Unique: a token is replaced at most once. SET NULL: only matters if a single row is deleted; a whole chain goes with its session. |
| created_at         | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                                    | –                 | Issue time. |
| updated_at         | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                                    | –                 |       |

Indexes:

- `uq_refresh_tokens_token_hash (token_hash)`: the refresh and logout lookup (`WHERE token_hash = ?`).
- `uq_refresh_tokens_jti (jti)`: uniqueness; lookup from a decoded token in logs.
- `uq_refresh_tokens_replaced_by_id (replaced_by_id)`: serves the self-FK and keeps the chain linear.
- `idx_refresh_tokens_sign_in_session_id (sign_in_session_id)`: serves the FK and "tokens of this session".

### login_challenges

One two-step attempt: created after the right password for an account that needs two-step, ended by the right code, 3 wrong codes, expiry or a newer login (confirmed: AUTH-BR-12..18). Holds only the **latest** code's hash, so sending a new code makes every older code stop working by construction (AUTH-BR-16).

| Column           | Type               | Null | Default           | Constraint                                                                       | Zod rule (shared) | Notes |
| ---------------- | ------------------ | ---- | ----------------- | -------------------------------------------------------------------------------- | ----------------- | ----- |
| id               | INT UNSIGNED       | no   | auto              | PK                                                                               | –                 | Low volume (admin logins only). Never sent to the browser. |
| user_id          | INT UNSIGNED       | no   | –                 | `fk_login_challenges_user` → `users.id` ON DELETE CASCADE ON UPDATE RESTRICT     | –                 | CASCADE: an attempt is meaningless without its account. |
| token_hash       | CHAR(64) ascii_bin | no   | –                 | `uq_login_challenges_token_hash`                                                 | `challengeToken: z.string().length(L.challengeTokenLength = 64)` (verify and resend bodies) | **Assumed:** the login response returns a random challenge token (32 bytes, hex); verify and resend send it back. Only its hash is stored, so the attempt cannot be guessed or enumerated by id. |
| code_hash        | CHAR(64) ascii_bin | no   | –                 | –                                                                                | the code itself: `z.string().trim().regex(/^\d{6}$/)` | Confirmed: hash only (AUTH-BR-14). **Must be an HMAC-SHA-256 with a server secret** (new env variable, for example `TWO_STEP_CODE_SECRET`), not a plain SHA-256: there are only 1 000 000 codes, so a plain hash is reversed instantly if the table leaks. |
| code_sent_at     | DATETIME           | no   | –                 | –                                                                                | –                 | Last SMS. Resend allowed when `now >= code_sent_at + 30 s` (AUTH-BR-16). |
| code_expires_at  | DATETIME           | no   | –                 | `chk_login_challenges_code_expiry`: `code_expires_at > code_sent_at`             | –                 | `code_sent_at + 5 min` (AUTH-BR-14). |
| wrong_code_count | TINYINT UNSIGNED   | no   | 0                 | `chk_login_challenges_wrong_codes`: `wrong_code_count <= 3`                      | –                 | Confirmed: counted per attempt, not per code; the 3rd wrong code ends the attempt (AUTH-BR-15). |
| resend_count     | TINYINT UNSIGNED   | no   | 0                 | `chk_login_challenges_resends`: `resend_count <= 5`                              | –                 | Confirmed: at most 5 resends per attempt (AUTH-BR-16). |
| keep_logged_in   | BOOLEAN            | no   | 0                 | –                                                                                | `z.boolean()` (from the login body) | Confirmed: the choice made on the login page is carried to the session created after the code. |
| expires_at       | DATETIME           | no   | –                 | `chk_login_challenges_expiry`: `expires_at > created_at`                         | –                 | `created_at + 15 min` (AUTH-BR-17, assumption in the spec). |
| status           | ENUM('pending','passed','failed','expired','superseded') | no | `'pending'` | `chk_login_challenges_ended`: `(status = 'pending') = (ended_at IS NULL)` | – | `passed`: right code (single use); `failed`: 3 wrong codes; `expired`: found expired on use; `superseded`: a newer password login of the same account started a new attempt (**assumed**). Only `pending` rows accept a code. |
| ended_at         | DATETIME           | yes  | NULL              | –                                                                                | –                 |       |
| created_at       | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                | –                 | The password-step time. |
| updated_at       | DATETIME           | no   | CURRENT_TIMESTAMP | –                                                                                | –                 |       |

Indexes:

- `uq_login_challenges_token_hash (token_hash)`: verify and resend lookup.
- `idx_login_challenges_user_id_status (user_id, status)`: serves the FK and "end the pending attempts of this account" on a new login.
- `idx_login_challenges_expires_at (expires_at)`: the purge job.
- `uq_login_challenges_pending_user_id (pending_user_id)`: at most one pending attempt per account; `pending_user_id` is a VIRTUAL generated column `IF(status = 'pending', user_id, NULL)` (VIRTUAL because MySQL refuses `ON DELETE CASCADE` on the base column of a STORED one).

### password_reset_tokens

One reset link (confirmed: AUTH-BR-24..28).

| Column       | Type                                     | Null | Default           | Constraint                                                                        | Zod rule (shared) | Notes |
| ------------ | ---------------------------------------- | ---- | ----------------- | --------------------------------------------------------------------------------- | ----------------- | ----- |
| id           | INT UNSIGNED                             | no   | auto              | PK                                                                                | –                 |       |
| user_id      | INT UNSIGNED                             | no   | –                 | `fk_password_reset_tokens_user` → `users.id` ON DELETE CASCADE ON UPDATE RESTRICT | –                 | CASCADE: a link is meaningless without its account. |
| purpose      | ENUM('reset','invitation')               | no   | `'reset'`         | `uq_password_reset_tokens_pending_user_id` on the VIRTUAL column `pending_user_id = IF(status = 'pending', user_id, NULL)`: one live link per account; `requested_by_user_id` INT UNSIGNED NULL → `users.id` ON DELETE SET NULL (the inviting admin) | –                 | Confirmed (developer decision 3): `reset` = forgot password (30 min, max 3 per hour); `invitation` = a new account's first password. The invitation lifetime is a setting decided in stage 4 (assumed 72 hours); the 3-per-hour limit applies to `reset` only. |
| token_hash   | CHAR(64) ascii_bin                       | no   | –                 | `uq_password_reset_tokens_token_hash`                                             | `token: z.string().length(L.resetTokenLength = 64).regex(/^[0-9a-f]+$/)` (reset body) | Confirmed: hash only. The token is 32 random bytes (hex) in the link; plain SHA-256 is safe here because the token has 256 bits of entropy. |
| expires_at   | DATETIME                                 | no   | –                 | `chk_password_reset_tokens_expiry`: `expires_at > created_at`                     | –                 | `created_at + 30 min`. |
| status       | ENUM('pending','used','superseded')      | no   | `'pending'`       | `chk_password_reset_tokens_ended`: `(status = 'pending') = (ended_at IS NULL)`    | –                 | `used`: single use; `superseded`: a newer request (or a completed reset) ended it (AUTH-BR-25). Expiry is read from `expires_at`. |
| ended_at     | DATETIME                                 | yes  | NULL              | –                                                                                 | –                 |       |
| requested_ip | VARCHAR(45)                              | no   | –                 | –                                                                                 | – (server value)  | Assumed; helps a security review together with `auth_events`. |
| created_at   | DATETIME                                 | no   | CURRENT_TIMESTAMP | –                                                                                 | –                 | Request time; also the rate-limit clock. |
| updated_at   | DATETIME                                 | no   | CURRENT_TIMESTAMP | –                                                                                 | –                 |       |

Indexes:

- `uq_password_reset_tokens_token_hash (token_hash)`: the reset lookup.
- `idx_password_reset_tokens_user_id_created_at (user_id, created_at)`: serves the FK, "at most 3 requests per hour per account" (`COUNT(*) WHERE user_id = ? AND created_at > now - 1 h`, AUTH-BR-26) and "supersede the pending links of this account". A 4th request in the hour creates no row and sends nothing (an event is still recorded).
- `uq_password_reset_tokens_pending_user_id (pending_user_id)`: at most one live link per account, whatever its purpose (VIRTUAL generated column, as on `login_challenges`).
- `idx_password_reset_tokens_requested_by_user_id (requested_by_user_id)`: serves the FK.
- `idx_password_reset_tokens_expires_at (expires_at)`: the purge job.

Added column (review fixes): `requested_by_user_id` INT UNSIGNED NULL, `fk_password_reset_tokens_requested_by` → `users.id` ON DELETE SET NULL ON UPDATE RESTRICT: the admin who sent an invitation; NULL for a self-service reset.

### auth_events

The security event log (confirmed: AUTH-BR-36). Append-only, high volume, kept 1 year.

| Column     | Type            | Null | Default           | Constraint                                                                       | Zod rule (shared) | Notes |
| ---------- | --------------- | ---- | ----------------- | -------------------------------------------------------------------------------- | ----------------- | ----- |
| id         | BIGINT UNSIGNED | no   | auto              | PK                                                                               | –                 | BIGINT: several events per login, failures and attacks included (order of tens of millions per year at 1 000 schools). |
| event_type | ENUM (below)    | no   | –                 | –                                                                                | `z.enum(AUTH_EVENT_TYPES)` in shared (for a later log viewer filter) |       |
| user_id    | INT UNSIGNED    | yes  | NULL              | `fk_auth_events_user` → `users.id` ON DELETE SET NULL ON UPDATE RESTRICT         | –                 | NULL when the identifier matched no account. SET NULL: the log outlives a deleted account. |
| school_id  | INT UNSIGNED    | yes  | NULL              | `fk_auth_events_school` → `schools.id` ON DELETE RESTRICT ON UPDATE RESTRICT     | –                 | The school of the portal used; NULL on the platform portal. |
| reason     | VARCHAR(40)     | yes  | NULL              | `chk_auth_events_reason_format`: `REGEXP_LIKE(reason, '^[a-z_]+$', 'c')`          | –                 | **Assumed.** A short machine code from a shared constant, for example `too_many_wrong_codes`, `expired`, `resend_limit` on `two_step_attempt_ended`. Never free text, never a secret. |
| ip_address | VARCHAR(45)     | no   | –                 | –                                                                                | – (server value)  |       |
| user_agent | VARCHAR(512)    | yes  | NULL              | –                                                                                | – (server value)  | Truncated to 512. |
| created_at | DATETIME        | no   | CURRENT_TIMESTAMP | –                                                                                | –                 | No `updated_at`: rows are never updated (documented exception to the timestamp convention). |

`event_type` values (each mapped to AUTH-BR-36; **assumed** additions marked):

| Value                          | AUTH-BR-36 item                | Notes |
| ------------------------------ | ------------------------------ | ----- |
| `login_succeeded`              | login success                  | When tokens are issued (after the code for admin roles). |
| `login_failed`                 | login failure                  | Wrong password or unknown identifier. |
| `login_refused_locked`         | (assumed)                      | Attempt during a lock (AUTH-BR-10). |
| `login_refused_disabled`       | login refused (disabled)       |       |
| `login_refused_not_staff`      | login refused (not staff)      | Also a non-super-admin on the platform portal. |
| `login_refused_no_mobile`      | login refused (no mobile)      | AUTH-BR-13. |
| `account_locked`               | account locked                 |       |
| `two_step_code_sent`           | code sent                      | First code. |
| `two_step_code_resent`         | code sent (assumed split)      | Resend. |
| `two_step_code_wrong`          | code wrong                     |       |
| `two_step_passed`              | code passed                    |       |
| `two_step_attempt_ended`       | attempt ended                  | `reason` says why. |
| `logout`                       | logout                         |       |
| `refresh_token_reused`         | refresh token reuse            |       |
| `password_reset_requested`     | reset requested                | Recorded even when no account matches (`user_id` NULL). |
| `password_reset_limited`       | (assumed)                      | 4th request within an hour, not sent. |
| `password_reset_completed`     | reset done                     |       |
| `invitation_sent`              | (developer decision 3)         | First-password link emailed to a new account. |
| `invitation_accepted`          | (developer decision 3)         | First password set through the link. |

New values are appended at the end of the ENUM (an instant ALTER in MySQL 8); later modules (User management) may append, for example, `account_disabled`.

Not stored, on purpose: the typed identifier of a failed login (people sometimes type their password into it), passwords, codes, tokens, hashes (DB-Q-13).

Indexes:

- `idx_auth_events_user_id_created_at (user_id, created_at)`: serves the FK and "security history of this account".
- `idx_auth_events_school_id_created_at (school_id, created_at)`: serves the FK and "events at my school", newest first.
- `idx_auth_events_created_at (created_at)`: the 1-year purge and platform-wide views.

Purge: a daily job deletes rows older than 1 year in batches (`DELETE ... WHERE created_at < ? ORDER BY created_at LIMIT 5000`, repeated). Monthly partitions would make the purge cheaper but MySQL does not allow foreign keys on partitioned tables (DB-Q-14).

## Seed data (approved, seeded by `20261130130001-auth-roles-permissions.cjs`)

Roles (all `is_system = 1`):

| code               | name               | scope    | is_staff_role | requires_two_step | Status    |
| ------------------ | ------------------ | -------- | ------------- | ----------------- | --------- |
| super_admin        | Super admin        | platform | 0             | 1                 | confirmed |
| principal          | Principal          | school   | 1             | 1                 | confirmed |
| school_admin       | School admin       | school   | 1             | 1                 | confirmed |
| office_staff       | Office staff       | school   | 1             | 0                 | confirmed |
| admissions_officer | Admissions officer | school   | 1             | 0                 | confirmed |
| accountant         | Accountant         | school   | 1             | 0                 | confirmed |
| teacher            | Teacher            | school   | 1             | 0                 | confirmed |
| parent             | Parent             | school   | 0             | 0                 | confirmed |
| student            | Student            | school   | 0             | 0                 | confirmed |

Permissions (`<module>.<action>`):

| Code                        | Module    | Meaning                                                                   | Status |
| --------------------------- | --------- | ------------------------------------------------------------------------- | ------ |
| `schools.view`              | schools   | Platform: list and open schools                                           | assumed (platform portal has no design, AUTH-Q-004) |
| `schools.manage`            | schools   | Platform: create schools, edit branding, set active/inactive              | assumed |
| `users.view`                | users     | List and open accounts of own school                                      | assumed (User management module, later) |
| `users.create`              | users     | Create an account                                                         | assumed |
| `users.edit`                | users     | Change name, email, staff ID, mobile                                      | assumed |
| `users.disable`             | users     | Disable and re-enable an account (revokes its sessions)                   | assumed |
| `users.assign_roles`        | users     | Give and remove roles                                                     | assumed |
| `roles.view`                | roles     | See roles and their permissions                                           | assumed (Roles & permissions module, later) |
| `roles.manage`              | roles     | Create and edit custom roles (later)                                      | assumed |
| `students.view`             | students  | List and open students (teachers: own classes only, checked in service)   | confirmed (Figma Students role line) |
| `students.create`           | students  | Register a student (5-step wizard incl. initial class & section, drafts)  | confirmed ("register") |
| `students.edit`             | students  | Edit student details                                                      | confirmed for principal/admins ("everything"); split from create is assumed |
| `students.import`           | students  | Import students from a file                                               | confirmed ("import") |
| `students.manage_documents` | students  | Upload, replace, delete documents; mark originals verified                | confirmed ("documents") |
| `students.allocate_class`   | students  | Change class, section and roll number (allocation history)                | assumed split of "everything" |
| `students.promote`          | students  | Promote or hold back between academic sessions                            | assumed split of "everything" |
| `students.transfer`         | students  | Transfer out, issue TC                                                    | assumed split of "everything" |
| `parents.view`              | parents   | List and open parents incl. contact details (teachers: own classes only)  | confirmed (Figma Parents role line) |
| `parents.create`            | parents   | Add a parent and link to a student                                        | confirmed ("add") |
| `parents.edit`              | parents   | Edit parent details and the guardian link (relationship, primary, pick-up) | confirmed ("edit") |
| `parents.unlink`            | parents   | Unlink a parent from a student                                            | confirmed ("unlink") |
| `parents.invite`            | parents   | Send or resend the parent app invite                                      | assumed (Figma app status "Invite sent") |

Default role → permission matrix (✓ = granted; C = confirmed by a Figma role line or PROJECT.md; A = assumed):

| Permission                  | super_admin | principal | school_admin | office_staff | admissions_officer | accountant | teacher | parent | student |
| --------------------------- | ----------- | --------- | ------------ | ------------ | ------------------ | ---------- | ------- | ------ | ------- |
| `schools.view`              | ✓ A         |           |              |              |                    |            |         |        |         |
| `schools.manage`            | ✓ A         |           |              |              |                    |            |         |        |         |
| `users.view`                |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.create`              |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.edit`                |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.disable`             |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `users.assign_roles`        |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `roles.view`                |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `roles.manage`              |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |
| `students.view`             |             | ✓ C       | ✓ C          | – A          | ✓ A                | – A        | ✓ C     | – A    | – A     |
| `students.create`           |             | ✓ C       | ✓ C          |              | ✓ C                |            |         |        |         |
| `students.edit`             |             | ✓ C       | ✓ C          |              | – A                |            |         |        |         |
| `students.import`           |             | ✓ C       | ✓ C          |              | ✓ C                |            |         |        |         |
| `students.manage_documents` |             | ✓ C       | ✓ C          |              | ✓ C                |            |         |        |         |
| `students.allocate_class`   |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `students.promote`          |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `students.transfer`         |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `parents.view`              |             | ✓ C       | ✓ C          | – A          | ✓ A                |            | ✓ C     |        |         |
| `parents.create`            |             | ✓ C       | ✓ C          |              | ✓ A                |            |         |        |         |
| `parents.edit`              |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `parents.unlink`            |             | ✓ C       | ✓ C          |              |                    |            |         |        |         |
| `parents.invite`            |             | ✓ A       | ✓ A          |              |                    |            |         |        |         |

Reading notes:

- "Principal, admins: everything" is read as principal and school_admin (C). The super admin has no school and gets no school permissions (A, DB-Q-15).
- Admissions officer: register, import, documents are C. `students.view` is A (they cannot work on a list they cannot see). `parents.view` and `parents.create` are A because the registration wizard's step 2 is Guardians, but the Figma Parents line says only principal and admins add parents: **conflict** (DB-Q-16).
- Teachers: view only, limited to their own classes in the students and parents services (AUTH-BR-35), C.
- Office staff and accountant: Figma lists them only as roles that log in; their modules (office work, Fees) are not designed. No students or parents permission now (A, DB-Q-17).
- Parent and student: no web permissions; their own-record access in the later apps is checked in services (BR-STU-03), not by permissions (A).
- Every school-level permission is also limited to the account's own school by the service (AUTH-BR-35); permissions never cross schools.

## Personal data and retention

| Table.column                                                           | Why it is stored                                             | Retention (proposed) |
| ---------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------- |
| `users.full_name`, `email`, `staff_id`, `mobile`                       | Sign-in identity, SMS code, reset email, screen greeting     | While the account exists. Deleting accounts of people who left is not defined (DB-Q-18). |
| `users.password_hash`                                                  | Password check (bcrypt)                                      | While the account exists; replaced on reset. Never logged or returned. |
| `users.last_login_at`, `locked_until`, `failed_login_count`            | Lockout and account overview                                 | While the account exists. |
| `sign_in_sessions.ip_address`, `user_agent`                            | Device list, security review                                 | Purge 30 days after `expires_at` or `revoked_at` (assumed); its `refresh_tokens` go with it. |
| `refresh_tokens.token_hash`, `jti`                                     | Rotation and reuse detection                                 | With their session (above). |
| `login_challenges.code_hash`, `token_hash`                             | Two-step check                                               | Purge 7 days after `expires_at` (assumed); the outcome stays in `auth_events`. |
| `password_reset_tokens.token_hash`, `requested_ip`                     | Reset link, 3-per-hour limit                                 | Purge 7 days after `expires_at` (assumed; at least 1 hour is needed for the limit). |
| `auth_events.ip_address`, `user_agent`, `user_id`                      | Security log                                                 | 1 year (confirmed, AUTH-BR-36), then deleted by the daily job. |
| `schools.*`                                                            | Branding (public on purpose)                                 | While the school exists. No personal data. |

Never stored anywhere: plain passwords, verification codes, refresh or reset tokens, challenge tokens, or the identifier typed in a failed login. Never written to logs: any of the above, nor full email or mobile (mask them).

## Notes for the migrations and code (after approval)

- Migration order: `schools` → `academic_sessions` → `roles` → `permissions` → `role_permissions` → `users` → `user_roles` → `sign_in_sessions` → `refresh_tokens` → `login_challenges` → `password_reset_tokens` → `auth_events`. Roles and permissions seeders follow; a development seeder adds one synthetic school with a current session and one synthetic account per role.
- Raw DDL needed in the migrations: generated columns (`users.school_key`, `users.scope`, `academic_sessions.current_school_id`, `permissions.module`), every `chk_*`, the ASCII hash columns, and the composite FKs of `user_roles`. Each needs a matching `down`.
- Sequelize models: declare the generated columns as read-only attributes (or leave them out) so inserts never write them.
- `backend/src/utils/jwt.js` and `backend/env.example` (outside the schema, flagged for the build stage): `signRefreshToken` uses the fixed `JWT_REFRESH_EXPIRES_IN=7d`, but sessions last 12 h or 30 days, so it needs an `expiresAt` input; the access token needs `schoolId` for `req.user.schoolId` (AUTH-BR-35). New settings proposed: `AUTH_LOCK_THRESHOLD=5`, `AUTH_LOCK_MINUTES=5`, `TWO_STEP_CODE_SECRET`.
- Decisions to record in `docs/DECISIONS.md` once approved: `school_key` generated column for per-school uniqueness with a NULL school; global system roles now, `school_id` on roles later; `sign_in_sessions` + `refresh_tokens` split; scope-matching composite FK on `user_roles`; `ON UPDATE RESTRICT` everywhere.

## Assumptions and open questions

All DB-Q items below were answered on 2026-11-30: accepted as recommended, with DB-Q-04, 06, 07, 16 and 17 confirmed explicitly (see "Developer decisions"). DB-Q-18 (account retention after a person leaves) stays open for the school's data protection owner; it has no schema impact now. The list is kept for the reasoning:

- **DB-Q-01** Hard delete: may schools or accounts ever be deleted? Recommended: no for schools (`status = 'inactive'`, every FK RESTRICT); accounts are disabled, and the FK rules above only define what happens if an account is deleted for data erasure. No `deleted_at` (soft delete is not a confirmed requirement).
- **DB-Q-02** Is the branding endpoint allowed to return a school whose status is `inactive`? Recommended: no, it answers "school not found" (AUTH-BR-29). No schema impact if accepted.
- **DB-Q-03** Reserved subdomains: which slugs can never be a school? Recommended: `admin`, `www`, `api` in a CHECK now; more can be added by migration.
- **DB-Q-04** Add `schools.code` (for example `GIS`, unique, 2–10 capital letters) now, as the prefix of admission numbers and staff IDs? Recommended: yes, NOT NULL. If no, students add it later as an auth-table change.
- **DB-Q-05** "Exactly one current session": the DB enforces at most one. May a school exist with none (new school)? Recommended: yes; the login page then shows no session label.
- **DB-Q-06** Is a mobile number unique per school among accounts? Recommended: yes (`uq_users_school_key_mobile`), because it becomes the parent app identity later (BR-PAR-03) and avoids SMS codes going to a shared phone. If two staff may share a number, drop the index.
- **DB-Q-07** How does a new staff account get its first password: set by the administrator, or by an emailed set-password link? Recommended: link (reuse `password_reset_tokens`), so `password_hash` stays nullable. If administrators type it, it can be NOT NULL for staff.
- **DB-Q-08** Is the lock length (and threshold) a platform setting (env) or a per-school setting (column on `schools`)? Recommended: env now (`AUTH_LOCK_THRESHOLD`, `AUTH_LOCK_MINUTES`); per-school later by an additive column.
- **DB-Q-09** Roles: global now, `school_id` added later for custom roles (path described under `roles`)? Recommended: yes.
- **DB-Q-10** Must role assignments record who assigned them (`assigned_by_user_id`) and when? Recommended: not now; the later User management module can add it with its own audit needs.
- **DB-Q-11** Accept the added `sign_in_sessions` table, or keep one `refresh_tokens` table with a `family_id`? Recommended: the split.
- **DB-Q-12** Refresh token lifetime: the token expires with its session (12 h or 30 days), replacing `JWT_REFRESH_EXPIRES_IN=7d`? Recommended: yes; the env variable becomes the 30-day value or goes away.
- **DB-Q-13** Store the typed identifier of failed logins with an unknown account (to spot attacks)? Recommended: no (it may contain a mistyped password, and it is personal data); per-IP counts are enough.
- **DB-Q-14** `auth_events` purge: keep FKs and delete in batches, or drop the FKs and partition by month? Recommended: FKs and batch delete now; revisit if the table grows beyond about 50 million rows.
- **DB-Q-15** Does the super admin get any school-level permission (for example to help a school)? Recommended: no; platform permissions only.
- **DB-Q-16** Conflict: the Students registration wizard has a Guardians step and admissions officers register students, but the Figma Parents line says only principal and admins add parents. Recommended: admissions officers get `parents.view` and `parents.create` (adding guardians while registering), not edit or unlink.
- **DB-Q-17** Office staff and accountant: any students or parents permission now (for example `students.view`)? Recommended: none until their modules are designed; then they get permissions by seeder.
- **DB-Q-18** Retention of accounts and their personal data after a person leaves the school (disabled for ever, or erased after N years)? Recommended: ask the school's data protection owner; no schema impact now beyond the FK rules.
