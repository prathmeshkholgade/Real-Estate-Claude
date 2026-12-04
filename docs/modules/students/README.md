# students: the student record

> **Status: stage 1 (spec) and stage 2 (pages) approved, stage 3 (database design) approved, all on 2026-12-03. Stage 4 (API contract) of part 1 approved on 2026-12-04.** The spec includes the rules added after stage 1: STU-BR-57 to 93.

Prefix `STU`. Branch `feature/students`. Board: [docs/execution/students/](../../execution/students/README.md).

Sources: Figma file `xDYOVupqR2rj80pAQUKnfS`, section "Students" (306:23603: 00 Cover, Connections, 99 Spec, Flow, AD-STU-01 to AD-STU-24 and their annotations); the Parents (306:23604) and Classes & sections (394:54237) specs, because this module creates their tables; and the developer's answers on 2026-12-03. "R1-Qn" and "R2-Qn" are the questions of grilling rounds 1 (Q1 to Q13) and 2 (Q14 to Q32). Figma IDs (V-STU-, BR-STU-, V-PAR-, BR-PAR-, V-CLS-, BR-CLS-) are kept so rules can be traced. Every difference from Figma is in "Differences from Figma".

## Purpose and users

Staff of a school register students, place them in a class, keep their details, guardians and documents, and record when they leave.

| Who | May do | Permission (seeded by auth) |
| --- | ------ | --------------------------- |
| Principal, school admin | Everything | all `students.*`, `parents.*` |
| Admissions officer | View, register, import, export, manage documents | `students.view`, `create`, `import`, `manage_documents`, `parents.view`, `create` |
| Teacher | View the students of the section where they are class teacher: profile, contacts, medical note. No changes, no document files, no export | `students.view`, `parents.view` |
| Office staff, accountant | Nothing yet | none |

## Scope

### In scope

- Student list with search, grade, section and status filters, sorting and export (AD-STU-01).
- Registration in 5 steps, with drafts and the duplicate warning (AD-STU-02 to 07).
- Bulk import from CSV (AD-STU-08).
- Profile: Overview (key details and guardians only), Personal details, Guardians, Academics (session, class, class teacher and status only), Documents (AD-STU-11, 15, 16, 18, 23, 24).
- Change of class or section (AD-STU-12).
- Transfer out: schedule, confirm, cancel, transfer certificate (TC) number (AD-STU-13, 14).
- Link an existing parent (AD-STU-17).
- Edit a student: backend and API now, the screen when its frame exists (STU-Q-001).
- Change a linked guardian's relationship, or make them the primary contact: backend and API now, the controls when they are designed (STU-Q-006).
- Tables this module creates for other modules too (DEC-006): `grades`, `sections`, `student_enrolments`, `parents`, `student_guardians`. Grades and sections get read-only endpoints and sample data here, no screens (R1-Q1).

### Out of scope, waiting for another module

| What | Waits for |
| ---- | --------- |
| Creating and editing grades and sections (AD-CLS-01, 02) | Classes & sections, the next module |
| Parent screens (AD-PAR-01 to 05), "Register a new parent", "View parent profile", choosing who has app access | Parents |
| Correcting a parent's own details: name, mobile, email, occupation, address (edit mode of AD-PAR-03) | Parents (STU-BR-66) |
| Unlinking a wrongly linked parent (AD-PAR-04) | Parents (STU-BR-67) |
| Promotion (AD-STU-09, 10), fee holds (BR-STU-06) and Q-STU-01 | Results and Fees. The tables support promotion now (R1-Q5) |
| Attendance, Homework, Examinations and Transport tabs, cards, columns and filters | Their modules (R1-Q3) |
| Transport in registration and import | Transportation (R1-Q4) |
| Checking fees before a transfer | Fees (R1-Q6) |
| The TC file and its preview | Documents (R1-Q6) |
| "Message guardians" and "Message" | Communication (R1-Q3) |
| App invitations, parent accounts, SMS and notifications | Parent app, Notifications (R1-Q8, R2-Q18) |
| Re-admitting a student who left, also after a transfer entered by mistake (it cannot be cancelled after the last day, STU-BR-47) | Later, and a go-live condition (developer, 2026-12-03). It needs no table change now (R2-Q27) |

Parts that wait are hidden, not shown disabled (R1-Q3).

## User workflows

1. **Find a student.** Staff open Students, search by name or admission number, filter by grade, section and status, and sort by column. A row opens the profile. With no students yet the page offers registration; with no match it offers to clear the filters.
2. **Register a student.** Staff fill in student details, guardians, class and section, and documents, then check everything on Review and choose Register. The student gets an admission number and a roll number, and the success page shows both and the documents still missing.
3. **Save and continue a draft.** From any step, staff choose Save as draft and return to the list. Later they, or a colleague, open it with the Drafts filter or from the duplicate warning.
4. **Duplicate warning.** After step 1, if the name and date of birth are already known, the page says so. Staff open the existing record or continue.
5. **Import students.** Staff download the template, upload the CSV, choose the academic session and check the file. The page lists every row to fix. They upload a fixed file or import only the valid rows, then see the result and can download the error report. They may leave the page while it works.
6. **Change class or section.** Staff choose a grade, a section with a free seat and the date it takes effect. The profile shows the coming move, which can be undone until that date.
7. **Transfer out.** Staff enter the last day, reason, optional new school and whether a TC is issued, then confirm. The profile shows the leaving date. The transfer can be cancelled up to and including the last day.
8. **Link a guardian.** On the Guardians tab staff find a registered parent by mobile, name or email, choose the relationship, and may make them the primary contact.
9. **Manage documents.** Staff upload, replace, verify or delete documents. Missing documents are listed.
10. **Edit a student.** A principal or school admin opens Edit profile, corrects the details and saves. If the new name and date of birth match another record, a warning appears first; they go back or save anyway.
11. **Correct a guardian link.** On the Guardians tab a principal or school admin changes a guardian's relationship, or makes another linked guardian the primary contact.

