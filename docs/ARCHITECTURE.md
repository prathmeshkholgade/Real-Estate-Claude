# Architecture

## Current state

Project foundation only (SETUP.md step 2b): workspaces, backend and frontend skeletons, shared validation, tooling and tests. No feature modules yet; `auth` is first.

## Technology stack

Confirmed 2026-11-30, see `DECISIONS.md` DEC-001 and the Stack section of `CLAUDE.md`. Package versions: `DEPENDENCIES.md`.

- Node.js 24 (LTS, `engines: >=22`), JavaScript ESM everywhere, npm workspaces
- Backend: Express 5, Sequelize 6 + mysql2, sequelize-cli, MySQL 8.0.16+ (checked at startup)
- Auth: JWT access token (Bearer) + refresh token (httpOnly cookie `refresh_token`, path `/api/auth`, rotated, stored as a SHA-256 hash)
- Frontend: React 19 + Vite, Redux Toolkit + RTK Query, React Router, react-hook-form, plain CSS with Figma tokens
- Validation: Joi 18 in `@real-estate/shared` (DEC-005), used by both apps: schemas, messages, the one `Joi` instance, `VALIDATION_OPTIONS`, `joiErrorToFields` / `validateWith`
- Tests: Jest 30 (shared, backend with supertest, frontend with React Testing Library + MSW), Playwright (e2e)

## Repository layout

```
shared/                 @real-estate/shared
  index.js              public exports
  src/limits.js         numeric limits (shared with migrations)
  src/messages/         user-facing messages (common.messages.js, <module>.messages.js)
  src/errors/codes.js   ERROR_CODES: code, HTTP status, default message
  src/schemas/          Joi schemas (common.schema.js: pagination, :id params)
  src/validation/       joi.js: the Joi instance, VALIDATION_OPTIONS, joiErrorToFields, validateWith
backend/                @real-estate/backend (layout: .claude/rules/backend.md)
  .sequelizerc          sequelize-cli paths
  env.example           every env var name, no values
  src/config/           loadEnv.cjs, env.js (Joi-validated), database.cjs (app + CLI)
  src/middlewares/      validate, errorHandler, notFound, authenticate/authorize, rateLimiter, upload
  src/utils/            AppError, jwt, password, cookies, response, logger
  src/models/index.js   Sequelize instance, model registry, MySQL version check
  src/migrations/       .cjs migrations (none yet)
  src/seeders/          .cjs seeders (none yet)
  src/modules/<module>/ routes, controller, service, repository, __tests__
  src/routes/index.js   mounts module routers under /api (health so far)
  src/app.js            createApp(): no listen, used by tests
  src/server.js         DB connect + version check, listen, graceful shutdown
  src/test/             Jest global setup (create + migrate *_test DB) and the test-DB guard
frontend/               @real-estate/frontend (layout: .claude/rules/frontend.md)
  vite.config.js        port and /api proxy from .env.worktree or env
  src/app/              store.js (makeStore), routes.jsx, router.jsx
  src/config/env.js     the only reader of import.meta.env
  src/services/api/     baseApi.js (Bearer header, one shared refresh on 401)
  src/modules/auth/store/authSlice.js   access token + user in memory only
  src/components/ui/    shared design-system components (empty)
  src/components/routing/ProtectedRoute.jsx
  src/lib/applyServerErrors.js
  src/pages/            Home, NotFound
  src/styles/           tokens.css (placeholder until Figma), global.css
  src/test/             MSW server, renderWithProviders, setup
e2e/                    @real-estate/e2e: Playwright config, env.js, tests/
docs/                   project docs, module specs, tickets
```

## Request flow

1. Browser loads the Vite app. In dev, Vite proxies `/api/*` to the backend (`API_PROXY_TARGET`, default `http://localhost:5000`).
2. RTK Query (`baseApi`) sends `Authorization: Bearer <accessToken>` from the Redux `auth` slice, with `credentials: 'include'` so the refresh cookie travels to `/api/auth`.
3. Express: `helmet` → `cors` (allow-list) → `pino-http` → JSON body (size limit) → `cookie-parser` → `/api` rate limiter → module router: `authenticate` → `authorize(...roles)` → `validate({ params, query, body })` → controller → service → Sequelize → MySQL.
4. Success: `{ success: true, data, meta? }`. Errors: `errorHandler` formats `{ success: false, error: { code, message, fields? } }` (422 shape in `.claude/rules/validation.md`).
5. On a 401, `baseApi` calls `POST /api/auth/refresh` once (shared by parallel requests), stores the new access token and retries; if the refresh fails it logs the user out. The refresh endpoint is built by the `auth` module and must return `{ success: true, data: { accessToken, user } }`.

