# Architecture and Product Decisions

Use one entry per meaningful decision that changes more than one module. Decisions inside one module go in `docs/execution/<module>/decisions/`.

## DEC-NNN: [Decision title]

- Status: Proposed | Accepted | Superseded by DEC-NNN
- Date: YYYY-MM-DD
- Context: [Why this needs deciding]
- Decision: [What we do]
- Alternatives considered: [Option (why not)]
- Consequences/trade-offs: [What this costs or makes harder]

## DEC-001: Project stack

- Status: Accepted
- Date: 2026-11-30
- Context: The stack must be fixed before the foundation (SETUP.md step 2b) so every rule, skill and module uses the same tools.
- Decision: The default stack in `CLAUDE.md`, confirmed by the developer without changes. JavaScript (ESM) everywhere, npm workspaces `shared/`, `backend/`, `frontend/`, `e2e/`. Backend: Node.js 24 + Express 5, MySQL 8 (8.0.16+, target 8.4 LTS) with Sequelize, mysql2 and sequelize-cli; all backend code (routes, controllers, services, models, migrations, seeders) under `backend/src/`. Auth: JWT access token (Bearer header) + refresh token (httpOnly cookie, rotated, stored hashed, reuse detection), bcryptjs, roles and permissions via `authenticate`/`authorize`. Frontend: React + Vite, Redux Toolkit + RTK Query, React Router, react-hook-form, plain CSS with tokens from Figma. Validation: Zod in `@real-estate/shared`. Tests: Jest (+ supertest, React Testing Library, MSW), Playwright.
- Alternatives considered: TypeScript (not wanted); Tailwind or MUI (harder to match Figma exactly); Axios + thunks instead of RTK Query (more hand-written code, no built-in refresh-on-401); access token only (no safe persistent login or revocation).
- Consequences/trade-offs: No compile-time types, so validation at boundaries and tests carry that weight. Migrations are `.cjs` because the backend package is ESM.
- Changed by DEC-005 (2026-12-01): validation uses Joi instead of Zod.

## DEC-002: Many schools on one platform, found by subdomain

- Status: Accepted
- Date: 2026-11-30
- Context: Figma implies a platform (BR-LOG-02: mobile apps start with school selection; BR-LOG-03: a super admin). The tenancy model touches every table of every module and is very costly to add later.
- Decision: One database, shared tables, a `schools` table, and a `school_id` foreign key on every school-owned record (accounts, students, parents, academic sessions, ...). The web app resolves the school from the request's subdomain (`<slug>.<domain>`); in development a configured default school slug is used. Uniqueness rules (email, staff ID, admission number, parent mobile) are per school. The super admin has no school and signs in on a separate platform portal (`admin.<domain>`), where email is unique across the platform.
- Alternatives considered: one deployment per school (simple data, but every school needs its own install and the mobile school selection breaks); a database per school (strong isolation, but migrations and cross-school operations multiply); URL path per school (`/s/<slug>`; workable, but weaker branding and cookies shared across schools).
- Consequences/trade-offs: Every query of school-owned data must filter by the signed-in account's school; services take the school from the authenticated account, never from the request body. Refresh cookies are scoped to the school's host. Local development needs a default school or `*.localhost` hosts.

## DEC-003: One account table for every sign-in identity

- Status: Accepted
- Date: 2026-11-30
- Context: Staff sign in now; parents (BR-PAR-03, mobile app) and students (BR-STU-03) will sign in later. Each needs the same tokens, roles, lockout and security log.
- Decision: The auth module's `users` table holds every account (staff, super admin, later parents and students) with its roles. Domain records (`parents`, `students`, later staff profiles) live in their own modules and point to an account through an optional, unique `user_id`, set only when that person gets access.
- Alternatives considered: separate tables per kind of person with their own credentials (duplicated auth logic, and a person who is both staff and parent needs two logins).
- Consequences/trade-offs: Auth never depends on students or parents; those modules depend on auth. Login rules per kind of person (web portal for staff only) are enforced by role, not by table.

## DEC-004: How the auth schema enforces its rules in MySQL