## Business rules

General

- STU-BR-01: Students are shown as "Aarav Sharma · Grade 7 B" everywhere (BR-STU-01). "Class" always means grade plus section (R1-Q2).
- STU-BR-02: Every record belongs to one school, taken from the signed-in account, never from the request (DEC-002, AUTH-BR-35).
- STU-BR-03: A teacher sees only students of the section where they are class teacher (BR-STU-04, R1-Q13): profile, contacts and medical note. A teacher cannot open document files, export or change anything (R2-Q15). A teacher sees the list of documents with their status (approved with stage 1).
- STU-BR-04: Opening a document file needs `students.manage_documents`. Exporting needs `students.create`. An export has the list's columns only: name, admission number, class, guardian, mobile (R2-Q15).
- STU-BR-05: Names are compared ignoring capital letters and extra spaces, wherever this spec compares names (R1-Q10, R2-Q22).

Grades and sections

- STU-BR-06: The grades are Nursery, KG1, KG2 and Grade 1 to Grade 12. A section belongs to one grade and one academic session, and its letter is unique there (V-CLS-01, BR-CLS-02).
- STU-BR-07: A section has its own capacity, 1 to 60, default 40 (V-CLS-02, R1-Q1).
- STU-BR-08: Every section has a class teacher, and a teacher is class teacher of at most one section per session (V-CLS-03, Q-CLS-01, R2-Q25).
- STU-BR-09: A student can be placed only in a section with a free seat. A full section is always refused (V-STU-04, R2-Q24).
- STU-BR-10: The roll number is given automatically: the lowest free number in the section, never above its capacity. Staff cannot edit it (BR-STU-07, R2-Q23).

Registration and drafts

- STU-BR-11: A draft needs only a full name, and anything else filled in must be valid (R2-Q19).
- STU-BR-12: A draft creates no parent record, has no admission or roll number and holds no seat (R1-Q11, R1-Q12, R2-Q19).
- STU-BR-13: Registering needs full name, date of birth, gender, nationality, at least one guardian with the fields of STU-BR-22, the first guardian's address, a grade and a section (V-STU-01, V-STU-03, R2-Q19).
- STU-BR-14: The date of birth is a real date in the past (V-STU-03, AD-STU-02 / Field errors).
- STU-BR-15: No document is required to register. Missing ones are shown as Missing until uploaded (R2-Q19).
- STU-BR-16: A student is registered into the current or the next academic session. The API accepts both now and uses the current one when none is given. The wizard sends none until a session field is designed (R2-Q20, STU-Q-006).
- STU-BR-17: The admission date is the registration day or the first day of the admission session, whichever is later. Before that date the student shows as "New admission" (R2-Q20).
- STU-BR-18: The admission number is `<school code>-<year>-<4 digits>`, for example `GIS-2026-0347`. The year is the start year of the admission session, and the counter runs per school and year. It is assigned on Register, is unique and cannot be edited (V-STU-02, R1-Q11).
- STU-BR-19: A student with the same name and date of birth as a draft, a current student or a student who left, at the same school, causes a warning, never an error (BR-STU-02, R2-Q22). For a registered student the text is: "A student with the same name and date of birth (14 Mar 2014) is already registered: GIS-2026-0102 · Grade 7 B. Open that student, or continue if this is a different child."
- STU-BR-20: Anyone with `students.create` can open, continue and delete any draft of their school (R1-Q12, R2-Q21).
- STU-BR-21: A draft and its files are deleted automatically 90 days after its last change (R2-Q21).

Guardians

- STU-BR-22: A guardian has a relationship and a full name. A mobile number is required for the primary contact and for every guardian with app access; other guardians may have none (R2-Q14). A mobile has 10 digits and is stored with +91 (V-PAR-02). Email and occupation are optional.
- STU-BR-23: A mobile number is unique per school among parents. A number already in use is refused, and the message names the parent who has it (V-PAR-02, R2-Q14).
- STU-BR-24: A registered student has at least one guardian and exactly one primary contact (R1-Q7). In registration it is the first guardian (AD-STU-03).
- STU-BR-25: A student may have any number of guardians, at most 2 of them with app access (BR-PAR-01, R1-Q7). The primary contact is always one of these (R2-Q16).
- STU-BR-26: App access goes to the primary contact and then to the next guardian linked who has a mobile number and is not marked "No app access" for any child of the school (STU-BR-93), until there are 2. When a guardian is linked later while the second place is empty, only the **new** guardian can get it, under the same conditions; nobody else's access changes (PAR-BR-43). The one exception is linking with "Make this parent the primary contact" (STU-BR-27). Choosing it by hand comes with the Parents module (R2-Q16, with R2-Q14).
- STU-BR-27: If a guardian without app access becomes the primary contact when 2 others have it, the previous primary contact keeps it and the other one loses it (approved with stage 1), without getting the mark "No app access". This also applies when staff tick "Make this parent the primary contact" while linking (developer, 2026-12-04). A guardian marked "No app access" cannot become the primary contact (STU-BR-65, 93).
- STU-BR-28: After registration, linking a guardian needs `parents.edit`. Making one the primary contact replaces the current one (V-STU-09, R2-Q16).
- STU-BR-29: Relationships are Mother, Father, Guardian, Grandmother, Grandfather (V-PAR-04, AUTH-Q-005).
- STU-BR-30: The address is stored on the parent. The student shows the primary contact's address, and the primary contact is the emergency contact (R2-Q17).
- STU-BR-31: This module creates parent records only: no sign-in account, SMS or notification (R1-Q8, DEC-003).

