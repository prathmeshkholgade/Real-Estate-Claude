# Architecture and Product Decisions

Use one entry per meaningful decision that changes more than one module. Decisions inside one module go in `docs/execution/<module>/decisions/`.

## DEC-NNN: [Decision title]

- Status: Proposed | Accepted | Superseded by DEC-NNN
- Date: YYYY-MM-DD
- Context: [Why this needs deciding]
- Decision: [What we do]
- Alternatives considered: [Option (why not)]
- Consequences/trade-offs: [What this costs or makes harder]

## DEC-001: Project stack

- Status: Accepted
- Date: 2026-11-30
- Context: The stack must be fixed before the foundation (SETUP.md step 2b) so every rule, skill and module uses the same tools.
- Decision: The default stack in `CLAUDE.md`, confirmed by the developer without changes. JavaScript (ESM) everywhere, npm workspaces `shared/`, `backend/`, `frontend/`, `e2e/`. Backend: Node.js 24 + Express 5, MySQL 8 (8.0.16+, target 8.4 LTS) with Sequelize, mysql2 and sequelize-cli; all backend code (routes, controllers, services, models, migrations, seeders) under `backend/src/`. Auth: JWT access token (Bearer header) + refresh token (httpOnly cookie, rotated, stored hashed, reuse detection), bcryptjs, roles and permissions via `authenticate`/`authorize`. Frontend: React + Vite, Redux Toolkit + RTK Query, React Router, react-hook-form, plain CSS with tokens from Figma. Validation: Zod in `@real-estate/shared`. Tests: Jest (+ supertest, React Testing Library, MSW), Playwright.
- Alternatives considered: TypeScript (not wanted); Tailwind or MUI (harder to match Figma exactly); Axios + thunks instead of RTK Query (more hand-written code, no built-in refresh-on-401); access token only (no safe persistent login or revocation).
- Consequences/trade-offs: No compile-time types, so validation at boundaries (Zod) and tests carry that weight. Migrations are `.cjs` because the backend package is ESM.
