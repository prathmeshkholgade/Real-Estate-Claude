# Requirements

Project-wide requirements. Module requirements go in `docs/modules/<module>/README.md`.

## Confirmed requirements

- The platform serves many schools. Every school-owned record belongs to exactly one school (developer, 2026-11-30, DEC-002).
- A school's portal is found by its subdomain (`<school>.<domain>`); the super admin uses a separate platform portal (developer, 2026-11-30, DEC-002).
- One account table holds every sign-in identity (staff now; parents and students later), linked from their profile records (developer, 2026-11-30, DEC-003).
- Only staff roles sign in on the web (developer, 2026-11-30).
- No public sign-up; no email verification for now (developer, 2026-11-30).
- All roles and their module-based permissions exist from the start (developer, 2026-11-30).
- SMS and email providers are not chosen yet: in development the code or link is written to the server log (developer, 2026-11-30).
- A school's branding and its academic sessions are stored per school; branding is readable without signing in (developer, 2026-11-30).
- No real school goes live before every condition in `docs/PROJECT.md`, "Go-live conditions", is met (developer, 2026-12-03).
- A mobile number is required for a student's primary contact and for every guardian with parent app access, and is optional for other guardians. A number is unique per school among parents (developer, 2026-12-03).

## Assumptions

- Until the Dashboard (AD-DSH-01) exists, a successful login opens the existing Home page (reversible; AUTH-Q-003).
- Indian mobile numbers only for now (+91, 10 digits); other countries can be added later (reversible).

## Open questions

- Product name (the repository is named `real-estate`, the product is a school platform).
- See `docs/execution/auth/README.md` for the auth module's open questions.

## Non-functional requirements

- Performance: login and refresh respond within 500 ms at the 95th percentile excluding SMS/email delivery (target, to confirm).
- Security and privacy: passwords hashed with bcrypt; codes and tokens stored only as hashes; no secrets or personal data in logs; rate limits on every sign-in route; security events kept 1 year.
- Accessibility: WCAG 2.1 AA for every page (labels, error messages linked to fields, keyboard reachable).
- Supported browsers and devices: current Chrome, Edge, Firefox and Safari; pages responsive from 375 px up to the 1440 px Figma frame.