Import

- STU-BR-32: The file is a CSV of up to 2,000 rows and 5 MB, with the template's headers: `first_name`, `last_name`, `date_of_birth`, `gender`, `grade`, `section`, `parent_name`, `parent_mobile`, `parent_relationship`, `parent_email` (optional) (R1-Q4, R2-Q29, R2-Q31). `first_name` is required (V-STU-06).
- STU-BR-33: The only date format is DD/MM/YYYY, shown in the template. Any other is refused with "Use DD/MM/YYYY, for example 14/06/2019"; an impossible date with "This date doesn’t exist. Use DD/MM/YYYY" (V-STU-06, AD-STU-08, R2-Q31).
- STU-BR-34: `parent_mobile` is required in every row, because that parent becomes the primary contact (R2-Q14, V-STU-06).
- STU-BR-35: If a row's mobile **and** parent name match an existing parent, the student is linked to that parent; this also covers siblings in the same file. If only the mobile matches, the row is an error that names the parent (R1-Q10).
- STU-BR-36: A row with the same student name, date of birth and parent mobile as an existing student, or as an earlier row, is an error: "Already registered as GIS-2027-0001" (R2-Q30). For an earlier row in the same file: "Same student as row 12" (approved with stage 1).
- STU-BR-37: A row for a section that does not exist in the chosen session, or that has no seat left, is an error (V-STU-06, R2-Q30).
- STU-BR-38: Nothing is saved until the person chooses to import. Valid rows can be imported without the wrong ones (AD-STU-08 / Errors found). Students go into the current or the next session (R2-Q31).
- STU-BR-39: Nationality and address stay empty ("Not added") for imported students (R2-Q29).
- STU-BR-40: Checking and importing run on the server, so the person may leave the page and see the progress when they return (R2-Q31).
- STU-BR-41: The uploaded CSV is deleted as soon as the import finishes; the error report is kept 30 days (R2-Q31), and the import record is deleted with it. The students stay (developer, 2026-12-03). A file that is checked but never imported is deleted after 24 hours (approved with stage 1).

Class change

- STU-BR-42: A class change takes effect on or after today, to any grade and section of the same session (V-STU-07, R2-Q24).
- STU-BR-43: The new seat and roll number are held at once, and the old ones are freed on the date. Only one change can wait at a time; a new one replaces it. It can be undone until the date arrives (R2-Q24).

Transfer

- STU-BR-44: A transfer needs a last day (today or later) and a reason (Family relocating, Change of school, Other), and a confirmation. The new school is optional (V-STU-08, BR-STU-05, R2-Q27).
- STU-BR-45: From the day after the last day the profile is read-only and the seat and roll number are free. The record is kept (R2-Q27).
- STU-BR-46: The TC number is `TC-<year of the last day>-<4 digits>`, counted per school and year. It is given on confirmation, only if the TC box is ticked, and is never reused after a cancellation (R2-Q27).
- STU-BR-47: Anyone with `students.transfer` (principal, school admin) may cancel a transfer up to and including the last day (Q-STU-02, R1-Q6).
- STU-BR-48: A transfer does **not** check fees until the Fees module exists (R1-Q6, open item).

Documents

- STU-BR-49: The types are birth certificate, transfer certificate, passport-size photo, report card (one per session) and medical fitness certificate (R2-Q26).
- STU-BR-50: Files are PDF, JPG or PNG up to 5 MB; a photo is JPG or PNG only (V-STU-05, R2-Q26).
- STU-BR-51: Birth certificate and photo are expected for every student, and the transfer certificate when a previous school is given. These show as Missing when absent. Report card and medical fitness certificate are optional (R2-Q19, R2-Q26).
- STU-BR-52: Uploading again replaces the file and deletes the old one (R2-Q26).
- STU-BR-53: The tick in registration verifies the files uploaded there. Later uploads are "Awaiting review" until someone with `students.manage_documents` verifies them (R2-Q26).
- STU-BR-54: Deleting a document needs a confirmation, and its row then shows Missing with "Upload file" only (BR-STU-09).

List and fixed values

- STU-BR-55: The status filter has Enrolled (default, includes new admissions and students with a planned leaving date), Drafts (needs `students.create`) and Left (R2-Q27). 25 students per page, sorted by name; column headers change the order (BR-STU-08).
- STU-BR-56: Gender: Male, Female, Other. Blood group: A+, A−, B+, B−, AB+, AB−, O+, O−. Nationality: all countries, Indian first. Mother tongue: India's 22 scheduled languages, English, Other. Religion: Hindu, Muslim, Christian, Sikh, Buddhist, Jain, Other. Blood group, mother tongue and religion are optional (R2-Q32).

