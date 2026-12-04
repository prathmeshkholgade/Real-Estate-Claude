# Architecture

## Current state

Project foundation (SETUP.md step 2b) plus the complete `auth` module: schools and branding, sign-in with two-step verification, lockout, sessions, roles and permissions, password reset, invitations and the platform portal. The forgot, reset, invitation and platform screens wait for Figma.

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
  src/modules/auth/     portal.middleware.js (host -> portal), schools.* (branding route),
                        auth.senders.js (SMS/email), auth.dbErrors.js (constraint -> AppError),
                        auth.routes/controller/service/repository (sign-in routes, /api/auth),
                        credentials.service.js (verifyCredentials: the only password check)
  src/routes/index.js   mounts module routers under /api (health, schools, auth)
  src/app.js            createApp(): no listen, used by tests
  src/server.js         DB connect + version check, listen, graceful shutdown
  src/test/             Jest global setup (create + migrate *_test DB), the test-DB guard and
                        testEnv.js (test-only env overrides, e.g. a high AUTH_RATE_LIMIT_MAX)
frontend/               @real-estate/frontend (layout: .claude/rules/frontend.md)
  vite.config.js        port and /api proxy from .env.worktree or env
  src/app/              store.js (makeStore), routes.jsx, router.jsx
  src/config/env.js     the only reader of import.meta.env
  src/services/api/     baseApi.js (Bearer header, one shared refresh on 401)
  src/modules/auth/store/authSlice.js   access token + user in memory only
  src/modules/auth/api/authApi.js       getBranding, login; pages/Login (/login)
  src/components/ui/    shared design-system components from Figma (Alert, AuthLayout, BrandLogo, TextInput, PasswordInput, Checkbox, Button)
  src/components/routing/ProtectedRoute.jsx
  src/lib/applyServerErrors.js
  src/pages/            Home, NotFound
  src/styles/           tokens.css (Figma variables and text styles), global.css
  src/test/             MSW server, renderWithProviders, setup
