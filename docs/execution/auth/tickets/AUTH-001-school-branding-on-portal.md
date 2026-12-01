# AUTH-001: Show the school's branding on its portal

- **Status:** in-progress
- **Module:** auth
- **Blocked by:** None (can start immediately)
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-29, 30, 31, 37), §Interfaces; DEC-002; docs/modules/auth/db.md "Rules for services", "Notes for stage 4"; AUTH-Q-003
- **Figma:** AD-LOG-01 Login / Default (263:2)

## What to build

A person who opens a school's portal (`<slug>.<domain>`, or the configured default school in development) sees that school's login page: its logo, name, portal description with the current academic session (no label if there is none) and access note, next to the login card from Figma. The page gets this through a public branding endpoint that returns only those fields. An unknown or inactive school is refused by the API, and the page shows the app's existing not-found page (no new design). The login card is laid out as in Figma, but submitting it is AUTH-002.

This ticket also lays the shared groundwork the later tickets use: finding the school (or the platform portal) from the request host, the per-IP rate limit on the auth routes, log-only SMS and email senders (never real sending outside production), and the mapping of auth constraint and trigger errors to shared messages.

## Acceptance criteria

- [ ] The school is resolved from the host: `<slug>.<APP_BASE_DOMAIN>` gives that school, `admin.<APP_BASE_DOMAIN>` is the platform portal (no school), a bare host uses `DEFAULT_SCHOOL_SLUG` outside production only; an unknown, malformed or inactive slug resolves to no school.
- [ ] `GET /api/schools/current/branding` returns exactly the public branding fields of the contract (name, short name, logo, primary colour, portal description, access note, time zone, current academic session name or null) and nothing else.
- [ ] Errors: unknown or inactive school returns 404 `SCHOOL_NOT_FOUND`; the platform host returns 404 `SCHOOL_NOT_FOUND` for school branding.
- [ ] The auth routes have the per-IP limiter (`AUTH_RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW_MS`) and exceeding it returns 429 with the shared body.
- [ ] SMS and email senders exist behind small interfaces; in development and test they only write to the server log, and production refuses to start with the log-only senders.
- [ ] Constraint and trigger errors from the auth tables (`uq_*`, `chk_*`, `trg_*`) map to shared messages, never raw MySQL text.
- [ ] UI: AD-LOG-01 / Default is built from the Figma frame with Figma tokens and assets, using shared `components/ui` parts (logo, text input, password input with show/hide, checkbox, primary and tertiary buttons, the two-column auth layout), showing the branding from the API.
- [ ] UI: no session label when the school has no current academic session.
- [ ] UI: matches the Figma frame at 1440 and works at 1366x768, 1280x720 and 375x812 (brand panel stacks above the card on narrow screens), with no horizontal scroll.
- [ ] Tests: backend unit and supertest tests for host resolution, branding and 404; frontend RTL tests with MSW for the branded page and the not-found case; a Playwright test that opens /login and sees the seeded school's branding.

## Out of scope

- Submitting the login form, field validation messages, Loading/Error/Locked states (AUTH-002, AUTH-003).
- A "school not found" design (needs-design-answer in figma.md); the existing not-found page is used.
- The platform portal page (AUTH-009).

## Verification

<Filled when done.>