Editing a student (approved by the developer, 2026-12-03)

- STU-BR-57: Editing a registered student needs `students.edit` (principal, school admin). An admissions officer can change a draft, not a registered student. A student who left cannot be edited (STU-BR-45).
- STU-BR-58: These can be edited: full name, date of birth, gender, blood group, nationality, mother tongue, religion, previous school, medical note, admission date.
- STU-BR-59: These cannot be changed there, and the API refuses them: admission number, roll number, grade and section (only by a class change, STU-BR-42), and the address and emergency contact (they come from the primary contact, STU-BR-30).
- STU-BR-60: The registration rules apply. A required value cannot be cleared, but a nationality that an import left empty may stay empty.
- STU-BR-61: The admission date can be corrected because an import gives existing students the date of the import. It is after the date of birth and not after the end of the student's current session. Changing it never changes the admission number.
- STU-BR-62: If the name or date of birth changes and then matches another draft, student or student who left, the warning of STU-BR-19 appears. Nothing is saved until the person chooses to continue; it never blocks. The student is not compared with their own record.
- STU-BR-63: The profile shows "Last updated {date} by {name}" (AD-STU-15).

Correcting guardians (approved by the developer, 2026-12-03)

- STU-BR-64: A linked guardian's relationship to a student can be changed with `parents.edit` (principal, school admin). It changes for that student only, not for siblings.
- STU-BR-65: A guardian who is already linked can be made the primary contact with `parents.edit`. The guardian needs a mobile number, otherwise it is refused with "Sunita Sharma needs a mobile number to be the primary contact". A guardian marked "No app access" for this student is refused too, until the mark is removed (STU-BR-93); the text comes with the contract of part 2. The previous primary contact stays linked, app access follows STU-BR-26 and 27, and the student's address and emergency contact become the new one's.
- STU-BR-66: A parent's own details, including a wrong phone number, are corrected in the **Parents** module, because siblings share the record. Until then a wrong number cannot be corrected in the system, so Parents is a go-live condition.
- STU-BR-67: Unlinking a wrongly linked parent belongs to the **Parents** module (`parents.unlink`, with a confirmation, BR-PAR-02). It must keep STU-BR-24: the only guardian cannot be unlinked, and a primary contact only after another guardian has taken over. App access that becomes free goes to the next guardian with a mobile number who is not marked "No app access" for any child of the school (STU-BR-26, 93). If there is none, the place stays empty.

Draft addresses and files before Register (approved by the developer, 2026-12-03)

- STU-BR-68: A saved draft has its own address. Reloading or sharing it reopens the same draft, only for people with `students.create` in the same school. For another school, or once the draft is registered or deleted, it answers "not found". Student data is never written to localStorage or sessionStorage.
- STU-BR-69: In a saved draft, Continue also saves the step. A reload therefore loses at most what was typed in the step on screen.
- STU-BR-70: Before the first save, entries are only in the page's memory. The browser warns before a reload or closing the tab. If the person goes on, the entries are gone and registration starts again at step 1, empty. A later step opened without entries also leads to step 1.
- STU-BR-71: A file chosen in step 4 is uploaded to the server's private storage at once. Until Save as draft or Register it is a temporary upload: only the person who uploaded it can use it, and it belongs to no draft or student. Saving or registering attaches it. A removed file is deleted at once, and one never attached is deleted after 24 hours.

Two people on one record (approved by the developer, 2026-12-03; message texts in [db.md](db.md), "Message texts")

- STU-BR-72: A draft save or a student edit is refused if someone else's save came after the page read the record. Nothing is saved, the entries stay on screen, and the message says who changed it and when. The same holds for the same person in another tab.
- STU-BR-73: Registering or deleting a draft also needs its latest version. A draft can be registered only once.
- STU-BR-74: Document, class, transfer and guardian changes never cause a student edit to be refused as changed, and an edit never causes them to be refused as changed.
- STU-BR-75: Changing a relationship or the primary contact is refused if the student's guardians changed after the page read them.
- STU-BR-76: If a draft was registered or deleted meanwhile, saving it answers "not found" and the entries stay on screen.
- STU-BR-77: "Last updated by" changes only when personal details are saved, and the 90 days of a draft restart only when something in the draft was changed.

Added with the database approval (developer, 2026-12-03)

- STU-BR-78: A class teacher sees the students of their section in the current session only, not the new admissions of their section in the next session.
- STU-BR-79: If the section of a draft belongs to a past session, the class must be chosen again before registering.
- STU-BR-80: Register repeats the duplicate check. If it finds a match the person has not confirmed, the warning of STU-BR-19 appears again and nothing is saved, so a second click after a lost connection does not create the student twice.
- STU-BR-81: A class change to the section the student is already in is refused.
- STU-BR-82: The last day of a transfer may be before the admission date, for a child who never starts.
- STU-BR-83: Once a student has left, guardians and documents cannot be changed either (STU-BR-45).
- STU-BR-84: If an existing parent without an address is chosen as first guardian, the wizard asks for the address. It is saved on the parent only where it is empty; an address that exists is never changed here.
- STU-BR-85: The system records who confirmed and who cancelled a transfer, who changed a class, who corrected a guardian link and who verified a document. No screen shows it yet.

