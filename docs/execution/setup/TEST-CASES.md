# Setup (project foundation) test cases

Tests written for SETUP.md step 2b (foundation on `main`). No ticket: these prove the skeleton. Results are from 2026-11-30 on Windows 11, Node 24.16.0, MySQL 8.0.45.

Totals: shared 17, backend 16, frontend 12 (Jest), e2e 3 (Playwright). Since AUTH-006 (2026-12-02) backend 12 and frontend 9 of them still run: SETUP-TC-015..018 and SETUP-TC-033..035 were replaced by auth tests (AUTH-TC-300..316). `npm run check` and `npm run test:e2e` both passed.

| ID | Ticket | What is tested | Type | How it was tested (steps / input) | Expected result | Test file | Result (date) |
| -- | ------ | -------------- | ---- | --------------------------------- | --------------- | --------- | ------------- |
| SETUP-TC-001 | setup | Pagination defaults | unit | `validateWith(paginationQuerySchema, {})` | `{ page: 1, pageSize: 20 }` | `shared/src/schemas/__tests__/common.schema.test.js` | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-002 | setup | Query strings are coerced; max page size accepted | unit | `{ page: '3', pageSize: '100' }` | `{ page: 3, pageSize: 100 }` | same | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-003 | setup | Each pagination rule fails with its exact message (8 cases) | unit | page `abc`, `1.5` → `page.invalid`; page `0`, `-1` → `page.min`; pageSize `abc`, `2.5` → `pageSize.invalid`; `0` → `pageSize.min`; `101` → `pageSize.max` | `fieldErrors[field]` equals `[message]` from `commonMessages` | same | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-004 | setup | pageSize max message matches `LIMITS` | unit | compare message text with `LIMITS.pagination.maxPageSize` | message contains `100` | same | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-005 | setup | Unknown query keys rejected, each with the shared message | unit | `{ foo: '1', bar: '2' }` | `{ foo: [unknownField], bar: [unknownField] }` | same | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-006 | setup | `:id` param coerced | unit | `{ id: '42' }` | `{ id: 42 }` | same | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-007 | setup | Invalid `:id` rejected (4 cases) | unit | `abc`, `0`, `-3`, `1.5` | `fields.id` equals `[id.invalid]` | same | pass (2026-11-30; Joi, 2026-12-01) |
| SETUP-TC-008 | setup | Health check with DB up | integration | `GET /api/health` (supertest, `real_estate_test`) | 200 `{ success: true, data: { status: 'ok', database: 'up' } }` | `backend/src/__tests__/app.routes.test.js` | pass (2026-11-30) |
| SETUP-TC-009 | setup | Security headers | integration | `GET /api/health` | `x-content-type-options: nosniff`, no `x-powered-by` | same | pass (2026-11-30) |
| SETUP-TC-010 | setup | 404 shape | integration | `GET /api/does-not-exist` | 404 `{ success: false, error: { code: 'NOT_FOUND', message: routeNotFound } }` | same | pass (2026-11-30) |
| SETUP-TC-011 | setup | Valid query reaches the handler parsed | integration | `GET /api/__test/items?page=2&pageSize=10` (test-only route) | 200, `req.validated.query` = `{ page: 2, pageSize: 10 }` | same | pass (2026-11-30) |
| SETUP-TC-012 | setup | 422 shape with per-field shared messages | integration | `GET /api/__test/items?page=0&pageSize=101` | 422 `VALIDATION_ERROR`, `message: invalidInput`, `fields: { page: [page.min], pageSize: [pageSize.max] }` | same | pass (2026-11-30) |
| SETUP-TC-013 | setup | Unknown body keys rejected | integration | `POST /api/__test/items` `{ page: 1, role: 'admin' }` | 422, `fields: { role: [unknownField] }` | same | pass (2026-11-30) |
| SETUP-TC-014 | setup | Malformed JSON | integration | `POST` body `{"page":` | 422 `{ code: 'VALIDATION_ERROR', message: invalidJson }` | same | pass (2026-11-30) |
| SETUP-TC-015 | setup | No token | integration | `GET /api/__test/admin` without `Authorization` | 401 `{ code: 'UNAUTHORIZED', message: unauthorized }` | same | replaced (2026-12-02): `authenticate` now needs a sign-in session and a school portal; see auth AUTH-TC-300..311 (AUTH-006) |
| SETUP-TC-016 | setup | Invalid token | integration | `Authorization: Bearer nope` | 401 | same | replaced (2026-12-02): `authenticate` now needs a sign-in session and a school portal; see auth AUTH-TC-300..311 (AUTH-006) |
| SETUP-TC-017 | setup | Wrong role | integration | token with roles `['buyer']` on `authorize('admin')` | 403 `{ code: 'FORBIDDEN', message: forbidden }` | same | replaced (2026-12-02): `authenticate` now needs a sign-in session and a school portal; see auth AUTH-TC-300..311 (AUTH-006) |
| SETUP-TC-018 | setup | Matching role | integration | token with roles `['admin']` | 200, `req.user` = `{ id: 7, roles: ['admin'] }` | same | replaced (2026-12-02): `authenticate` now needs a sign-in session and a school portal; see auth AUTH-TC-300..311 (AUTH-006) |
| SETUP-TC-019 | setup | Unexpected error does not leak | integration | route throws `Error('secret internal detail')` | 500 `INTERNAL_ERROR` with `internalError` message; body has no "secret" | same | pass (2026-11-30) |
| SETUP-TC-020 | setup | Access token round-trip | unit | sign `{ userId: 5, roles: ['admin'], sessionId: 1 }` (since AUTH-006 `sessionId` is required), verify | `sub: '5'`, `roles: ['admin']`, `sid: 1` | `backend/src/utils/__tests__/jwt.test.js` | pass (2026-11-30) |
| SETUP-TC-021 | setup | Refresh token jti and expiry; not usable as access token | unit | sign refresh, verify, then verify as access | same jti, future `expiresAt`, access verify throws | same | pass (2026-11-30) |
| SETUP-TC-022 | setup | `hashToken` | unit | hash `'abc'` twice | stable 64-char hex, not the input | same | pass (2026-11-30) |
| SETUP-TC-023 | setup | Password hash | unit | hash, verify right and wrong password | hash has no plain text; true / false | same | pass (2026-11-30) |
| SETUP-TC-024 | setup | Home route | unit | render routes at `/` (signed in since AUTH-006) | heading "Real Estate" | `frontend/src/pages/__tests__/pages.test.jsx` | pass (2026-11-30); changed (2026-12-02, AUTH-006): Home is protected, rendered signed in (AUTH-TC-320) |
| SETUP-TC-025 | setup | NotFound route with shared message | unit | render `/no/such/page` | heading "Page not found" and `routeNotFound` text | same | pass (2026-11-30) |
| SETUP-TC-026 | setup | NotFound links home | unit | click "Go to the home page" | Home heading | same | pass (2026-11-30) |
| SETUP-TC-027 | setup | applyServerErrors puts the API field error on the right field | unit | submit a form; API error `fields: { pageSize: [pageSize.max] }` | message under Page size (linked by `aria-describedby`), Page has none, alert shows `invalidInput` | `frontend/src/lib/__tests__/applyServerErrors.test.jsx` | pass (2026-11-30) |
| SETUP-TC-028 | setup | Client validation shows the same message as the API | unit | type `101` in Page size, submit (zodResolver + shared schema; since DEC-005: joiResolver + the shared Joi schema and VALIDATION_OPTIONS, re-run 2026-12-01) | `pageSize.max` on screen, no alert | same | pass (2026-11-30) |
| SETUP-TC-029 | setup | Network error message | unit | `{ status: 'FETCH_ERROR' }` | returns `networkError`, no `setError` | same | pass (2026-11-30) |
| SETUP-TC-030 | setup | Unknown error shape | unit | `{ status: 500 }` | returns `internalError` | same | pass (2026-11-30) |
| SETUP-TC-031 | setup | Bearer header, one shared refresh for parallel 401s, retry | unit | stale token; two parallel queries get 401; MSW refresh returns `fresh` | both succeed, refresh called once, store has new token and user | `frontend/src/services/api/__tests__/baseApi.test.js` | pass (2026-11-30) |
| SETUP-TC-032 | setup | Failed refresh logs out | unit | refresh returns 401 | query error 401; auth state cleared | same | pass (2026-11-30) |
| SETUP-TC-033 | setup | ProtectedRoute without token | unit | open `/admin` with no token | redirected to `/login` | `frontend/src/components/routing/__tests__/ProtectedRoute.test.jsx` | replaced (2026-12-02) → AUTH-TC-312..316 (AUTH-006: `ProtectedRoute` by role and permission) |
| SETUP-TC-034 | setup | ProtectedRoute wrong role | unit | token, roles `['buyer']` | redirected to `/` | same | replaced (2026-12-02) → AUTH-TC-312..316 (AUTH-006: `ProtectedRoute` by role and permission) |
| SETUP-TC-035 | setup | ProtectedRoute matching role | unit | token, roles `['admin']` | page renders | same | replaced (2026-12-02) → AUTH-TC-312..316 (AUTH-006: `ProtectedRoute` by role and permission) |
| SETUP-TC-036 | setup | App opens in the browser | e2e | Chromium, `/` on port 5174 | heading "Real Estate" visible; since AUTH-006 (signed out): the Log in heading on /login | `e2e/tests/smoke/smoke.spec.js` | pass (2026-11-30); changed (2026-12-02, AUTH-006): signed out, `/` opens /login (AUTH-TC-321) |
| SETUP-TC-037 | setup | NotFound page in the browser | e2e | `/no-such-page` | heading and `routeNotFound` visible | same | pass (2026-11-30) |
| SETUP-TC-038 | setup | API health, direct and through the Vite proxy | e2e | `GET :5100/api/health` and `GET :5174/api/health` | both 200 with database `up` (server start also passed the MySQL 8.0.16+ check) | same | pass (2026-11-30) |
| SETUP-TC-039 | setup | Migrations tooling | manual | `npm run db:create -w backend`, `npm run db:migrate -w backend`; a temporary `.cjs` migration listed by `db:migrate:status` (not run, then deleted) | dev DB created; "No migrations were executed"; `.cjs` file listed as `down` | n/a | pass (2026-11-30) |
| SETUP-TC-040 | DEC-005 | Every failing field is reported at once (abortEarly: false) | unit | `{ page: '0', pageSize: '101' }` | `{ page: [page.min], pageSize: [pageSize.max] }` | `shared/src/schemas/__tests__/common.schema.test.js` | pass (2026-12-01) |
| SETUP-TC-041 | DEC-005 | A missing `:id` gets the id message | unit | `{}` | `{ id: [id.invalid] }` | `shared/src/schemas/__tests__/common.schema.test.js` | pass (2026-12-01) |
| SETUP-TC-042 | DEC-005 | The shared VALIDATION_OPTIONS report every error and refuse unknown keys | unit | read `VALIDATION_OPTIONS` | `abortEarly: false`, `convert: true`, `allowUnknown: false`, `stripUnknown: false`; frozen | `shared/src/schemas/__tests__/common.schema.test.js` | pass (2026-12-01) |
| SETUP-TC-043 | DEC-005 | `joiErrorToFields` uses dotted paths and the unknownField message | unit | nested schema with `address.city` required, input `{ address: {}, extra: 1 }` | `{ 'address.city': [custom message], extra: [unknownField] }` | `shared/src/schemas/__tests__/common.schema.test.js` | pass (2026-12-01) |
| SETUP-TC-044 | DEC-005 | `validateWith` returns the converted value when valid | unit | `{ page: '2' }` | `{ value: { page: 2, pageSize: 20 } }` | `shared/src/schemas/__tests__/common.schema.test.js` | pass (2026-12-01) |

## Validation parity

Foundation schemas only (module forms add their own rows).

| Field | Invalid input | Shared message key | Schema test (shared) | API test (`error.fields`) | UI test (on screen) |
| ----- | ------------- | ------------------ | -------------------- | ------------------------- | ------------------- |
| pageSize | `101` | `commonMessages.pageSize.max` | SETUP-TC-003 | SETUP-TC-012 | SETUP-TC-027, SETUP-TC-028 |
| page | `0` | `commonMessages.page.min` | SETUP-TC-003 | SETUP-TC-012 | not tested (no real form yet) |

## Not tested

- `upload` middleware (multer): no route uses it yet. Test it with the first module that uploads files (size limit, MIME type, error messages).
- `authLimiter` / `apiLimiter` reaching the limit (429 shape): needs a route that uses them; test with auth login.
- Graceful shutdown on SIGINT/SIGTERM: checked by reading the code only.
- MySQL version check refusing MariaDB / MySQL < 8.0.16: only the passing path (8.0.45) ran.
- Startup failure with an invalid `backend/.env`: not automated.
- Health check with the database down (503): not automated.
