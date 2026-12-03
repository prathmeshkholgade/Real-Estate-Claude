# Module Dependency Map

## Shared foundations

Owned by the `integration-owner` agent. Modules keep their edits here small and additive.

- `shared/`: schemas, messages, error codes, limits
- `backend/src/routes/index.js`, `backend/src/models/index.js`
- `backend/src/middlewares/`, `backend/src/utils/`, `backend/src/config/`
- `frontend/src/app/` (store, routes), `frontend/src/services/api/baseApi.js`, `frontend/src/components/ui/`, `frontend/src/styles/tokens.css`
- Migrations: each module adds its own files; nobody edits an existing one

## Integration order

| Module | Depends on | Status |
| ------ | ---------- | ------ |
| auth | foundation | not started (first module, SETUP.md steps 3 to 6) |

## Third-party packages added

Versions installed on 2026-11-30 (ranges in each `package.json`, exact versions in `package-lock.json`).

### Root (dev)

| Package | Version | Why |
| ------- | ------- | --- |
| eslint | 9.39.5 | Linting. Pinned to 9 because eslint-plugin-react does not support ESLint 10 yet |
| @eslint/js | 9.39.5 | ESLint recommended rules (flat config) |
| eslint-plugin-react | 7.37.5 | React rules |
| eslint-plugin-react-hooks | 7.1.1 | Rules of hooks |
| globals | 17.14.0 | Browser, Node and Jest globals for ESLint |
| eslint-config-prettier | 10.1.9 | Turns off ESLint rules that conflict with Prettier |
| prettier | 3.10.1 | Formatting |
| concurrently | 10.0.7 | `npm run dev` runs backend and frontend together |

### shared

| Package | Version | Why |
| ------- | ------- | --- |
| joi | 18.3.2 | Schemas and validation used by backend and frontend (DEC-005); re-exported as the one `Joi` instance of the project |
| jest, cross-env (dev) | 30.5.2, 10.1.0 | Schema tests (native ESM) |

### backend

| Package | Version | Why |
| ------- | ------- | --- |
| express | 5.3.0 | HTTP framework (async errors forwarded natively) |
| sequelize | 6.37.8 | ORM for MySQL |
| mysql2 | 3.26.0 | MySQL driver for Sequelize; also creates the test DB in Jest setup |
| sequelize-cli (dev) | 6.6.5 | Migrations and seeders |
| jsonwebtoken | 9.0.3 | Sign and verify access and refresh tokens |
| bcryptjs | 3.0.3 | Password hashing (pure JS, no native build on Windows) |
| cookie-parser | 1.4.7 | Read the refresh token cookie |
| cors | 2.8.6 | CORS allow-list with credentials |
| helmet | 8.3.0 | Security headers |
| express-rate-limit | 8.7.5 | API and auth route rate limits |
| multer | 2.5.0 | File uploads (size limit, MIME allow-list, random file names) |
| pino, pino-http | 10.4.0, 11.0.0 | Structured logging with redaction of tokens and passwords |
| dotenv | 18.0.10 | Load `backend/.env` and `.env.worktree` |
| jest (dev) | 30.5.2 | Unit and integration tests (native ESM) |
| supertest (dev) | 7.3.2 | HTTP integration tests against `createApp()` |
| cross-env (dev) | 10.1.0 | Set NODE_ENV/NODE_OPTIONS in npm scripts on Windows |

### frontend

| Package | Version | Why |
| ------- | ------- | --- |
| react, react-dom | 19.3.1 | UI |
| @reduxjs/toolkit | 2.16.0 | Redux store and RTK Query (server data, refresh on 401) |
| react-redux | 9.3.1 | React bindings for Redux |
| react-router | 8.5.3 | Routing |
| react-hook-form | 7.92.0 | Forms |
| @hookform/resolvers | 7.0.10 | `joiResolver` to use the shared Joi schemas in forms |
| @fontsource/inter | 5.3.0 | Inter (the Figma text-style font), self-hosted: only weights 400/500/600/700 imported in `main.jsx`. Replaces the Google Fonts link (added 2026-12-01, AUTH-001 review): no third-party request with the user's IP (privacy), works offline, and gives stable visual baselines. Font licence: SIL OFL 1.1 (in the package) |
| vite, @vitejs/plugin-react (dev) | 8.4.0, 6.3.0 | Dev server with `/api` proxy, and build |
| jest, babel-jest, @babel/core, @babel/preset-env, @babel/preset-react (dev) | 30.5.2, 30.5.2, 8.1.4, 8.1.4, 8.0.1 | Component tests; Babel only compiles JSX (native ESM) |
| jest-environment-jsdom (dev) | 30.5.2 | Browser-like DOM for tests |
| jest-fixed-jsdom (dev) | 0.0.11 | jsdom environment that keeps Node's fetch, Response and streams, which MSW needs (recommended by MSW) |
| @jest/globals (dev) | 30.5.2 | `jest.fn()` in ESM test files |
| @testing-library/react, /dom, /user-event, /jest-dom (dev) | 16.3.3, 10.4.2, 14.6.13, 8.0.0 | Render, interact and assert by role and label |
| msw (dev) | 3.0.8 | Mock the API in component tests with the real error contract |
| identity-obj-proxy (dev) | 3.0.0 | CSS module class names in tests |
| cross-env (dev) | 10.1.0 | NODE_OPTIONS for native ESM Jest on Windows |

### e2e

| Package | Version | Why |
| ------- | ------- | --- |
| @playwright/test | 1.65.1 | E2E tests (Chromium) |
| dotenv (dev) | 18.0.10 | Read `.env.worktree` for ports and URLs |

### Known audit warnings (2026-11-30)

`npm audit` reports moderate advisories only: in dev tooling (Jest internals via glob/minimatch, sequelize-cli via js-beautify) and in sequelize's `uuid` dependency (buffer bounds check in v3/v5/v6 when a buffer is passed; the app never does that). The suggested `npm audit fix --force` would downgrade sequelize to 3.x, so it was not applied. Recheck when sequelize releases a fix.
