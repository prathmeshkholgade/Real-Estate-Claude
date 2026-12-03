# School management platform

A platform that many schools use to run their administration: staff sign in to their own school's portal to manage students, parents and school life.

Domain terms only, no implementation detail. Format: `.claude/skills/domain-modeling/GLOSSARY-FORMAT.md`.

## Schools and people

**School**:
One school that uses the platform, with its own subdomain, branding, staff, students and parents (for example Greenfield International School).
_Avoid_: tenant, organisation, client, institute

**Platform**:
The product as a whole, above every school. Only the super admin works at this level.
_Avoid_: system, app (when meaning the whole product)

**Branding**:
A school's name, short name, logo, colours, portal description and access note, shown on its login page and in its apps.
_Avoid_: theme, white-label

**Staff member**:
A person who works at a school and signs in to its web portal (principal, school admin, office staff, admissions officer, accountant, teacher).
_Avoid_: employee, admin (as a general word), user (when the role matters)

**Super admin**:
A platform operator who signs in on the separate platform portal and belongs to no school.
_Avoid_: root, platform admin, system admin

**Parent**:
A person linked to one or more students of a school who may get access to the parent app. Grandparents and other guardians are parents too.
_Avoid_: customer, family member

**Guardian**:
A parent seen from a student's side: the parent linked to that student, with a relationship (Mother, Father, Guardian, Grandmother, Grandfather).
_Avoid_: contact, relative

**Primary contact**:
The one guardian of a student who receives all school messages for that student.
_Avoid_: main parent, default guardian

**Student**:
A child enrolled at a school, identified by an admission number.
_Avoid_: pupil, learner, child (in data)

**Admission number**:
A student's unique, generated number at a school (for example GIS-2019-0142). It cannot be edited.
_Avoid_: student ID, enrolment number, roll number

**Roll number**:
A student's number within their section, at most the section's capacity.
_Avoid_: admission number

**Staff ID**:
A staff member's code at a school (for example GIS-STF-0042), which they can use instead of their email to sign in.
_Avoid_: employee number, username

**Academic session**:
A school year such as 2026–2027, within which students are admitted, placed in classes and promoted.
_Avoid_: session (alone), term, academic year (in data)

## Access

**Account**:
The sign-in identity of one person at one school (or on the platform), holding their email or staff ID, password, mobile number, roles and status.
_Avoid_: login, profile, user record

**Role**:
A named job at a school that decides which modules and actions an account may use (for example principal, accountant, teacher).
_Avoid_: group, user type, profile

**Permission**:
One action a role may take in one module (for example "view students").
_Avoid_: right, privilege, access

**Admin role**:
A role that must pass two-step verification at every sign-in: super admin, principal and school admin.
_Avoid_: privileged role

**Portal**:
A web front door for signing in: a school's portal on its own subdomain (staff only), or the platform portal (super admin only).
_Avoid_: website, dashboard, admin panel

**Two-step verification**:
A second sign-in step for admin roles: after the right password, the person types a 6-digit verification code sent to their mobile by SMS.
_Avoid_: MFA, 2FA, OTP (in user-facing words)

**Verification code**:
The 6-digit, single-use code sent by SMS during two-step verification. It works for 5 minutes.
_Avoid_: OTP, PIN, token

**Sign-in session**:
The time a person stays signed in on one device after signing in, until they log out, it expires or it is ended for security.
_Avoid_: session (alone), login (as a noun)

**Keep me logged in**:
A choice on the login page that makes the sign-in session last 30 days on that device instead of ending when the browser closes.
_Avoid_: remember me, stay signed in

**Locked account**:
An account that cannot sign in for a short time after too many wrong passwords in a row. It unlocks by itself or when the password is reset.
_Avoid_: blocked, suspended, disabled (these mean something else)

**Disabled account**:
An account that an administrator has switched off. It cannot sign in until it is made active again.
_Avoid_: blocked, deleted, locked, inactive

**Password reset**:
Setting a new password through a single-use link sent by email after the person asks for it with "Forgot password?".
_Avoid_: password recovery, forgot password (as the name of the result)

**Security event**:
A recorded sign-in related happening on an account, such as a failed password, a lock, a verification code sent or a logout.
_Avoid_: audit log entry, activity