## Error codes

From `shared/src/errors/codes.js`: `VALIDATION_ERROR` 422, `NOT_FOUND` 404, `CONFLICT` 409, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `TOO_MANY_REQUESTS` 429, `PAYLOAD_TOO_LARGE` 413, `INTERNAL_ERROR` 500.

## Module boundaries and ownership

Shared foundations and their owner: `DEPENDENCIES.md` and `.claude/rules/parallel-work.md`.

## Environment variables (names only)

Backend (`backend/.env`, names in `backend/env.example`, validated in `backend/src/config/env.js`):

- `NODE_ENV`: development, test or production
- `PORT`: API port (default 5000)
- `CORS_ORIGINS`: comma-separated allowed browser origins
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`: MySQL connection
- `DB_NAME`: development database
- `DB_NAME_TEST`: test database, must end with `_test` (used when `NODE_ENV=test`)
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`: at least 32 characters each, different
- `JWT_ACCESS_EXPIRES_IN` (default 15m). There is no refresh-token lifetime setting: a refresh token expires with its sign-in session (12 h, or 30 days with "Keep me logged in", AUTH-BR-20); `JWT_REFRESH_EXPIRES_IN` was removed on 2026-12-01 and is ignored if still present
- `TWO_STEP_CODE_SECRET`: at least 32 characters, different from both JWT secrets; HMAC key of the two-step codes. Required outside tests (tests generate a random one per run when it is empty)
- `AUTH_LOCK_THRESHOLD` (default 5), `AUTH_LOCK_MINUTES` (default 5): account lockout (AUTH-BR-08)
- `APP_BASE_DOMAIN` (default `localhost`): `<slug>.<APP_BASE_DOMAIN>` is a school portal, `admin.<APP_BASE_DOMAIN>` the platform portal (DEC-002)
- `DEFAULT_SCHOOL_SLUG` (optional, development and tests only, refused in production): the school used for a host without a subdomain
- `COOKIE_SECURE`: true in production (HTTPS-only cookies)
- `LOG_LEVEL`: pino level (forced to silent in tests)
- `BODY_LIMIT`: JSON/form body size limit (default 100kb)
- `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`: rate limits
- `UPLOAD_DIR` (default `uploads`, relative to `backend/`), `UPLOAD_MAX_FILE_SIZE_MB`

Frontend: `VITE_API_BASE_URL` (optional, default `/api`). Dev server: `WEB_PORT`, `API_PROXY_TARGET`.

Worktree (`.env.worktree` at the repo root, read by backend, Vite and Playwright): `WORKTREE_MODULE`, `WEB_PORT`, `API_PROXY_TARGET`, `DB_NAME_TEST`, `E2E_WEB_URL`, `E2E_API_URL`.

## Ports (main checkout)

| What | Dev | E2E |
| ---- | --- | --- |
| Web (Vite) | 5173 | 5174 |
| API (Express) | 5000 | 5100 |

Module worktrees use the next free row in `docs/execution/README.md`.

## Environments

- Local development: `real_estate` database, `npm run dev`
- Tests (Jest + Playwright): `real_estate_test` database, `NODE_ENV=test`
- Testing and production: not defined yet

## Architecture constraints

- One source of truth for validation and messages: `shared/`.
- Database changes only through `.cjs` migrations; never `sync({ force/alter })`.
- MySQL 8.0.16+ only (CHECK constraints); MariaDB and 5.7 refused at startup.
- Database account for migrations: The auth migration `20261130120000-create-auth-schema.cjs` creates 9 school-isolation triggers (`trg_users_school_id_immutable` and 8 more, listed in DEC-004). With binary logging on (the MySQL 8 default), the account that runs migrations needs the `TRIGGER` privilege and either `SUPER` (or `SET_USER_ID`/`SYSTEM_USER` for a different DEFINER) or the server setting `log_bin_trust_function_creators=1`; managed MySQL services often require the setting. The triggers run as their DEFINER (the migration account): never drop that account, or every write to the auth tables that fires a trigger fails. If the migration fails part-way (for example on a missing privilege), it removes the tables it had created, so it can be re-run after the fix. Verified only with `root` on the local test server (2026-12-01).
- Server time zone: Sequelize sets `+00:00` per connection; rows written by other clients must use UTC, or run the server with `default-time-zone='+00:00'`.
- Tokens never in localStorage, responses (refresh token) or logs.
- Uploaded files stored outside `src/` with random names, never served statically.
