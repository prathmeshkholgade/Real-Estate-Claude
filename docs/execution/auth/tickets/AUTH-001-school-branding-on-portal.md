# AUTH-001: Show the school's branding on its portal

- **Status:** done (2026-12-01)
- **Module:** auth
- **Blocked by:** None (can start immediately)
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-29, 30, 31, 37), §Interfaces; DEC-002; docs/modules/auth/db.md "Rules for services", "Notes for stage 4"; AUTH-Q-003
- **Figma:** AD-LOG-01 Login / Default (263:2)

## What to build

A person who opens a school's portal (`<slug>.<domain>`, or the configured default school in development) sees that school's login page: its logo, name, portal description with the current academic session (no label if there is none) and access note, next to the login card from Figma. The page gets this through a public branding endpoint that returns only those fields. An unknown or inactive school is refused by the API, and the page shows the app's existing not-found page (no new design). The login card is laid out as in Figma, but submitting it is AUTH-002.

This ticket also lays the shared groundwork the later tickets use: finding the school (or the platform portal) from the request host, the per-IP rate limiter for the auth routes (attached in AUTH-002), log-only SMS and email senders (never real sending outside production), and the mapping of auth constraint and trigger errors to shared messages.

## Acceptance criteria

- [x] The school is resolved from the host: `<slug>.<APP_BASE_DOMAIN>` gives that school, `admin.<APP_BASE_DOMAIN>` is the platform portal (no school), a bare host uses `DEFAULT_SCHOOL_SLUG` outside production only; an unknown, malformed or inactive slug resolves to no school.
- [x] `GET /api/schools/current/branding` returns exactly the public branding fields of the contract (slug, name, short name, logo URL, primary colour, portal description, access note, current academic session name or null) and nothing else. (Time zone is not part of the public contract; the server uses it for the unlock time in AUTH-003.)
- [x] Errors: unknown or inactive school returns 404 `SCHOOL_NOT_FOUND`; the platform host returns 404 `SCHOOL_NOT_FOUND` for school branding.
- [x] The per-IP auth limiter (`AUTH_RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW_MS`, keyed on `req.ip` per `TRUST_PROXY`) is built and tested, and exceeding it returns 429 with the shared body. It is attached to the sign-in routes in AUTH-002 (moved there by the review, 2026-12-01: no sign-in route exists in this ticket).
- [x] SMS and email senders exist behind small interfaces; in development and test they only write to the server log, and production refuses to start with the log-only senders.
- [x] Constraint and trigger errors from the auth tables (`uq_*`, `chk_*`, `trg_*`) map to shared messages, never raw MySQL text.
- [x] UI: AD-LOG-01 / Default is built from the Figma frame with Figma tokens and assets, using shared `components/ui` parts (logo, text input, password input with show/hide, checkbox, primary and tertiary buttons, the two-column auth layout), showing the branding from the API.
- [x] UI: no session label when the school has no current academic session.
- [x] UI: matches the Figma frame at 1440 and works at 1366x768, 1280x720 and 375x812 (brand panel stacks above the card on narrow screens), with no horizontal scroll.
- [x] Tests: backend unit and supertest tests for host resolution, branding and 404; frontend RTL tests with MSW for the branded page and the not-found case; a Playwright test that opens /login and sees the seeded school's branding.

## Out of scope

- Submitting the login form, field validation messages, Loading/Error/Locked states (AUTH-002, AUTH-003).
- A "school not found" design (needs-design-answer in figma.md); the existing not-found page is used.
- The platform portal page (AUTH-009).

## Verification

### Backend (2026-12-01, `developer` agent; frontend and Playwright parts still to do)

Test cases AUTH-TC-069..080 in [TEST-CASES.md](../TEST-CASES.md). `npm test -w backend`: 10 suites, 161 tests, all pass (89 before, 72 new).

