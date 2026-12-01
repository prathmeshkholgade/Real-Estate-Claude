# AUTH-006: Protect routes by role and permission, and return /me

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-005
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-32..35), §Interfaces (middleware contract); db.md permission matrix
- **Figma:** none

## What to build

Every later module protects its API with `authenticate`, `authorize(...roles)` and `requirePermission(...permissions)`, and the frontend knows who is signed in, at which school, with which roles and permissions, through `GET /api/auth/me`. The school always comes from the token, never the request. The frontend hides pages a role may not use; the API is the real check.

## Acceptance criteria

- [ ] `authenticate` refuses a missing, malformed or expired access token with 401 and sets `req.user` (id, schoolId, roles) otherwise.
- [ ] `authorize(...roles)` returns 403 `FORBIDDEN` when the account holds none of the roles.
- [ ] `requirePermission(...permissions)` loads the account's permissions from the database and returns 403 unless it holds every listed one.
- [ ] Permissions: for each seeded role, one allowed and one refused permission are tested against the seeded matrix.
- [ ] A token whose school does not match the host's school is refused.
- [ ] `GET /api/auth/me` returns the contract's `Me` shape (account, school, roles, permissions); never the password hash or tokens.
- [ ] Frontend: `ProtectedRoute` sends a signed-out person to /login and hides routes by role; tests use RTL.
- [ ] Tests: middleware unit tests; supertest; RTL.

## Out of scope

- Per-module permission checks and teacher/parent record filtering (each module's services).

## Verification

<Filled when done.>