Added after the database reviews (developer, 2026-12-03)

- STU-BR-86: A class change is dated no later than the last day of the session.
- STU-BR-87: The last day of a transfer is not after the end of the student's session. If that session is already over, a transfer is still possible, with today as the last day.
- STU-BR-88: Nobody can be registered or imported into a session that has ended, even if it is still marked as current.
- STU-BR-89: Verifying a document is final. To correct it, the file is replaced.
- STU-BR-90: An import that is not finished 24 hours after the upload counts as failed and its CSV is deleted. Students already imported stay.
- STU-BR-91: In names, tabs, line breaks and unusual spaces (often pasted from Word or Excel) become one normal space; they are never a reason to refuse a name. Other control characters are refused. The zero-width joiner and non-joiner (U+200D, U+200C) are kept, because names in Hindi, Marathi, Malayalam and other Indian scripts can need them. Duplicates are found with or without them.
- STU-BR-92: The year of a report card is between 1990 and 2100.

Added with the parents module (developer, 2026-12-04)

- STU-BR-93: Staff can mark a guardian "No app access" for one child. A parent who is marked for **any** child of the school never gets app access automatically, for any child (PAR-BR-36). A marked guardian cannot become the primary contact of the child the mark is for until it is removed; for another child the same parent can still be chosen as primary contact, and has access there (PAR-BR-37). The primary contact cannot be marked. Removing someone's app access sets the mark. Losing it automatically, because a third guardian became the primary contact (STU-BR-27), does not. A new registration adds no marks, but an existing parent who is chosen as a further guardian may be marked for another child, and is then passed over. The Parents module owns the mark: its column, migration, API and control.
- STU-BR-94 (part 2): When staff make a guardian the primary contact, on the student profile or while linking, the screen names who loses app access **before** saving. The API gives it as `losesAppAccess`: `{ parentId, fullName }`, or `null` when nobody loses it, with the same name and shape as in the parents contract. It is the guardian who has the second place now, unless that is the one who becomes the primary contact (STU-BR-27). The save sends the `guardiansVersion` the person saw and is refused if it is old, so nobody else than the named guardian can lose access. Linking without "Make this parent the primary contact" never changes another guardian's access (STU-BR-26) and names nobody.

## Differences from Figma

"Until" means the difference ends when the named module exists.

| # | Figma | What we do | Decided |
| - | ----- | ---------- | ------- |
| 1 | BR-STU-07: every section has 40 seats | Capacity per section, 1 to 60, default 40 | R1-Q1 |
| 2 | BR-STU-07, BR-CLS-01: a full section shows a warning | A full section is refused | R2-Q24 |
| 3 | BR-STU-04: teachers see the classes they teach | Only the section where they are class teacher, until Timetable | R1-Q13 |
| 4 | AD-STU-23: teachers view documents | Teachers cannot open the files | R2-Q15 |
| 5 | AD-STU-01: export has no limit by role | Needs `students.create` | R2-Q15 |
| 6 | AD-STU-08 annotation: only admins import | Admissions officers too, as 99 Spec says | auth, 2026-11-30 |
| 7 | AD-STU-01: no status filter; 5 rows per page | Status filter Enrolled, Drafts, Left; 25 rows | R1-Q12, R2-Q27 |
| 8 | V-PAR-02, AD-STU-03: every guardian needs a mobile | Only the primary contact and guardians with app access | R2-Q14 |
| 9 | AD-STU-17: a third guardian gets app access | At most 2, always including the primary contact | R1-Q7, R2-Q16 |
| 10 | AD-STU-03: relationship "Grandparent" | Grandmother, Grandfather | AUTH-Q-005 |
| 11 | AD-STU-03: "Link an existing parent" opens the parent list (AD-PAR-01) | Opens the search of AD-STU-17 inside the wizard | Stage 1 approval |
| 12 | AD-STU-02, 04, 06: admission and roll number are shown before registering | Both are given on Register, so these fields have no number before | R1-Q11, R2-Q23 |
| 13 | AD-STU-05: birth certificate "Required" | No document is needed to register | R2-Q19 |
| 14 | V-STU-05: a photo may be a PDF | JPG or PNG only | R2-Q26 |
| 15 | AD-STU-23: the medical fitness certificate is Missing, with a sports camp warning | It is optional; no warning | R2-Q26 |
| 16 | AD-STU-23: "View" opens the Documents module | The file opens in the browser, until Documents | Stage 1 approval |
| 17 | AD-STU-02 / Duplicate warning: only for drafts | Also for registered students and those who left, with the approved text | R2-Q22 |
| 18 | AD-STU-08: CSV or XLSX | CSV only | R2-Q31 |
| 19 | AD-STU-08: the template has `transport_route` and no relationship | No `transport_route`; `parent_relationship` added and required | R1-Q4, R2-Q29 |
| 20 | AD-STU-08: a known parent mobile is always an error | Linked when the parent's name matches too | R1-Q10 |
| 21 | AD-STU-08: no check for importing a student twice | Such a row is an error | R2-Q30 |
| 22 | AD-STU-08 / Success: "7 parents have no mobile number"; an invitations card | Cannot happen; the card is hidden | R2-Q14, R1-Q8 |
| 23 | AD-STU-08: "you'll get a notification" | No notification, until Notifications | R2-Q31 |
| 24 | AD-STU-12 / Success: Undo is only on the message | Undo works until the change takes effect | R2-Q24 |
| 25 | AD-STU-13: fees box; "dues must be clear" | No box and no check, until Fees | R1-Q6 |
| 26 | AD-STU-13, 14: the TC is issued and can be previewed; the student can be re-admitted | Only the TC number; no file, preview or re-admission yet | R1-Q6, R2-Q27 |
| 27 | AD-STU-09, 10 and "Promote" in the menus | Hidden, until Results and Fees | R1-Q5 |
| 28 | AD-STU-19 to 22: Attendance, Homework, Examinations and Transport tabs | Hidden, until their modules | R1-Q3 |
| 29 | AD-STU-11: four number cards, "Present today" and bus badges, Board | Hidden | R1-Q3, small defaults |
| 30 | AD-STU-18: attendance and result columns, "Download history (PDF)" | Hidden; only sessions recorded in this system | R1-Q3, small defaults |
| 31 | AD-STU-01: Attendance column, Attendance and Transport filters, "Message guardians" | Hidden | R1-Q3 |
| 32 | AD-STU-04, 06: bus, route and stop | Hidden, until Transportation | R1-Q4 |
| 33 | AD-STU-03, 08, 16: invitation checkboxes, "Resend invitation", "App active" and "Invite sent" | Hidden, until the parent app | R1-Q8 |
| 34 | AD-STU-16, 17: "Message", "View parent profile", "Register a new parent" | Hidden, until Communication and Parents | R1-Q3 |
| 35 | AD-STU-07, 12, 13, 17: say that an SMS was sent, a parent was notified or can sign in | Those sentences are left out | R2-Q18 |
| 36 | AD-STU-03, 06, 07, 08, 12, 13, 14, 16, 17, 23: other texts that promise the app, the bus list or a first day, or say "her" or "his" | New texts in STU-Q-005 | Stage 1 approval |
| 37 | All pages: global search, notifications, links to modules that do not exist | Hidden, until their modules | Stage 1 approval |
| 38 | AD-PAR-05: `GIS-2026-0402` for a child joining in April 2027 | `GIS-2027-…` | R1-Q11 |