e2e/                    @real-estate/e2e: Playwright config, env.js, global-setup.js (migrates and seeds the *_test DB each run), fixtures/ (e2e seeders, helpers), pages/, tests/
docs/                   project docs, module specs, tickets
```

## Request flow

1. Browser loads the Vite app. In dev, Vite proxies `/api/*` to the backend (`API_PROXY_TARGET`, default `http://localhost:5000`).
2. RTK Query (`baseApi`) sends `Authorization: Bearer <accessToken>` from the Redux `auth` slice, with `credentials: 'include'` so the refresh cookie travels to `/api/auth`.
3. Express: `helmet` → `cors` (allow-list) → `pino-http` → JSON body (size limit) → `cookie-parser` → `/api` rate limiter → module router: (`resolvePortal` on school/auth routes, then `requireSchoolPortal` where a school is needed; `authLimiter` on sign-in routes) → `authenticate` → `authorize(...roles)` → `validate({ params, query, body })` → controller → service → Sequelize → MySQL.

## Portal resolution (DEC-002, AUTH-001)

`resolvePortal` (`backend/src/modules/auth/portal.middleware.js`) sets `req.portal = { kind: 'school' | 'platform' | 'none', school }` from Express's `req.host`:

- `<slug>.<APP_BASE_DOMAIN>` (port ignored, case-insensitive): that school, if it exists and is `active`; otherwise `none`.
- `admin.<APP_BASE_DOMAIN>`: the platform portal, `school: null`.
- The bare `APP_BASE_DOMAIN` (for example `localhost:5000`): `DEFAULT_SCHOOL_SLUG` outside production only; in production `none`.
- Anything else (a slug that fails the slug format, a reserved slug `www`/`api`, two labels, an IP address, another domain, no Host): `none`.

Routes that need a school add `requireSchoolPortal` after `resolvePortal` (404 `SCHOOL_NOT_FOUND` unless `req.portal.kind === 'school'`); the branding route does. The sign-in routes (login, two-step, refresh, logout, `/me`) use `requireSignInPortal` (a school or the platform, AUTH-009); every portal rule derives from `portalScopeOf` in `portal.scope.js`.

Cookies across subdomains (AUTH-009 review): school hosts and `admin.<APP_BASE_DOMAIN>` are the same site, so `SameSite=Strict` does not stop a school subdomain page from sending requests with the admin host's host-only `refresh_token` cookie; such a request can only force a refresh (rotation) or a logout of the super admin, never read a token (CORS). Keep `CORS_ORIGINS` free of school subdomains for the admin API, so no school page can read admin responses.

`req.host` follows `trust proxy` (`TRUST_PROXY`, off by default): when off, only the `Host` header counts and `X-Forwarded-Host` / `X-Forwarded-For` are ignored, so a client cannot choose a school or a rate-limit key by adding a header. Set it only behind a known reverse proxy; the per-IP limiters key on `req.ip`, which follows the same setting.

- With `TRUST_PROXY` on, the reverse proxy must **overwrite** `Host` and `X-Forwarded-Host` with the host it received, never append to them. Express takes the **first** comma-separated `X-Forwarded-Host` value as sent (it does not walk the hops as it does for `X-Forwarded-For`), so with an appending proxy a client's `X-Forwarded-Host: evil-school.<domain>` would win. This behaviour is pinned by a test (AUTH-TC-102).
- Links sent in messages (password reset, invitation) are built from `school.slug` + `APP_BASE_DOMAIN` (+ `APP_PUBLIC_PORT` when set; https in production, http elsewhere), never from `req.host` or any request header.

Development: the Vite `/api` proxy keeps the browser's `Host` (`changeOrigin: false`; the backend ignores the port), and Vite's default `allowedHosts` accepts `*.localhost`, so a school portal opens as `http://<slug>.localhost:<web port>/login` (Chromium and other modern browsers resolve `*.localhost` to loopback), for example `http://greenfield.localhost:5173/login`. The bare `http://localhost:<web port>` uses `DEFAULT_SCHOOL_SLUG`. Playwright opens the fixture schools this way (AUTH-TC-095, 096, 105).
4. Success: `{ success: true, data, meta? }`. Errors: `errorHandler` formats `{ success: false, error: { code, message, fields? } }` (422 shape in `.claude/rules/validation.md`).
5. On a 401, `baseApi` calls `POST /api/auth/refresh` once (shared by parallel requests), stores the new access token and retries; if the refresh fails it logs the user out. A 401 from the public auth routes (`NO_REFRESH_PATHS` in `baseApi.js`: login, logout, two-step verify/resend, password forgot/reset, invitation accept, refresh) is an answer to the person and is returned as it is, with no refresh. The refresh endpoint is built by the `auth` module and must return `{ success: true, data: { accessToken, user } }`.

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
- `ENABLE_TEST_HOOKS`: `true` mounts the test-only hooks under `/api/test` (loopback requests only; e2e reads the latest two-step code). Refused unless `NODE_ENV=test`; Jest and the Playwright API server set it. With `NODE_ENV=test`, `APP_BASE_DOMAIN` must be localhost or a reserved test domain (.localhost, .test, .example, .invalid, example.com/net/org, 127.0.0.1), otherwise the process refuses to start
- `AUTH_LOCK_THRESHOLD` (default 5, 1 to 20: a policy cap, also below the `TINYINT UNSIGNED` limit of `users.failed_login_count`), `AUTH_LOCK_MINUTES` (default 5, 1 to 1440): account lockout (AUTH-BR-08)
- `APP_BASE_DOMAIN` (default `localhost` outside production; **required in production**): `<slug>.<APP_BASE_DOMAIN>` is a school portal, `admin.<APP_BASE_DOMAIN>` the platform portal (DEC-002)
- `APP_PUBLIC_PORT` (optional, 1-65535; empty means none): the frontend's public port added to links in emails (`http://<slug>.localhost:5173/reset-password?token=…` in development). Leave it empty in production (standard https port)
- `DEFAULT_SCHOOL_SLUG` (optional, development and tests only, refused in production; empty means unset; the reserved slugs `admin`, `www`, `api` are refused, from the one list in `backend/src/modules/auth/portal.constants.js` shared with the portal resolver): the school used for a host without a subdomain. The Playwright API server sets `DEFAULT_SCHOOL_SLUG=greenfield` and `APP_BASE_DOMAIN=localhost` (`e2e/playwright.config.js`)
- `TRUST_PROXY` (default false): Express `trust proxy`; false, a hop count 1–10, or a comma-separated list of proxy addresses (`loopback`, `linklocal`, `uniquelocal`, IP or CIDR). `true` is refused. Decides whether `X-Forwarded-For` (per-IP rate limits) and `X-Forwarded-Host` (portal resolution) are trusted. The proxy must overwrite `Host` / `X-Forwarded-Host`, never append (see "Portal resolution")
- `COOKIE_SECURE` (default `false` outside production; **must be `true` in production**, the API refuses to start otherwise): HTTPS-only cookies. HTTPS is required for every deployment outside localhost: the frontend's cross-tab refresh (AUTH-005) uses Web Locks, which browsers offer only in a secure context (developer, 2026-12-02)
- `LOG_LEVEL`: pino level (forced to silent in tests)
- `BODY_LIMIT`: JSON/form body size limit (default 100kb)
- `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`: rate limits (per IP). Jest (`src/test/testEnv.js`) and the Playwright API server (`e2e/playwright.config.js`) set `AUTH_RATE_LIMIT_MAX=10000` so normal tests never get 429. The limiters use express-rate-limit's in-memory store, so the counts are per API instance: a shared store (for example Redis) is needed before running several API instances. `authLimiter` is attached to the sign-in routes from AUTH-002 (`createAuthRouter({ limiter })` in `backend/src/modules/auth/auth.routes.js`; a test passes a small limiter)
- `UPLOAD_DIR` (default `uploads`, relative to `backend/`), `UPLOAD_MAX_FILE_SIZE_MB`. With `NODE_ENV=test` (Jest and Playwright) the folder is always `backend/uploads-test`, whatever is configured; the runs empty it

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
- E2E (`e2e/playwright.config.js`): the API web server is never reused (`reuseExistingServer: false`), so its test-only env (`DEFAULT_SCHOOL_SLUG`, `APP_BASE_DOMAIN`, `AUTH_RATE_LIMIT_MAX`) always applies; the Vite web server may be reused locally (it has no test-only settings). `e2e/global-setup.js` undoes and re-runs the Greenfield sample seeder and the e2e fixtures each run; before the undo, `e2e/fixtures/reset-greenfield-activity.cjs` deletes Greenfield's auth events, refresh tokens, sign-in sessions, login challenges and password links (AUTH-002), so the undo never fails on a foreign key. A later ticket that adds other rows referencing Greenfield must add them there. The e2e sign-in journeys use test-only accounts with a known password (`e2e/fixtures/seeders/20261201130000-e2e-greenfield-staff.cjs`), not the sample accounts (their password comes from `SEED_DEV_PASSWORD`)
- Testing and production: not defined yet

## Architecture constraints

- One source of truth for validation and messages: `shared/`.
- Database changes only through `.cjs` migrations; never `sync({ force/alter })`.
- MySQL 8.0.16+ only (CHECK constraints); MariaDB and 5.7 refused at startup.
- Database account for migrations: The auth migration `20261130120000-create-auth-schema.cjs` creates 9 school-isolation triggers (`trg_users_school_id_immutable` and 8 more, listed in DEC-004). The students migrations `20261203160100` to `20261203160600` create 29 more (listed in `docs/modules/students/db.md`), and the parents migration `20261204160000` creates 4 (`docs/modules/parents/db.md`); everything below applies to them too. With binary logging on (the MySQL 8 default), the account that runs migrations needs the `TRIGGER` privilege and either `SUPER` (or `SET_USER_ID`/`SYSTEM_USER` for a different DEFINER) or the server setting `log_bin_trust_function_creators=1`; managed MySQL services often require the setting. The triggers run as their DEFINER (the migration account): never drop that account, or every write to the auth tables that fires a trigger fails. If the migration fails part-way (for example on a missing privilege), it removes the tables it had created, so it can be re-run after the fix. Verified only with `root` on the local test server (2026-12-01).
- Server time zone: Sequelize sets `+00:00` per connection; rows written by other clients must use UTC, or run the server with `default-time-zone='+00:00'`.
- Tokens never in localStorage, responses (refresh token) or logs.
- Uploaded files stored outside `src/` with random names, never served statically.
- School logos: `logoUrlOf` (`backend/src/modules/auth/schools.service.js`) returns `null` until uploads are served. TODO (School settings module): serve school logos and return their URL there; the frontend `BrandLogo` already falls back to the letter mark if an image fails to load.
- Logging: the pino `err` serializer (`serializeError` in `backend/src/utils/logger.js`, also passed to `pino-http`) never logs a Sequelize error's `sql`, `parameters`, `sqlMessage`, `original` / `parent`, its message or its row values; it keeps name, code, errno, sqlState and the constraint name.
- SMS and email go through `getSenders()` (`backend/src/modules/auth/auth.senders.js`). Only log-only senders exist (they write the message to the server log, recipient masked); `server.js` calls `getSenders()` before connecting, and in production it throws, so the API refuses to start until a real provider is added.
- Exception to "no secrets in logs" (AUTH-BR-18, AUTH-BR-28): in development and test only, the log-only senders write two-step codes and reset/invitation links to the server log on purpose, as the documented way to read them; production refuses to start with log senders.
- Password logins go only through `verifyCredentials` (`backend/src/modules/auth/credentials.service.js`, AUTH-002): lookup with `User.findByIdentifier` on the portal's school key, bcrypt against a dummy hash when the account is unknown or has no password, one 401 `INVALID_CREDENTIALS` for every failure. Lockout (AUTH-003) is added inside it; the platform portal (AUTH-009) calls it with `portal.kind === 'platform'`. What follows the right password (refusals, two-step, sign-in) is decided in `auth.service.js`.
- Services map auth-table MySQL errors with `mapAuthDbError` (`backend/src/modules/auth/auth.dbErrors.js`): user-facing unique keys → 409 `CONFLICT` with the shared message on the field, invalid references → 404, still-referenced rows → 409, two-step counter CHECKs → their two-step errors, everything else → 500 (logged with the constraint name only).
