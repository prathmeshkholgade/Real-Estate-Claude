# AUTH-005: Keep staff signed in, refresh and log out

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-002
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-19..23, 36, 37), §Interfaces; docs/ARCHITECTURE.md §Request flow
- **Figma:** none (no visible screen; logout control placement follows the existing Home placeholder, AUTH-Q-003)

## What to build

While a signed-in person uses the app, the frontend silently renews the access token with the refresh cookie, and after a page reload the session is restored from the cookie. Every refresh replaces the refresh token; reusing a replaced token is treated as theft and ends that sign-in session. Logout ends the current sign-in session only. A refresh fails if the account was disabled or lost its staff roles, or the session passed its 12 h / 30 day end.

## Acceptance criteria

- [ ] `POST /api/auth/refresh` with a valid cookie returns a new access token and user, and rotates the cookie; the old token is stored as replaced.
- [ ] Reusing a replaced refresh token revokes the whole sign-in session and records a "refresh token reuse" event; the response is 401 `SESSION_EXPIRED`.
- [ ] Refresh fails with 401 `SESSION_EXPIRED` when the cookie is missing or unknown, the session expired or was revoked, the account is disabled, or it has no staff role.
- [ ] The session end never moves on refresh (12 h or 30 days from login).
- [ ] `POST /api/auth/logout` revokes the current session, clears the cookie, records a logout event and returns 204; other devices stay signed in.
- [ ] The refresh token never appears in a response body or log.
- [ ] Frontend: one shared refresh for parallel 401s, retry once, log out if it fails; never refresh on the public auth routes; the session is restored on reload.
- [ ] Tests: service unit tests (rotation, reuse); supertest; RTL/MSW for the shared refresh; Playwright: reload keeps the person signed in, logout signs them out.

## Out of scope

- Ending all sessions on password reset (AUTH-007). Route protection and /me (AUTH-006).

## Verification

<Filled when done.>