Screens or controls we need that Figma does not have are in STU-Q-001, 003 and 006.

## Data

- Entities (designed in stage 3, `db.md`): grades, sections, students, drafts, student enrolments (placement history, roll number, planned change), parents, student guardians, student documents, student transfers, imports and their row errors, and the counters for admission and TC numbers.
- Relationships: a student belongs to a school, has one placement per session at a time, one or more guardians, documents and transfers. A section belongs to a grade and a session and has one class teacher (an account). A parent can be linked to several students.
- Data owner: students module. `grades` and `sections` pass to Classes & sections, `parents` and `student_guardians` to Parents, once those modules start (DEC-006).
- Sensitive data: children's names, dates of birth, health notes, religion and documents; parents' names, phone numbers, emails and addresses. Never in logs.
- Retention: drafts 90 days after the last change; an uploaded CSV until the import finishes; an error report 30 days; students who left are kept. How long is open for the school's data protection owner and does not affect the tables.

## Interfaces

General:

- Every route uses auth's `authenticate` and `requirePermission` with the seeded permissions. No new permission is needed.
- The school comes from the signed-in account. Another school's record answers 404, as if it did not exist.
- Registration accepts an optional academic session (STU-BR-16).
- Validation schemas and messages live in `shared/`.

### API contract, part 1 (stage 4, approved 2026-12-04)

Schemas: `shared/src/schemas/students.schema.js` and `parentFields.schema.js` (fields shared with the parents module). Messages: `students.messages.js`, `parentFields.messages.js`, `layout.messages.js`. The envelope and errors follow `.claude/rules/validation.md`.

#### Rules for every endpoint

- A class teacher sees only the students of their section in the current session (STU-BR-03, 78). Any other student answers 404.
- Dates are `YYYY-MM-DD`, times are ISO 8601 in UTC. "Today" is the date in the school's time zone, and the date of birth is checked against it (`context.today` of the schemas).
- Searches are POST with a body, because request addresses are logged and may hold nothing but ids (db.md). For the same reason the address of the list page keeps the grade, section, status, sort and page, but never the search text.
- The body of a registration is one flat object. `error.fields`, the step forms and a saved draft use the same paths, for example `guardians.0.mobile`.
- Each person is written as `{ id, name }`, or `null` when the account no longer exists.

#### List

| Method and path | Permission | Request | Answer |
| --------------- | ---------- | ------- | ------ |
| POST `/api/students/search` | `students.view` | `searchStudentsSchema`: `search` (name or admission number), `gradeId`, `sectionId`, `status` (`enrolled`, `left`), `sort` (`student`, `class`, `guardian`), `direction`, `page`, `pageSize` (25) | 200 rows `{ id, fullName, admissionNumber, class: { gradeLevel, section }, guardian: { fullName, mobile }, status, leavingDate }`; `meta { page, pageSize, total, totalUnfiltered }` |
| POST `/api/students/export` | `students.create` | `exportStudentsSchema`: the same filters without paging, or `studentIds` (1 to 100 ticked rows) | 200 CSV file, UTF-8 with BOM: Name, Admission number, Class, Guardian, Mobile. A cell that a spreadsheet would run as a formula is escaped |
| GET `/api/students/class-options?academicSessionId=` | `students.view` | `classOptionsQuerySchema`; the current session when left out | 200 `{ session: { id, name, startDate, endDate }, grades: [{ id, level, sections: [{ id, name, capacity, seatsTaken, classTeacher }] }] }`. A teacher gets only their own section |

