# auth: execution board

Prefix `AUTH`. Branch `feature/auth`. Spec: [docs/modules/auth/README.md](../../modules/auth/README.md). Module docs: [docs/modules/auth/](../../modules/auth/). Rules: [issue-tracker.md](../../agents/issue-tracker.md).

## Tickets

| ID  | Title | Status | Blocked by |
| --- | ----- | ------ | ---------- |

Tickets are written in stage 5 (`/to-tickets`).

## Open questions

| ID | Question | Blocks |
| -- | -------- | ------ |
| [AUTH-Q-002](questions/AUTH-Q-002-forgot-reset-screens.md) | Forgot password and Set new password screens are not designed | reset frontend |
| [AUTH-Q-004](questions/AUTH-Q-004-platform-portal-design.md) | The super admin's platform portal login has no Figma frame | super admin frontend |

Answered or assumed: [AUTH-Q-005](questions/AUTH-Q-005-grandparent-relationship-value.md) (Grandmother/Grandfather everywhere), [AUTH-Q-001](questions/AUTH-Q-001-lock-duration-figma-copy.md) (lock is 5 minutes), [AUTH-Q-003](questions/AUTH-Q-003-landing-page-placeholder.md) (Home page placeholder).

## Decisions

| ID | Decision |
| -- | -------- |
| DEC-002 (project) | Many schools on one platform, found by subdomain |
| DEC-003 (project) | One account table for every sign-in identity |
| DEC-004 (project) | How the auth schema enforces its rules in MySQL |