- Status: Accepted
- Date: 2026-11-30
- Context: Auth is the foundation every module builds on, and several of its rules cut across tenancy (DEC-002): per-school uniqueness that must also hold for super admins (no school), "one current academic session per school", and "a super admin never holds a school role". Application checks alone can be bypassed by a bug or a seeder.
- Decision: The database enforces them. (1) Stored generated columns: `users.school_key = IFNULL(school_id, 0)` backs every per-school unique key (email, staff ID, mobile), and `academic_sessions.current_school_id` with a UNIQUE index allows one current session per school. (2) `users.scope` and `roles.scope` with composite FKs from `user_roles (user_id, scope)` and `(role_id, scope)`, so mismatched roles are refused by MySQL (supported and tested on MySQL 8.0.45). (3) CHECK constraints for formats (slug, codes, lower-case email, upper-case staff ID, +91 mobile) and for paired state columns (status with ended_at, revoked_at with reason). (4) `ON UPDATE RESTRICT` on every FK, schools never deleted (RESTRICT), auth artefacts cascade with their account, security events outlive it (SET NULL). (5) Refresh tokens hang off a `sign_in_sessions` row (one per device login) instead of a `family_id`. (6) Roles are global system rows now; per-school custom roles later add a nullable `school_id` additively. (7) The schema is one baseline migration (`20261130120000-create-auth-schema.cjs`) written with the standard QueryInterface API: `createTable` with Sequelize types, `addIndex`, and `addConstraint` for foreign keys (including the composite ones) and CHECK constraints. Only generated columns and triggers, which have no QueryInterface method, use `queryInterface.sequelize.query` in two marked helpers. `down` drops the triggers, then the tables in reverse order.
- Alternatives considered: enforcing scope and uniqueness only in services (simpler DDL, but not protected against bugs, seeders or manual SQL); a `family_id` column copied into every refresh token (duplicates session data); per-school roles from day one (not needed yet).
- Addendum (2026-12-01): the 12 per-table migrations were merged into the single baseline migration above at the developer's request, before they had run anywhere but the `_test` database. From now on every schema change is a new migration; this file is never edited once it has run on a shared database.
- Consequences/trade-offs: Requires MySQL 8.0.16+ (already DEC-001). Sequelize models must not declare the generated columns (`school_key`, `scope` on users, `current_school_id`, `module`, `pending_user_id` on `login_challenges` and `password_reset_tokens`), or inserts fail. Constraint names appear in MySQL errors, so services map them to shared messages. Changing a format (for example other countries' mobiles) needs a migration that replaces the CHECK.
- Addendum (2026-12-01, after `/db-design-review auth`): a trigger `trg_users_school_id_immutable` keeps every account in its school; "one pending two-step attempt / one live emailed link per account" uses VIRTUAL generated columns with UNIQUE indexes (MySQL refuses `ON DELETE CASCADE` on a column that feeds a STORED generated column); logins are looked up through `User.findByIdentifier` on `school_key` so the unique indexes are used; synthetic sample data is seeded only on explicit opt-in (`db:seed:sample`).
- Addendum (2026-12-01, second review by the db-architect and the qa-reviewer, approved by the developer; the baseline was edited in place because it had run only on local development and test databases): strict school isolation is now enforced by 9 triggers, not only on `users`. BEFORE UPDATE: `users.school_id`, `academic_sessions.school_id`, `sign_in_sessions.user_id`, `refresh_tokens.sign_in_session_id`, `login_challenges.user_id` and `password_reset_tokens.user_id` / `requested_by_user_id` never change, and `auth_events` is append-only. BEFORE INSERT: an invitation's `requested_by_user_id` is an account of the invited account's school or a super admin, and an event's `school_id` equals its account's school. MySQL does not fire triggers for foreign key actions, so the `ON DELETE CASCADE` / `SET NULL` rules still work (tested). A composite FK was rejected for these two cross-checks because `ON DELETE SET NULL` would also clear `school_id`. `up()` now drops the tables it created if a later step fails (MySQL DDL is not transactional) and refuses a table that already exists; `down()` drops the triggers explicitly.

## DEC-005: Joi replaces Zod for validation

- Status: Accepted
- Date: 2026-12-01
- Context: The developer chose Joi instead of Zod for all validation (an explicit stack change, before any auth schema was written). The rules that do not depend on the library stay: one schema and one message per rule, written once in `shared/`, and the same text in the API response, the form and on screen.
- Decision: `joi` (18) is a dependency of `@real-estate/shared` only. `shared/src/validation/joi.js` re-exports the one `Joi` instance (Joi refuses to combine schemas built by two different Joi copies), `VALIDATION_OPTIONS` (`abortEarly: false` so every field is reported at once, `convert: true` for query strings and form inputs, unknown keys refused and never stripped, labels not quoted), `joiErrorToFields` (Joi error to `{ 'dotted.path': [message] }`, unknown keys get `commonMessages.unknownField`) and `validateWith`. The backend `validate` middleware calls `validateWith`, so the 422 shape is unchanged; forms use `joiResolver(schema, VALIDATION_OPTIONS)` from `@hookform/resolvers/joi`; the backend env config is validated with the same `Joi`. Every Joi error code a rule can produce maps to a shared message with `.messages({...})`, so Joi's default English text never reaches a user. `zod` is removed from `shared`, `backend` and `frontend`.
- Alternatives considered: keep Zod (the default of DEC-001; the developer prefers Joi); Joi in the backend only with another library in the forms (two rule sets, which breaks the parity rule).
- Consequences/trade-offs: Joi has no TypeScript-style type inference (not needed: the project is JavaScript). Joi is larger in the browser bundle than Zod; the frontend bundle already exceeded Vite's 500 kB warning before the change, so code splitting is a later follow-up. Empty strings for number fields now fail the type rule (`number.base`, the "must be a whole number" message) instead of the minimum rule. The planned rules in `docs/modules/auth/db.md` were written in Zod notation before this decision; stage 4 implements them in Joi with the same limits, formats and messages. `zod` stays in `node_modules` only as a dependency of other packages (`@hookform/resolvers`, `eslint-plugin-react-hooks`); no project code imports it.

## DEC-006: The students module creates the grades, sections and parents tables

- Status: Accepted (developer, 2026-12-03)
- Date: 2026-12-03
- Context: Registering a student writes a class placement and at least one guardian, but the Classes & sections and Parents modules come later. Figma also uses "class" for "Grade 7 B", while the planned `classes` table held only the grade.
- Decision: The students module creates `grades`, `sections`, `student_enrolments`, `parents` and `student_guardians`. Grades and sections get read-only endpoints and sample data there. The later modules add the screens and their own columns through new migrations. The table for year levels is `grades`, and "class" always means grade plus section. Classes & sections is the next module, and a real school cannot go live without it.
- Alternatives considered: building Classes & sections first (a complete setup path, but delays students); storing guardians and class as plain text on the student (would have to be migrated later and breaks siblings).
- Consequences/trade-offs: Until Classes & sections is done, grades and sections exist only as sample data in development and test. Later modules extend tables they did not create and never edit the students migration.

## DEC-007: Students database: dates instead of a status, seats as unique roll numbers, school in every key

- Status: Accepted (developer, 2026-12-03)
- Date: 2026-12-03
- Context: Students change class, leave and start on dates that are often in the future. Several people work in the same school at the same moment. A seat, an admission number or a child of another school must never be wrong, even if the code has a mistake. Details are in `docs/modules/students/db.md`.
- Decision:
  - **No status column and no nightly job.** The state and the class are read from placement and transfer dates, with "today" in the school's time zone.
  - **Drafts have their own tables.** `students` holds only registered children, so its required columns can be NOT NULL.
  - **A seat is a roll number.** It is unique per section while it is held, and a trigger refuses a number above the capacity. Nobody can therefore be given a seat that does not exist. The service also locks the section, to give the lowest free number.
  - **The school is part of the foreign key**, `(school_id, id)`. This needs one extra unique index on `users` and on `academic_sessions` (new migration, auth's own migration is unchanged). Optional "who did it" links need `ON DELETE SET NULL`, which would also clear the school, so they use a plain key and a same-school trigger.
  - **App access is a slot**, 1 or 2, unique per student. Slot 1 is the primary contact. This gives one primary contact and at most two parents with access, without counting.
  - **Version numbers** on drafts and students stop one person from overwriting another. A student has two: one for the details, one for the guardians.
  - **Who did it is recorded** for placements, guardian links, transfers (confirmed and cancelled), uploads and verifications, because it cannot be added for the past later. No screen shows the new ones yet.
  - **Numbers come from a counter row** that is locked and raised in the same transaction, so a refused registration leaves no gap. Cancelled transfers stay, so their TC number is never given again.
  - **Placements never overlap**: triggers refuse two classes of a student on one day. A grade never changes its level, and a section never its grade or session.
  - **Names have one shared function and a CHECK behind it** (STU-BR-91), so people never meet a technical refusal, and code that skips the function cannot store a broken name.
  - **The counter row is made before the transaction that uses it.** Inserting it inside ends in deadlocks when the first one rolls back.
  - **READ COMMITTED with one fixed lock order**, and up to 5 attempts with a short random pause, then a clear "try again". With MySQL's default level the overlap triggers lock gaps and cause deadlocks between different students. `backend/src/test/studentsProtocol.js` is the reference.
  - Migrations use a small helper, `backend/src/migrations/lib/schemaKit.cjs`, which undoes a step that fails. Like a migration that has run, it is never edited.
- Alternatives considered: a status column changed by a job (wrong until the job runs, and wrong in other time zones); counting seats in the service only (a forgotten lock overfills a section); triggers for every link to auth's tables (about 10 more, and more in each later module); `MAX(number) + 1` (two people get the same number); comparing `updated_at` instead of a version (two saves in one second look the same); a general audit log (more than the developer asked for).
- Consequences/trade-offs: Lists join placements and transfers instead of reading a column; with 5,000 students a page takes about 50 ms on a developer laptop. 29 more triggers need the privileges described in `docs/ARCHITECTURE.md`. A super admin account cannot be recorded as "who did it" in a school. Who undid or replaced a waiting class change is not recorded, because that row is deleted. A verification cannot be withdrawn; the document is replaced instead. Whoever gives a guardian app access, and whoever clears a mobile (the Parents module), must lock the parent's row first: the triggers alone miss each other.

## DEC-008: "No app access" is a mark on the guardian link, and unlinking is recorded

- Status: Accepted (developer, 2026-12-04)
- Date: 2026-12-04
- Context: Staff can take app access away from a guardian, sometimes because of a family dispute. App access is also given automatically (registration, linking, unlinking), so without a memory of the removal the guardian could get it back unnoticed. Details are in `docs/modules/parents/db.md`.
- Decision:
  - **A mark per guardian and child** (`student_guardians.no_app_access`), separate from the slots of DEC-007. A CHECK refuses a marked guardian in either slot, so also as primary contact.
  - **Marked for any child of the school means never automatically.** MySQL cannot tell automatic access from access given by hand, so one function decides it for registration, linking and unlinking.
  - **Whoever sets or removes a mark locks the parent, not only the student.** Automatic access reads the marks of the parent's other children, whose links belong to other students, so it reads them only under the parent's lock.
  - **Unlinking is recorded** in `guardian_unlinkings`, which never changes, because the link itself is deleted.
  - **A parent has its own version**, separate from `students.guardians_version`: correcting a phone number and changing a link do not refuse each other.
- Alternatives considered: the mark on the parent, for all children (too strict: staff decide per child); a third slot value (a slot is unique per student, and several guardians can be marked); keeping unlinked rows in `student_guardians` with a date (every query and the unique index would have to skip them).
- Consequences/trade-offs: A parent marked for one child still gets access to another child as primary contact, and the person who registers that child does not see the mark (accepted as a known risk, parents spec). Only the last change of a mark is recorded.