#### Registration

| Method and path | Permission | Request | Answer |
| --------------- | ---------- | ------- | ------ |
| POST `/api/students/duplicates` | `students.create` | `findDuplicatesSchema`: `fullName`, `dateOfBirth`, `draftId` | 200 `{ matches }`, see below |
| POST `/api/students/guardians-check` | `students.create` | `studentGuardiansSchema` (step 2) | 204, or 422 on the guardian: mobile already used (names the parent), a chosen first guardian without a mobile, or without an address and none typed |
| POST `/api/students/parent-search` | `students.create` and `parents.view` | `searchParentsToLinkSchema`: `search`, 3 to 100 characters | 200 at most 10 `{ id, fullName, mobile, hasAddress, registeredYear, children: [{ fullName, class }] }`; `meta { total }` |
| POST `/api/student-uploads` | `students.create` | multipart `file`, `documentType`, `reportCardYear` (`uploadDocumentSchema`) | 201 `{ id, documentType, reportCardYear, fileName, sizeBytes }`. Only the person who uploaded it can use it, for 24 hours (STU-BR-71) |
| DELETE `/api/student-uploads/:id` | `students.create` | | 204 |
| POST `/api/students` | `students.create` | `registerStudentSchema` | 201 `{ id, fullName, admissionNumber, rollNumber, class, missingDocuments }` |

A match is `{ type: 'draft', id, savedAt, savedBy }` or `{ type: 'student', id, admissionNumber, class, leftOn }`. To continue, the client sends the `{ type, id }` of the matches it has shown as `confirmedMatches`; a match that is not among them answers 409 again (STU-BR-80).

#### Drafts

| Method and path | Permission | Request | Answer |
| --------------- | ---------- | ------- | ------ |
| POST `/api/student-drafts/search` | `students.create` | `searchStudentDraftsSchema` | 200 rows `{ id, fullName, class, guardian, updatedAt, updatedBy }`; `meta` as above. Its screen waits for STU-Q-003 |
| POST `/api/student-drafts` | `students.create` | `createStudentDraftSchema` | 201 the draft |
| GET `/api/student-drafts/:id` | `students.create` | | 200 every field of the registration, `documents`, `version`, `updatedAt`, `updatedBy`, `classOutdated` |
| PUT `/api/student-drafts/:id` | `students.create` | `updateStudentDraftSchema`: the whole draft and its `version` | 200 the draft. A save that changes nothing keeps the version and the 90 days (STU-BR-77) |
| DELETE `/api/student-drafts/:id?version=` | `students.create` | `draftVersionQuerySchema` | 204 |
| DELETE `/api/student-drafts/:id/documents/:documentId?version=` | `students.create` | `documentParamsSchema`, `draftVersionQuerySchema` | 200 `{ version }` |
| POST `/api/student-drafts/:id/register` | `students.create` | `registerStudentDraftSchema`: `version`, `confirmedMatches` | 201 as POST `/api/students`. The saved draft must pass `registerStudentSchema`; otherwise 422 with the paths of the wizard |

#### Profile

| Method and path | Permission | Answer |
| --------------- | ---------- | ------ |
| GET `/api/students/:id` | `students.view` | 200 names, numbers, class, status, admission date, planned move and leaving date, personal details, address and emergency contact, `version`, `updatedAt`, `updatedBy` |
| GET `/api/students/:id/guardians` | `students.view` | 200 `{ guardiansVersion, guardians: [{ id, parentId, relationship, fullName, mobile, email, occupation, isPrimaryContact, hasAppAccess, otherChildren }] }`. `otherChildren` has only students the viewer may see |
| GET `/api/students/:id/academics` | `students.view` | 200 `[{ session, class, rollNumber, classTeacher, status }]`, status `current`, `upcoming`, `completed` or `left` |
| GET `/api/students/:id/documents` | `students.view` | 200 `[{ id, documentType, reportCardYear, status, fileName, sizeBytes, uploadedAt }]`; an expected document that is absent has `status: 'missing'` and `id: null` (STU-BR-51) |

#### Documents of a student

All need `students.manage_documents`, and answer 409 `student_left` for a change after the last day (STU-BR-83).

| Method and path | Request | Answer |
| --------------- | ------- | ------ |
| POST `/api/students/:id/documents` | multipart `file`, `documentType`, `reportCardYear` | 201 the document, or 409 `document_exists` |
| PUT `/api/students/:id/documents/:documentId` | multipart `file` | 200 the new document, with a new id, awaiting review. 404 if it was replaced or deleted meanwhile |
| POST `/api/students/:id/documents/:documentId/verify` | | 200 the document. Final; a repeat changes nothing (STU-BR-89). Its button waits for STU-Q-006 |
| DELETE `/api/students/:id/documents/:documentId` | | 204 |
| GET `/api/students/:id/documents/:documentId/file` | | 200 the file, never cached. Also allowed after the student has left |