| Test file | Tests | Covers |
| --------- | ----- | ------ |
| `backend/src/modules/auth/__tests__/portal.test.js` | 25 | Host → portal parsing (AUTH-TC-069, 073) |
| `backend/src/modules/auth/__tests__/schools.routes.test.js` | 17 | Portal middleware with the DB, branding body, 404 `SCHOOL_NOT_FOUND`, trust proxy on/off (AUTH-TC-070..073, 075) |
| `backend/src/middlewares/__tests__/rateLimiter.test.js` | 3 | 429 shared body, `authLimiter` settings, raised test limit (AUTH-TC-074) |
| `backend/src/modules/auth/__tests__/auth.senders.test.js` | 5 | Log-only senders, production refuses to start (AUTH-TC-076, 077) |
| `backend/src/modules/auth/__tests__/auth.dbErrors.test.js` | 18 | Constraint/trigger mapping, real uq/chk/trg errors from the `_test` DB (AUTH-TC-079, 080) |
| `backend/src/config/__tests__/env.test.js` | +4 (11) | `TRUST_PROXY`, empty `DEFAULT_SCHOOL_SLUG` (AUTH-TC-075, 078) |

Built: `backend/src/modules/auth/` (`portal.middleware.js`, `schools.routes.js` / `.controller.js` / `.service.js` / `.repository.js`, `auth.senders.js`, `auth.dbErrors.js`); `GET /api/schools/current/branding` mounted in `routes/index.js`; `createRateLimiter` in `middlewares/rateLimiter.js`; `TRUST_PROXY` in `config/env.js`, applied in `app.js`; `server.js` calls `getSenders()` before connecting. Response as in the README contract: `{ slug, name, shortName, logoUrl, primaryColor, portalDescription, accessNote, currentSession: { name } | null }`.

Open for the lead or developer:
- Time zone: the criterion originally listed it by mistake; the binding contract has no `timeZone`, and the criterion was corrected by the lead (2026-12-01).
- `logoUrl` is `/uploads/<logo_path>` (assumed); nothing serves uploads yet and no school has a logo.
- `authLimiter` is ready but on no route yet (sign-in routes start in AUTH-002).
- Unique-key conflicts use `commonMessages.conflict` on the field until a form for those fields adds its own wording.

### Frontend (2026-12-01, `ui-implementer` agent; Playwright spec still to do)

Test cases AUTH-TC-081..092 in [TEST-CASES.md](../TEST-CASES.md). `npm test -w frontend`: 5 suites, 24 tests, all pass (12 before, 12 new). `npm run check` passes (see the agent report).

| Test file | Tests | Covers |
| --------- | ----- | ------ |
| `frontend/src/modules/auth/pages/Login/__tests__/Login.test.jsx` | 12 | Branded page with every field, logo vs fallback mark, no session label, 404 → NotFound, loading state, roles and labels, keyboard order, password show/hide, submit not wired (AUTH-TC-081..090) |
| manual, Playwright chromium against `npm run dev` | – | Figma comparison at 1440 × 1000 and the responsive sizes (AUTH-TC-091, 092) |

Built: Figma tokens in `frontend/src/styles/tokens.css`; icons in `frontend/src/assets/auth/`; shared `components/ui/` (`AuthLayout`/`AuthCard`, `BrandLogo`, `TextInput`, `PasswordInput`, `Checkbox`, `Button` with `PrimaryButton`/`TertiaryButton`); `getBranding` in `frontend/src/modules/auth/api/authApi.js`; `SchoolBrand` components; the page `frontend/src/modules/auth/pages/Login/` at `/login` (`app/routes.jsx`). The form uses react-hook-form with `joiResolver(loginSchema, VALIDATION_OPTIONS)`; submit does nothing until AUTH-002.

Screenshots in [`../screenshots/AUTH-001/`](../screenshots/AUTH-001/): `figma-AD-LOG-01-default-1440x1000.png` (Figma 263:2), `login-1440x1000-filled.png` (same sample values as Figma), `login-1440x1000.png` (empty form), `login-1366x768.png`, `login-1280x720.png`, `login-1024x768.png`, `login-768x1024.png`, `login-375x812.png`.

