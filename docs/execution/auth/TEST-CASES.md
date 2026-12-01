# auth test cases

Every test written for this module, how it was tested and the latest result. Update it in the same commit as the tests. One row per test case; link the ticket it proves.

Stage 3 (database) has no ticket yet: its rows cite the design `docs/modules/auth/db.md` and DEC-004. Automated schema tests run against `real_estate_claude_auth_test` (migrated by Jest's globalSetup), each in a transaction that is rolled back. File: `backend/src/models/__tests__/auth.schema.test.js` (abbreviated `schema.test` below).

| ID | Ticket | What is tested | Type | How it was tested (steps / input) | Expected result | Test file | Result (date) |
| -- | ------ | -------------- | ---- | --------------------------------- | --------------- | --------- | ------------- |
| AUTH-TC-001 | stage 3 | The 12 auth tables exist after the migrations | integration | List `information_schema.TABLES` of the test DB | Exactly the 12 auth tables (plus sequelize meta tables) | `schema.test` | pass (2026-11-30) |
| AUTH-TC-002 | stage 3 | Reserved and badly formed school slugs are refused | integration | Insert slug `admin`; insert slug `Green_Field` | `chk_schools_slug_reserved`; `chk_schools_slug_format` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-003 | stage 3 | Slug is unique; school code must be 2–10 capital letters | integration | Insert the same slug twice; insert code `gfz` | `uq_schools_slug`; `chk_schools_code_format` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-004 | stage 3 | Primary colour must be upper-case `#RRGGBB` | integration | Update colour to `#1f6feb` | `chk_schools_primary_color` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-005 | stage 3 | One current academic session per school; one in each of two schools is fine; names unique per school | integration | Two schools each with a current session; a 2nd current one in school A; a duplicate name in A | Both first inserts succeed; `uq_academic_sessions_current_school_id`; `uq_academic_sessions_school_id_name` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-006 | stage 3 | A session cannot end before it starts | integration | starts 2027-03-31, ends 2026-04-01 | `chk_academic_sessions_dates` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-007 | stage 3 | Email unique per school, may repeat in another school (AUTH-BR-02) | integration | Same email in school A, school B, then A again | A and B succeed; 3rd fails `uq_users_school_key_email` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-008 | stage 3 | Two super admins (no school) cannot share an email | integration | Two platform accounts with the same email | 2nd fails `uq_users_school_key_email` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-009 | stage 3 | Staff ID unique per school, may repeat in another school | integration | `GIS-STF-0042` in A, B, then A again | 3rd fails `uq_users_school_key_staff_id` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-010 | stage 3 | Mobile unique per school, may repeat in another school (developer decision 2) | integration | `+919845012345` in A, B, then A again | 3rd fails `uq_users_school_key_mobile` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-011 | stage 3 | Formats: lower-case email, upper-case staff ID, +91 mobile starting 6–9 | integration | `Meera@Example.com`; `gis-stf-1`; `9845012345`; `+915845012345` | `chk_users_email_lower`; `chk_users_staff_id_format`; `chk_users_mobile_format` (twice) | `schema.test` | pass (2026-11-30) |
| AUTH-TC-012 | stage 3 | A super admin needs email and mobile, and cannot have a staff ID | integration | Platform account with email only; with a staff ID | `chk_users_platform_identity`; `chk_users_staff_id_school` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-013 | stage 3 | Every account has at least one identifier | integration | School account with no email, staff ID or mobile | `chk_users_has_identifier` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-014 | stage 3 | The User model hides the password hash unless asked | integration | `User.findByPk` and `User.scope('withPassword').findByPk` | Hash undefined; then 60 characters | `schema.test` | pass (2026-11-30) |
| AUTH-TC-015 | stage 3 | A school with accounts cannot be deleted | integration | Delete a school that has an account | `fk_users_school` (RESTRICT) | `schema.test` | pass (2026-11-30) |
| AUTH-TC-016 | stage 3 | A super admin cannot hold a school role and a school account no platform role (composite FK) | integration | 4 mismatched `user_roles` inserts (both scope values tried) after 2 matching ones | Matching rows succeed; all 4 fail `fk_user_roles_user` or `fk_user_roles_role` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-017 | stage 3 | A role held by an account cannot be deleted | integration | Delete a role in use | `fk_user_roles_role` (RESTRICT) | `schema.test` | pass (2026-11-30) |
| AUTH-TC-018 | stage 3 | A platform role cannot be a staff role; permission codes follow `module.action` | integration | Platform role with `is_staff_role = 1`; permission `Students.View` | `chk_roles_platform_not_staff`; `chk_permissions_code_format` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-019 | stage 3 | `permissions.module` is derived from the code | integration | Insert `testmod.do_thing`, read `module` | `testmod` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-020 | stage 3 | Seeded roles and matrix match the approved decisions | unit | Read the seeder's ROLES, PERMISSIONS, MATRIX | 9 roles in order; every granted code exists; office staff and accountant empty; admissions officer has `parents.view`, `parents.create`, not `students.edit`; super admin only `schools.*`; two-step only super_admin, principal, school_admin | `schema.test` | pass (2026-11-30) |
| AUTH-TC-021 | stage 3 | A revoked sign-in session needs a reason | integration | Insert with `revoked_at` but no `revoke_reason` | `chk_sign_in_sessions_revoked` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-022 | stage 3 | Refresh token hash unique; a token is replaced at most once | integration | Duplicate hash; two tokens pointing to the same replacement | `uq_refresh_tokens_token_hash`; `uq_refresh_tokens_replaced_by_id` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-023 | stage 3 | Two-step attempt: max 3 wrong codes, 5 resends; an ended attempt needs `ended_at` | integration | Set 3/5 (ok), then 4 wrong, 6 resends, `passed` without `ended_at`, then with it | 3/5 ok; `chk_login_challenges_wrong_codes`; `chk_login_challenges_resends`; `chk_login_challenges_ended`; last update ok | `schema.test` | pass (2026-11-30) |
| AUTH-TC-024 | stage 3 | Reset and invitation links: status and end time together; only known purposes | integration | Insert a `reset` link; set `used` without `ended_at`; end it properly; insert an `invitation` link; purpose `other` | `chk_password_reset_tokens_ended`; the end and the invitation insert succeed; purpose refused | `schema.test` | pass (2026-11-30) |
| AUTH-TC-025 | stage 3 | Deleting an account removes its roles, sessions, tokens and links, keeps its security events | integration | Account with a role, session, refresh token, reset link, pending two-step attempt and event; delete the account | 0 roles, sessions, tokens, links, attempts; the event stays with `user_id` NULL and its `school_id` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-026 | stage 3 | A security event reason is a lower-case code, never free text | integration | Reason `Bad Password!` | `chk_auth_events_reason_format` | `schema.test` | pass (2026-11-30) |
| AUTH-TC-027 | stage 3 | Migrations up → down → up on the test DB | manual | `npm run db:migrate:test`; `cross-env NODE_ENV=test sequelize-cli db:migrate:undo:all`; `db:migrate:test` again; inspected `information_schema` after each. Repeated after the review fixes | Up: 12 tables, 25 CHECKs, 2 two-column FKs on `user_roles`. Down: 0 tables, 0 CHECKs. Up again: same as first up. Repeated with the single migration `20261130120000-create-auth-schema.cjs` (column types, defaults, charsets, generated columns, FK rules and the trigger compared with the design) | (commands) | pass (2026-11-30, again 2026-12-01 twice) |
| AUTH-TC-028 | stage 3 | Seed commands on the test DB | manual | `db:seed:sample` before `db:seed`; `db:seed`; `db:seed:sample`; `db:seed:sample:undo`; `db:seed:sample -- --env production` | Refused ("needs the reference roles"); 9 roles, 22 permissions, 50 links; + 1 school, 7 accounts, 7 role links; back to reference data only; refused (here by "Unknown database", because no development database exists on this machine; the guard itself is AUTH-TC-029) | (commands) | pass (2026-12-01) |
| AUTH-TC-029 | stage 3 | The sample seeder writes only to the test database or the one in `SAMPLE_SEED_DATABASE`, never in production | unit | `assertSampleTarget` with the test DB, the allowed DB, another DB, an empty allow-list, `NODE_ENV=production`, a test name not ending `_test`; `up`/`down` against a fake DB named `real_estate_prod` that fails if touched | First two allowed; the rest refused; `up` and `down` refuse before touching the DB | `schema.test` | pass (2026-12-01) |
| AUTH-TC-030 | stage 3 | Schema tests pass with and without the sample data present | integration | `npm test -w backend` after `db:seed:sample`, and after `db:seed:sample:undo` | 53/53 both times | `schema.test` | pass (2026-12-01) |
| AUTH-TC-031 | stage 3 | `User.findByIdentifier` finds only this school's account (or the platform's), through the unique index | integration | Same email and staff ID in two schools and on the platform; look up by email, staff ID and on the platform; EXPLAIN the generated SQL | The right account each time, no password hash; plans `const` on `uq_users_school_key_email` and `uq_users_school_key_staff_id`; both identifiers at once throws | `schema.test` | pass (2026-12-01) |
| AUTH-TC-032 | stage 3 | An account can never change school | integration | Update `school_id` to another school; to NULL; then change only the name | Both refused by `trg_users_school_id_immutable`; the name change succeeds | `schema.test` | pass (2026-12-01) |
| AUTH-TC-033 | stage 3 | One pending two-step attempt and one live emailed link per account; the inviting admin is kept as a nullable link | integration | 2nd pending attempt; end the 1st, insert again; invitation then reset link; end, insert again; delete the inviting admin | `uq_login_challenges_pending_user_id`; ok; `uq_password_reset_tokens_pending_user_id`; ok; `requested_by_user_id` becomes NULL | `schema.test` | pass (2026-12-01) |
| AUTH-TC-034 | stage 3 | Email must be ASCII | integration | `josé@example.com` | `chk_users_email_ascii` | `schema.test` | pass (2026-12-01) |
| AUTH-TC-035 | stage 3 | `User.assignRole` sets the scope from the role; a school role on a super admin still fails | integration | Assign a school role to a staff account, an unknown role code, and a school role to a super admin | `scope = 'school'`; throws "unknown role"; `fk_user_roles_user` | `schema.test` | pass (2026-12-01) |
| AUTH-TC-036 | stage 3 | Deleting a sign-in session removes its whole refresh token chain | integration | Session with tokens t1 → t2 → t3 (replaced_by), delete the session | 0 refresh tokens left, no FK error | `schema.test` | pass (2026-12-01) |
| AUTH-TC-037 | stage 3 | A permission code fits VARCHAR(60) | integration | 30-character module + "." + 29-character action; then a 30-character action | Accepted; refused | `schema.test` | pass (2026-12-01) |
| AUTH-TC-038 | stage 3 | `findByIdentifier` on the `withPassword` scope returns the password hash (needed by login) | integration | Account with a hash; `User.scope('withPassword').findByIdentifier(school, { email })` | The account, hash of 60 characters | `schema.test` | pass (2026-12-01) |
| AUTH-TC-039 | stage 3 | Admissions officers and teachers get exactly the approved permissions; office staff, accountant, parent, student none | unit | Read the seeder's MATRIX | Admissions officer: parents.view, parents.create; students.view, create, import, manage_documents. Teacher: students.view, parents.view. The others: none | `schema.test` | pass (2026-12-01) |
| AUTH-TC-040 | stage 3 | The reference seeder writes the approved data and can run twice (ON DUPLICATE KEY path) | integration | Run its `up` twice against the test DB, count rows and links per role | 9 roles, 22 permissions, 50 links; each role has exactly its MATRIX count | `schema.test` | pass (2026-12-01) |