Files: PDF, JPG or PNG up to 5 MB, a photo only JPG or PNG. The type is read from the content, not from the name (`documentFileError`). A refused file answers 422 on `file`.

#### Refusals

409 `CONFLICT` with `error.details.reason` (`STUDENT_REFUSALS`). The message is complete and shown as it is.

| Reason | When | More in `details` |
| ------ | ---- | ----------------- |
| `record_changed` | Another save came first (STU-BR-72, 73) | `changedBy`, `changedAt` |
| `possible_duplicate` | A match that was not confirmed | `matches` |
| `section_full` | No seat left | `sectionId` |
| `choose_class_again` | The section belongs to another session (STU-BR-79) | |
| `no_current_session`, `session_not_open`, `session_over` | The session cannot take students (STU-BR-16, 88) | |
| `numbers_used_up` | 9,999 admission numbers in one year | |
| `try_again` | Still a deadlock after 5 attempts | |
| `upload_gone` | A temporary upload no longer exists | `uploadIds` |
| `document_exists` | A document of this type is already there | |
| `student_left` | The student has left | |

Locking, retries and the order of the checks: "Locks and transactions" in [db.md](db.md), with `backend/src/test/studentsProtocol.js` as the reference.

## UI/design references

Page registry: [figma.md](figma.md). Open design questions: the board.

## Dependencies

- auth (in `testing`).
- Before a real school goes live: "Go-live conditions" in [PROJECT.md](../../PROJECT.md).

## Acceptance criteria

List and access

- [ ] The list shows only the signed-in account's school. Search, filters, sorting and paging work together, and each Figma state (loading, first use, no results, error, rows selected) appears.
- [ ] A class teacher sees only their own section's students, and is refused another student, a document file and an export.
- [ ] Every action is refused without its permission, and another school's records are never found.

Registration

- [ ] A student with all required fields and no documents can be registered, and gets the next admission number and the lowest free roll number.
- [ ] Two people registering at the same moment never get the same admission or roll number, and never overfill a section.
- [ ] Registering into the next session through the API gives that session's year in the admission number, its first day as admission date, and "New admission".
- [ ] A draft with only a name can be saved, found, continued and deleted. It takes no number and no seat and creates no parent. It and its files are gone 90 days after the last change.
- [ ] The duplicate warning appears for a draft, a current student and one who left, and never blocks.

Guardians

- [ ] The primary contact cannot be saved without a mobile. A further guardian can, and then has no app access.
- [ ] A mobile used by another parent of the school is refused with that parent's name. The same mobile at another school is accepted.
- [ ] A student always has exactly one primary contact and at most 2 guardians with app access, and the primary contact is one of them.
- [ ] Linking a guardian while the second app access place is empty gives it only to the new guardian, and changes nobody else's access. Linking one as the primary contact keeps access for the previous primary contact; the other guardian loses it and is not marked.
- [ ] Before a guardian becomes the primary contact, on the profile or while linking, the screen names the guardian who loses app access, or nobody if none does. If the guardians changed meanwhile, the save is refused and nothing changes (STU-BR-94).
- [ ] A parent marked "No app access" for any child of the school gets no app access automatically, for any child (added by the Parents module with the mark).

- [ ] A principal or school admin can change a guardian's relationship, for that student only, and can make a linked guardian the primary contact. A guardian without a mobile is refused. Nobody else can do either.

Editing a student

- [ ] A principal or school admin can change every field of STU-BR-58. An admissions officer and a teacher are refused, and so is any edit of a student who left.
- [ ] A request with an admission number, roll number, grade, section or address is refused and changes nothing.
- [ ] Changing the admission date keeps the admission number.
- [ ] An edit that matches another record's name and date of birth saves nothing until the person continues, then saves. Saving without changing the name or date of birth gives no warning.
- [ ] The profile shows who made the last change and when.

Import

- [ ] Each wrong value in AD-STU-08 / Errors found gives its message, a date in another format is refused, and nothing is saved before Import.
- [ ] Siblings in one file share one parent. Importing the same file twice creates no second student.
- [ ] The CSV is gone after the import, and the error report after 30 days.

Class change, transfer and documents

- [ ] A change to a full section or with a past date is refused. A planned change holds the new seat, can be undone before its date, and takes effect on it.
- [ ] A transfer is confirmed first, gives a TC number only when ticked, can be cancelled until the last day, and makes the profile read-only the day after.
- [ ] Documents can be uploaded, replaced, verified and deleted. Wrong types and files over 5 MB are refused.

All

- [ ] Every validation message is the same in the API response, the form and on screen.

## Tests and verification

- shared: every schema, each rule and exact message.
- backend: service and supertest tests on the `_test` database, including school isolation, permissions, simultaneous registrations and date-based changes.
- frontend: RTL tests of each built page and state.
- e2e: register, import, change class, transfer, documents, message parity, and the role-gated page journey that auth left to this module (AUTH-010).
- All listed in `docs/execution/students/TEST-CASES.md`.

## Open questions and assumptions

Assumptions (reversible):

- A planned class change dated after the last day of a transfer is dropped when the transfer takes effect.

Open for the designer: STU-Q-001, 003, 004, 006 and 007, and the approved texts of STU-Q-002 and 005.
