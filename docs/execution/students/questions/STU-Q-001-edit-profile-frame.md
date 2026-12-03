# STU-Q-001: The "Edit profile" screen has no Figma frame

- **Status:** open (designer)
- **Blocks:** the edit screen only (not the database, the API or the other profile screens)
- **Asked by:** students session, 2026-12-03

## Context

The annotations of AD-STU-11, 15, 16 and 18 to 23 say "Edit profile → opens AD-STU-15 Personal details in edit mode". AD-STU-15 has only Default, Loading and Error, all read-only. Religion, admission date and medical note are shown there but are not in the registration wizard, so this screen is the only place to enter them.

What the frame needs (STU-BR-57 to 63):

- Editable: full name, date of birth, gender, blood group, nationality, mother tongue, religion, previous school, medical note, admission date.
- Read-only: admission number, roll number, class, address, emergency contact.
- The duplicate warning for a changed name or date of birth, with a way back and a way to save anyway.
- "Edit profile" is not shown to admissions officers or teachers, or for a student who left.

## Options

1. The designer adds AD-STU-15 in edit mode: Default, Field errors, Duplicate warning, Submitting, Success and Error (recommended, chosen).
2. Build it from the wizard's fields without Figma (rejected: the developer said not to invent the screen).

## Answer

Developer, 2026-12-03: "add the missing frame to the questions for the designer. Don't invent the screen." Waiting for the frame.