Types:
- **unit**: Jest, one function or schema (`shared/`, backend services, frontend components).
- **integration**: Jest + supertest against the API and the `_test` database.
- **e2e**: Playwright against the running app.
- **manual**: checked by hand (for example Figma screenshot comparison); say what was compared.

## Validation parity

For every form field rule: the same invalid input, the message from `shared/`, and the three places it was checked.

| Field | Invalid input | Shared message key | Schema test (shared) | API test (`error.fields`) | UI test (on screen) |
| ----- | ------------- | ------------------ | -------------------- | ------------------------- | ------------------- |

None yet: shared schemas and messages come in stage 4 (`/shared-validation auth`).

## Not tested

- The migrations' round trip was done by hand (AUTH-TC-027), not by an automated test, because `db:migrate:undo:all` is destructive and must stay opt-in.
- The development database (`real_estate_claude_auth`) was not migrated or seeded in this stage; only the `_test` database was used.
- After `db:migrate:undo:all`, sequelize-cli still remembers seeders in `sequelize_data`; undo their records (`db:seed:undo --seed …`) before seeding a freshly migrated test DB.
- EXPLAIN plans were checked on near-empty tables only, not with realistic data volumes.
- Model associations (`include` queries) are defined but not exercised beyond `User.findByPk`; they are covered when services use them (stage 6).
