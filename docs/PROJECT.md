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
| auth (authentication + authorization, schools and branding) | AUTH | "Log in flow" (306:23601), AD-LOG-01..02 | Done and merged into `testing` (2026-12-03); 4 screens wait for Figma |
| students | STU | "Students" (306:23603), AD-STU-01..24 | In progress on `feature/students` (stage 1) |
| classes & sections | – | "Classes & sections" (394:54237), AD-CLS-01..02 | **Next module after students.** A real school cannot go live without it: no other screen creates grades and sections, and students are registered into a section |
| parents | PAR | "Parents" (306:23604), AD-PAR-01..05 | Planned (its tables are created by students, DEC-006) |

Modules linked in Figma but not planned yet: Dashboard (AD-DSH-01), Attendance, Homework, Examinations, Results, Transportation, Fees, Documents, Communication, User management, Roles & permissions (screens), School settings, Profile & settings.

## Scope

### In scope

- Many schools on one platform, each with its own subdomain and branding.
- Staff sign-in with email or staff ID and password, two-step verification for admin roles, account lockout, "Keep me logged in", forgot and reset password, logout.
- Roles and module-based permissions for every role, from the start.
- Students (in progress), classes & sections, and parents modules.

### Out of scope (for now)

- Public sign-up and email verification (accounts are created by school administrators).
- Parent and student mobile apps, and their phone-number sign-in.
- A real SMS or email provider (codes and links are written to the server log in development).

## Go-live conditions

No real school goes live before all of these are ready (developer, 2026-12-03):

- **Classes & sections**: the only screens that create grades and sections.
- **Promotion** (students module, AD-STU-09 and 10): without it nobody can move students into the next academic session. It waits for the Results and Fees modules.
- **User management**: schools need a way to create staff accounts, because every section needs a class teacher.
- **Re-admission**: a transfer cannot be cancelled after the last day, so a family that changes its mind, or a transfer entered by mistake, cannot be corrected without it.
- **Parents**: until it exists, a school cannot fix a parent's wrong phone number or unlink a wrongly linked parent.
- **Academic sessions**: a school needs a way to create its sessions and set the current one. Today only the sample data creates them, and no planned module does.
- **The first-password screen**: new staff set their password from an emailed link, and that screen is not designed yet (AUTH-Q-002).
- **Uploading optional documents on the profile** (report card, medical fitness certificate): needs an upload control with a type choice, which is not designed yet (STU-Q-006).
- **Real SMS and email providers**: only log-only senders exist, and the API refuses to start in production with them.

Open decision (not taken yet): wait for the full promotion, after Results and Fees, or build a simpler promotion without their checks if a school must go live sooner.

## Constraints

- Stack is fixed (DEC-001). UI must match Figma exactly.
- India first: Indian mobile numbers (10 digits, stored with +91), dates shown as D Mon YYYY.
- Personal data of children and parents: keep only what is needed, never in logs.

## Success criteria

- Staff of a school can sign in on their school's branded portal, admin roles pass two-step verification, and each role sees only what it may.
- Later modules (students, parents, others) plug into the same accounts, roles and permissions. They never change auth's columns, rows, rules or its migration. A new migration may add a unique index to an auth table, so that another table can point to it inside the same school (developer, 2026-12-03: `users` and `academic_sessions`).
