# Project Overview

## Name

School management platform (working name; repository and npm packages are named `real-estate`, kept as they are). The Figma sample school is "Greenfield International School".

## Purpose

Many schools run their administration on one platform. Each school has its own portal on its own subdomain with its own branding. Staff sign in safely and manage students, parents and school life according to their role. Parents and students will later use mobile apps.

## Users and roles

Roles exist from the start (seeded), each with module-based permissions (see `docs/modules/auth/README.md`):

- Super admin: runs the platform; signs in on the separate platform portal; belongs to no school.
- Principal: everything in their school.
- School admin: everything in their school except platform settings.
- Office staff: day-to-day office work.
- Admissions officer: registers and imports students, handles documents.
- Accountant: fees and accounts (fees module later).
- Teacher: sees only the students of the classes they teach.
- Parent: sees only their own linked children (parent mobile app, later).
- Student: sees only their own record (student app, later).

Only staff roles sign in to the web portals.

## Modules

Source: Figma file `xDYOVupqR2rj80pAQUKnfS`, page "04 - School Administration".

| Module | Prefix | Figma section | Status |
| ------ | ------ | ------------- | ------ |
| auth (authentication + authorization, schools and branding) | AUTH | "Log in flow" (306:23601), AD-LOG-01..02 | Done on `feature/auth` (2026-12-03), not in `testing` yet; 4 screens wait for Figma |
| students | STU | "Students" (306:23603), AD-STU-01..24 | Planned (after auth is in `testing`) |
| parents | PAR | "Parents" (306:23604), AD-PAR-01..05 | Planned (after auth is in `testing`) |

Modules linked in Figma but not planned yet: Dashboard (AD-DSH-01), Classes & sections, Attendance, Homework, Examinations, Results, Transportation, Fees, Documents, Communication, User management, Roles & permissions (screens), School settings, Profile & settings.

## Scope

### In scope

- Many schools on one platform, each with its own subdomain and branding.
- Staff sign-in with email or staff ID and password, two-step verification for admin roles, account lockout, "Keep me logged in", forgot and reset password, logout.
- Roles and module-based permissions for every role, from the start.
- Students and parents modules (planned, after auth).

### Out of scope (for now)

- Public sign-up and email verification (accounts are created by school administrators).
- Parent and student mobile apps, and their phone-number sign-in.
- A real SMS or email provider (codes and links are written to the server log in development).

## Constraints

- Stack is fixed (DEC-001). UI must match Figma exactly.
- India first: Indian mobile numbers (10 digits, stored with +91), dates shown as D Mon YYYY.
- Personal data of children and parents: keep only what is needed, never in logs.

## Success criteria

- Staff of a school can sign in on their school's branded portal, admin roles pass two-step verification, and each role sees only what it may.
- Later modules (students, parents, others) plug into the same accounts, roles and permissions without schema changes to auth.