| Size | Result |
| ---- | ------ |
| 1440 × 1000 | Matches Figma: brand panel 560 × 1000, card at (780, 235) 440 × 530, texts, colours, icons and spacing the same. 1.4 % of pixels differ, all text anti-aliasing (Figma vs Chromium, ≤ 1 px). |
| 1366 × 768, 1280 × 720, 1024 × 768 | Two columns (brand panel 40 %), card centred, no scroll. |
| 768 × 1024 | Brand panel stacked above the card, no scroll. |
| 375 × 812 | Stacked, no horizontal scroll; the content is 918 px tall, so the page scrolls vertically. |

Differences left and why:
- The Figma annotation markers 1–5 are not part of the UI.
- The real form starts empty and unticked; Figma shows sample values.
- The school's `primaryColor` is not applied: Figma uses fixed brand tokens (#17365D panel, #2563EB mark and button). Open design question in figma.md.
- "Hide password" uses the same eye icon (Figma has no eye-off).
- Inter is loaded from Google Fonts (`frontend/index.html`); offline it falls back to the system font.
- Not done here: the Playwright test that opens /login and sees the seeded branding (ticket criterion), and `toHaveScreenshot` visual tests.

### E2E (2026-12-01, Playwright, `/playwright-e2e`)

Test cases AUTH-TC-093..100 in [TEST-CASES.md](../TEST-CASES.md). `npm run test:e2e`: 11 tests (8 new, 3 smoke), all pass, run twice in a row.

| Test file | Tests | Covers |
| --------- | ----- | ------ |
| `e2e/tests/auth/branding.spec.js` | 8 | Seeded Greenfield branding and login card on `/login` (AUTH-TC-093), branding API through the proxy (094), no session label for a school without a current session (095), unknown school → NotFound (096), `toHaveScreenshot` full page + no horizontal scroll at 1440 × 1000, 1366 × 768, 1280 × 720, 375 × 812 (097..100) |

Data: `e2e/global-setup.js` (Playwright `globalSetup`) refuses anything but the `*_test` DB, then with `NODE_ENV=test` runs sequelize-cli `db:create`, `db:migrate`, `db:seed:all` (reference), and undoes then re-runs the Greenfield sample seeder and the e2e fixture seeder `e2e/fixtures/seeders/20261201120000-e2e-no-session-school.cjs` (an active school with no current session), so each run starts from the same rows. The API web server gets `DEFAULT_SCHOOL_SLUG=greenfield`, `APP_BASE_DOMAIN=localhost` and `AUTH_RATE_LIMIT_MAX=10000` in `e2e/playwright.config.js` only.

Built: page object `e2e/pages/auth/LoginPage.page.js`; `e2e/fixtures/portal.js` (asks the API with a chosen `Host`, and routes the page's branding request to the real API as another school, since the Vite proxy always sends `localhost`); baselines in `e2e/tests/auth/branding.spec.js-snapshots/` (`login-<w>x<h>-chromium-win32.png`), created after checking that the 1440 × 1000 one equals the Figma-verified screenshot of the frontend stage.

Open:
- Baselines are Chromium on Windows; another OS (CI on Linux) needs its own.
- Inter is loaded from Google Fonts; an offline run may fail the visual tests.
- A real `<slug>.localhost` page load (without request routing) is not tested: the Vite proxy rewrites the host.

### Review fixes (2026-12-01, `developer` agent)

Test cases AUTH-TC-101..112 added and AUTH-TC-071, 074, 079, 088, 090, 095..099 changed in [TEST-CASES.md](../TEST-CASES.md). `npm test`: shared 141, backend 11 suites / 180 tests (161 before), frontend 5 suites / 28 tests (24 before), all pass. `npm run test:e2e`: 12 tests (9 auth + 3 smoke), all pass, twice in a row. `npm run check` passes.

| # | Finding | Fix | Tests |
| - | ------- | --- | ----- |
| 1 | Dev subdomains showed the default school (Vite `changeOrigin: true`) | `changeOrigin: false` in `frontend/vite.config.js` (Vite's default `allowedHosts` already accepts `*.localhost`); `serveBrandingAs` removed, the e2e opens `http://<slug>.localhost:<web port>/login` for real | AUTH-TC-095, 096, 105 |
| 2 | Limiter not on any auth route | Criterion reworded (built and tested here, attached in AUTH-002) and added to AUTH-002; per-IP key tests with trust proxy off/on | AUTH-TC-074 (wording), 101 |
| 3 | Branding failures other than 404 | Query asked again on every mount (`refetchOnMountOrArgChange`), 5xx/network retried twice (0.5 s, 1 s), 4xx final; empty brand panel kept (no design; design question in figma.md) | AUTH-TC-110, 111 |
| 4 | Inter from Google Fonts | `@fontsource/inter` 400/500/600/700 imported in `main.jsx`, links removed from `index.html`, recorded in DEPENDENCIES.md. Baselines 1440/1366/1280 updated (4–6 px of glyph anti-aliasing, layout identical); 375 unchanged; `screenshots/AUTH-001/login-1440x1000.png`, `-1366x768`, `-1280x720` re-captured from the new baselines | AUTH-TC-097..099 |
| 5 | X-Forwarded-Host comment; overwrite rule; FK case | Comment corrected (first value as sent; proxy must overwrite, never append) in `portal.middleware.js`, `env.example`, ARCHITECTURE; test pinning Express's behaviour; real MySQL 1452 case | AUTH-TC-102, 104 |
| 6 | No `requireSchoolPortal` | Added in `portal.middleware.js`, used on the branding route; ARCHITECTURE rule: reset/invitation links from `school.slug` + `APP_BASE_DOMAIN`, never `req.host` | AUTH-TC-103, 072 |
| 7 | env defaults | `APP_BASE_DOMAIN` required in production; `DEFAULT_SCHOOL_SLUG` refuses `admin`/`www`/`api` from the one `RESERVED_SLUGS` in `backend/src/modules/auth/portal.constants.js` (also used by the resolver) | AUTH-TC-106 |
| 8 | Changing "Hide password" label | Fixed name "Show password" + `aria-pressed` | AUTH-TC-088 |
| 9 | Invented "Session {name}" copy | Removed: no description means no description line; design question in figma.md | AUTH-TC-090, 109 |
| 10 | Long texts could clip | `overflow-wrap: anywhere` on name, description, access note, wordmark (no more ellipsis) and the card subtitle | AUTH-TC-112 (manual) |
| 11 | `uq_roles_code` / `uq_permissions_code` as 409 | Now 500 `INTERNAL_ERROR` (seeded reference data) | AUTH-TC-079 |
| 12 | DB errors in logs | `serializeError` in `backend/src/utils/logger.js` for the app logger and `pino-http` (which otherwise replaces it) | AUTH-TC-107 |
| 13 | Logo URL to nothing | `logoUrlOf` returns `null` until uploads are served (TODO in ARCHITECTURE); `BrandLogo` falls back to the letter mark on `onError` | AUTH-TC-071, 108 |
| 14 | E2E could reuse a running API | `reuseExistingServer: false` for the API (web server reuse kept: no test-only env); ARCHITECTURE note that the Greenfield undo in global setup must grow with later tickets | e2e runs |
| 15 | Docs-only notes | Log-only senders exception (ARCHITECTURE, `.claude/rules/security.md`); env schema is the only Joi schema in `backend/` (`.claude/rules/validation.md`); in-memory rate-limit store per instance (ARCHITECTURE) | – |

The "Open" notes above about Google Fonts, the `logoUrl` assumption, request routing for other schools and the missing real subdomain test are superseded by these fixes. Still open: the design questions in figma.md (school colour, eye-off icon, branding failed state, session without description); baselines are Chromium on Windows only; a shared rate-limit store before running several API instances.
