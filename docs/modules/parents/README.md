# parents: parents and guardians

> **Status: stage 1 (spec) and stage 2 ([pages](figma.md)) approved by the developer on 2026-12-04. Stage 3: [database](db.md).**

Prefix `PAR`. Branch `feature/parents`. Board: [docs/execution/parents/](../../execution/parents/README.md).

Sources: Figma file `xDYOVupqR2rj80pAQUKnfS`, section "Parents" (306:23604: Cover, Connections, 99 Spec, Flow, AD-PAR-01 to 05 and their annotations); the [students spec](../students/README.md) and [database](../students/db.md); and the developer's answers on 2026-12-04. "R1-Qn" and "R2-Qn" are the questions of rounds 1 and 2. Rules of the students module (STU-BR) apply here too and are repeated only where needed.

## Purpose and users

Staff of a school find parents and guardians, correct their details, add a parent, link and unlink children, and decide who has app access.

| Who | May do | Permission (seeded by auth) |
| --- | ------ | --------------------------- |
| Principal, school admin | Everything | all `parents.*` |
| Admissions officer | View the list and profiles, add a parent without children, export | `parents.view`, `parents.create` |
| Teacher | View the parents of current students in the section where they are class teacher. No changes, no export | `parents.view` |
| Office staff, accountant | Nothing yet | none |

No new permission is needed. `parents.invite` is not used yet.

## Scope

### In scope

- Parent list with search, filters, sorting and export (AD-PAR-01).
- Add a parent, with or without children (AD-PAR-02).
- Parent profile, and editing a parent's own details (AD-PAR-03; STU-BR-66).
- Unlink a child (AD-PAR-04; STU-BR-67).
- The dialog "Link a child" (AD-PAR-05). It uses the linking code of students part 2 (R1-Q1).
- Choosing who has app access, and the mark "No app access".
- New details: alternate number (per parent) and pick-up permission (per child).

### Out of scope

| What | Belongs to |
| ---- | ---------- |
| The linking code itself, changing a relationship, "Make primary contact" | Students, part 2 |
| Sidebar, top bar and user menu | Students, part 1 |
| The parents' mobile app, parent accounts and sign-in | Parent app |
| App invitations, app status ("App active", "Invite sent", "Not invited"), "last seen" | Parent app, Notifications |
| App language, preferred contact | Parent app, Communication (R1-Q4) |
| ID proof | Waits for a decision on storing Aadhaar data (R1-Q4) |
| "Message parent", communication history | Communication |
| "Fees: no dues" | Fees |
| Bus details of a child | Transportation |
| Deleting a parent, merging two records of one person | Later; no rule yet (R1-Q10) |

Parts that wait are hidden, not shown disabled, as in the students module.

## User workflows

1. **Find a parent.** Staff open Parents, search by name, mobile or email, filter by a child's grade, relationship or number of children, and sort by column. A row opens the profile.
2. **Export.** Staff export the filtered list or the selected rows as CSV.
3. **Add a parent.** Staff enter the details. A principal or school admin may also choose children, the relationship and the pick-up permission. The list opens again with a message.
4. **Correct a parent.** On the profile, staff choose Edit parent, correct the details and save. The change applies to all siblings at once.
5. **Link a child.** On the profile, staff find a student by name or admission number, choose the relationship and may make the parent the primary contact.
6. **Unlink a child.** Staff choose Unlink, read what will happen and confirm.
7. **Choose app access.** For one child, staff give app access to another guardian, or remove it.
8. **Keep someone out.** Staff mark a guardian "No app access" for a child, and remove the mark later if it no longer applies.

## Business rules

General

- PAR-BR-01: Every parent belongs to one school, taken from the signed-in account. A parent of another school answers "not found" (DEC-002).
- PAR-BR-02: A **current child** is a linked student who has not left, including new admissions and students with a planned last day. This is the same as "Enrolled" in STU-BR-55.
- PAR-BR-03: A class teacher sees only parents of current students of their section in the current session (STU-BR-78). In the list and on the profile they see only those children. Relationship, "primary contact", counts, filters and search also use only those children. Any other parent answers "not found" (R1-Q11).

List and export

- PAR-BR-04: The list shows every parent of the school, 25 per page, sorted by name. Column headers change the order (R1-Q12, BR-STU-08). Sorting by Children uses the name of the first child shown.
- PAR-BR-05: Search finds part of a name, mobile or email. The alternate number is not searched.
- PAR-BR-06: The Children column shows current children only, highest grade first, then by name (round 2 defaults).
- PAR-BR-07: Under the name stands the relationship. If it differs between current children, all are shown: "Mother · Guardian". "Primary contact" is shown if it is true for at least one current child.
- PAR-BR-08: Filters: Child's grade (Nursery to Grade 12), Relation (STU-BR-29) and Children (Any, 1 child, 2 or more, No current children). They look at current children. Grade and Relation together must be true for the same child.
- PAR-BR-09: Export needs `parents.create`. It has the list's columns only: name, relationship, mobile, children. It holds either all rows that match the filters or the selected rows (R1-Q12).

Adding a parent

- PAR-BR-10: Adding a parent needs `parents.create`. The full name is required (V-PAR-01, STU-BR-91). Mobile, email, occupation, address and alternate number are optional (STU-BR-22).
- PAR-BR-11: A mobile has 10 digits, is stored with +91 and is unique per school among parents. A number already in use is refused, and the message names the parent who has it (STU-BR-22, 23).
- PAR-BR-12: The alternate number is only for contact. It is never used for signing in and need not be unique. It may be a landline: 10 digits, the first from 1 to 9, stored with +91. It may not be the same as the parent's own mobile. This is checked whichever of the two changes.
- PAR-BR-13: Children are optional (R1-Q2). Choosing them needs `parents.edit` as well, because it links after registration (STU-BR-28). Without it the part "Children" is hidden, and the API refuses children (R1-Q3).
- PAR-BR-14: If children are chosen, the relationship is required (V-PAR-04) and one relationship and one pick-up permission apply to all of them. Without children, neither is asked for or accepted.
- PAR-BR-15: The parent and all links are saved together or not at all. The new parent does not become the primary contact there. App access follows PAR-BR-31.

Editing a parent

- PAR-BR-16: Editing needs `parents.edit`. Name, mobile, email, occupation, address and alternate number can be changed. The change applies to all children (R1-Q6).
- PAR-BR-17: The name cannot be emptied. The mobile cannot be emptied while the parent has app access for any child.
- PAR-BR-18: The address of a parent who is the primary contact of any child cannot be emptied. An address that an import left empty may stay empty.
- PAR-BR-19: A parent whose children have all left can still be edited. Only the links to those children are frozen (STU-BR-83, R2-Q6).
- PAR-BR-20: If someone else saved the parent after the page read it, the save is refused, the entries stay on screen, and the message says who changed it and when (R1-Q7). The same holds for the same person in another tab. A save that changes nothing counts as no change.
- PAR-BR-21: The profile shows "Last updated {date} by {name}". Linking, unlinking, app access and pick-up permission do not change it. An address that registration fills in (STU-BR-84) does.

Linking and unlinking

- PAR-BR-22: "Link a child" follows the students rules for linking (STU-BR-25 to 29) and needs `parents.edit`. Only current children can be found there. A child who is already linked cannot be chosen again.
- PAR-BR-23: Unlinking needs `parents.unlink` and a confirmation (BR-PAR-02). The only guardian of a student cannot be unlinked, and a primary contact only after another guardian has taken over (STU-BR-67). It is refused for a student who left (STU-BR-83).
- PAR-BR-24: A parent without children stays, shows "No children linked" and can be linked again. Nobody can delete a parent (R1-Q10).
- PAR-BR-42: The system records each unlinking: the student, the parent, the relationship, whether the guardian was marked, who did it and when. No screen shows it yet (PAR-Q-002).
- PAR-BR-25: Unlinking, changing app access, the mark and the pick-up permission are refused if the student's guardians changed after the page read them (as STU-BR-75).

Pick-up permission

- PAR-BR-26: Each guardian is "Allowed" or "Not allowed" to collect each child. It is "Not allowed" until someone sets it, also for existing guardians (R1-Q5).
- PAR-BR-27: Changing it needs `parents.edit`. Everyone who can open the parent sees it. It ends with the link.

App access

- PAR-BR-28: The primary contact always has app access, and at most one other guardian of the child has it (STU-BR-25). Staff cannot remove it from the primary contact.
- PAR-BR-29: With `parents.edit`, staff give the second place to a guardian who has a mobile number. If another guardian has it, the page names who loses it and asks for confirmation. That guardian is **not** marked and can get access again automatically (R1-Q8, R2-Q1).
- PAR-BR-30: With `parents.edit`, staff remove app access from the second guardian. That guardian is marked "No app access" for this child at once. The place stays empty until staff give it to someone or PAR-BR-31 fills it (R2-Q2).
- PAR-BR-31: App access is given automatically only when a student is registered, when a guardian is linked (STU-BR-26), and when unlinking a guardian frees a place (STU-BR-67). It goes to the next guardian linked who has a mobile number and passes PAR-BR-36.
- PAR-BR-43: When a guardian is linked while the second place is empty, only the **new** guardian can get it, if PAR-BR-31 and 36 allow it. A guardian who was already linked never gets it through this. Linking never changes another guardian’s access. Staff can still give the place to another guardian by hand, within the limit of 2 (PAR-Q-003).
- PAR-BR-32: Everyone who can open the parent sees who has app access (`hasAppAccess`, as in the students contract).

The mark "No app access"

- PAR-BR-33: The mark belongs to one guardian and one child. Staff with `parents.edit` set it by removing access, or directly on a guardian who has none (R2-Q3). Only they can remove it.
- PAR-BR-34: A marked guardian cannot be given app access for that child and cannot become that child's primary contact until the mark is removed. The primary contact cannot be marked.
- PAR-BR-35: Removing the mark gives no access. That is a separate step (R2-Q3).
- PAR-BR-36: A parent who is marked for **any** child of the school never gets app access automatically, for any child (R2-Q4).
- PAR-BR-37: For a child where this parent is not marked, staff with `parents.edit` can still give access by hand. Choosing this parent as primary contact of another child is also allowed, and gives access there.
- PAR-BR-38: Marking a parent for one child does not take away access they already have for another child.
- PAR-BR-39: The mark ends with the link. The unlink dialog warns that it will be lost.
- PAR-BR-40: Only people with `parents.edit` see the mark. For everyone else it is missing from every API answer, and no message mentions it. An admissions officer who registers a sibling of a marked parent sees only that the parent has no app access (R2-Q5).
- PAR-BR-41: Removing access and setting the mark never change the pick-up permission, and the texts say so (developer, with the approval).

## Changed rules of the students module

Approved by the developer on 2026-12-04. The developer tells the students session, which updates its own spec. Nothing in `docs/modules/students/` is changed here.

| Students rule | What changes |
| ------------- | ------------ |
| STU-BR-26: who gets app access | The next guardian with a mobile is skipped if the parent is marked for any child of the school (PAR-BR-36). Choosing by hand follows PAR-BR-29 to 35 |
| STU-BR-26: linking while the second place is empty | Only the newly linked guardian can get it. Nobody else’s access changes (PAR-BR-43) |
| STU-BR-27: a guardian without access becomes the primary contact when 2 others have it | Unchanged, but the one who loses access is not marked |
| STU-BR-65: make primary contact | Also refused if this guardian is marked for this child (PAR-BR-34) |
| STU-BR-67: free access after unlinking | Goes to the next guardian with a mobile who is not marked for any child. If there is none, the place stays empty |

## Differences from Figma

"Until" means the difference ends when the named module exists.

| # | Figma | What we do | Decided |
| - | ----- | ---------- | ------- |
| 1 | AD-PAR-04 unlinks Neha, the primary contact of Diya | Refused until another guardian has taken over | STU-BR-67 |
| 2 | AD-PAR-02, V-PAR-02: the mobile is required | Optional, as in registration | STU-BR-22 |
| 3 | AD-PAR-01, 02, 03: invitations, app status, "last seen" | Hidden, until the parent app | STU R1-Q8 |
| 4 | AD-PAR-03: Message parent, communication history, "Fees: no dues"; bus details in the children's rows | Hidden, until their modules | STU R1-Q3 |
| 5 | AD-PAR-02, 03: app language, preferred contact, ID proof | Left out | R1-Q4 |
| 6 | AD-PAR-03: "parent at Greenfield since 3 Jun 2019"; AD-PAR-01: "new" | Left out: there is no reliable date, and "new" is not defined | R2-Q7 |
| 7 | AD-PAR-01: 6 rows per page | 25 rows | R1-Q12 |
| 8 | Annotations: roles "Admins" | Also admissions officers and class teachers, as above | R1-Q3, R1-Q11 |
| 9 | AD-PAR-02: the relationship is always shown | Only once a child is chosen | R1-Q2 |
| 10 | AD-PAR-03: one link, "Unlink Diya Sharma" | Every child that can be unlinked has its own action | follows from STU-BR-67 |
| 11 | AD-PAR-02, 04, 05: "her", "daughter", first names, texts about the app, SMS and the gate team | New texts, below | STU-Q-005 |
| 12 | AD-PAR-05: admission number `GIS-2026-0402` for a child who joins in April 2027 | `GIS-2027-…` | students difference 38 |
| 13 | Global search, notifications, links to modules that do not exist | Hidden, until their modules | students difference 37 |

## Message texts

Approved by the developer on 2026-12-04. They move to `shared/src/messages/` in stage 4. Dates and times are in the school's time zone. Texts that already exist in the students module are reused.

| Case | Text |
| ---- | ---- |
| Name missing (shared text of the students module) | "Enter the parent’s full name, as on their ID proof" |
| Mobile without 10 digits | "Enter a 10-digit mobile number" |
| Mobile with a wrong first digit (shared text of the students module) | "A mobile number starts with 6, 7, 8 or 9" |
| Mobile in use (shorter than the text of STU-Q-005, because no student is being linked here) | "Already used by parent Ananya Rao" |
| Alternate number wrong | "Enter a 10-digit phone number, with the area code for a landline" |
| Alternate number same as the mobile | "Enter a number that is different from the mobile number" |
| Relationship missing | "Choose how Neha Sharma is related to Myra Sharma"; when adding a parent: "Choose the relationship" |
| Mobile emptied while the parent has app access | "Neha Sharma has app access and needs a mobile number" |
| Address of a primary contact emptied | "Neha Sharma is a primary contact and needs an address" |
| Parent changed by someone else | "Meera Nair changed this parent’s details on 4 Dec 2026 at 2:05 PM, so your changes were not saved. They are still on this page. Open the parent in a new tab to see the latest details, then make your changes there." |
| Parent added | "Kavitha Reddy is added." With children: "Kavitha Reddy is added and linked to Arjun Reddy and Meghana Reddy." |
| Child linked | "Myra Sharma is now linked to Neha Sharma." |
| Unlink dialog | "Unlink Diya Sharma from Neha Sharma?" "Neha Sharma will no longer be a guardian of Diya Sharma. Diya Sharma’s records stay, and the other guardians stay linked." |
| Unlink dialog, the guardian is marked (only with `parents.edit`) | adds: "The “No app access” mark for Diya Sharma will be lost." |
| Child unlinked | "Diya Sharma is no longer linked to Neha Sharma." |
| Unlinking the only guardian | "Neha Sharma is the only guardian of Diya Sharma. Link another guardian first." |
| Unlinking a primary contact | "Neha Sharma is the primary contact of Diya Sharma. Make another guardian the primary contact first." |
| Giving access while another guardian has it | "Give app access to Sunita Sharma? Rohit Sharma will lose app access for Diya Sharma and may get it again automatically later." |
| Giving access without a mobile | "Sunita Sharma needs a mobile number to have app access" |
| Removing access | "Remove app access from Rohit Sharma? Rohit Sharma is marked “No app access” for Diya Sharma and cannot become the primary contact until the mark is removed. This does not change the pick-up permission." |
| Setting the mark directly | "Mark Rohit Sharma “No app access” for Diya Sharma? Rohit Sharma cannot get app access or become the primary contact until the mark is removed. This does not change the pick-up permission." |
| Access or primary contact for a marked guardian | "Rohit Sharma is marked “No app access” for Diya Sharma. Remove the mark first." |
| Marking the primary contact, or removing their access | "Neha Sharma is the primary contact of Diya Sharma and always has app access" |

## Data

- Owner: `parents` and `student_guardians` pass from students to this module (DEC-006). They are extended only by new migrations. Existing migrations are never edited.
- New data, designed in stage 3 and shown to the developer before any migration is written:
  - parent: alternate number, version, who changed the details last and when;
  - guardian link: the mark "No app access", pick-up permission;
  - a new table with the record of unlinked guardians (PAR-BR-42).
- Locks follow the order in [students/db.md](../students/db.md), "Locks and transactions": the student, then the parents by ascending id. Emptying a mobile locks the parent before looking for app access (`clearParentMobile`). Giving access locks the parents (`makePrimaryContact`). Because of PAR-BR-36, setting or removing a mark must also lock the parent, and automatic access must read the marks under that lock.
- Sensitive data: names, phone numbers, emails, addresses and occupations of parents, and the mark, which can point to a family dispute. Never in logs. The mark is also never in exports.
- Retention: a parent is kept. No rule deletes one. How long is open for the school's data protection owner, as for students.

## Interfaces

Written in stage 4, after "students contract pushed". Fixed now:

- Every route uses auth's `authenticate` and `requirePermission`. The school comes from the signed-in account.
- Schemas and messages live in `shared/`.
- `hasAppAccess` has the same name and meaning as in the students contract. The mark is in the answer only for people with `parents.edit`.
- There is one implementation of linking, in the students module.

## UI/design references

Section "Parents" (306:23604), 21 frames, desktop 1440. Page registry: `figma.md` (stage 2). Screens and controls that Figma does not have: [PAR-Q-001](../../execution/parents/questions/PAR-Q-001-missing-frames.md).

## Dependencies

| # | This module needs | From | Until then |
| - | ----------------- | ---- | ---------- |
| 1 | The students contract, with `hasAppAccess` and the guardians' version | "students contract pushed" | Stage 4 does not start |
| 2 | Sidebar, top bar, user menu and shared components | "layout pushed" | The screens do not start |
| 3 | The linking code | Students, part 2 | "Link a child" and "Children" on Add parent stay hidden, and the API accepts no children |
| 4 | "Make primary contact" | Students, part 2 | A primary contact cannot be unlinked, because nobody can take over |

**Work this module does in students code (developer, 2026-12-04).** The students session builds registration and linking before the mark exists. After `origin/feature/students` is merged into this branch, this module adds the following, each with tests:

1. **Registration and linking:** automatic access skips a parent who is marked for any child of the school (PAR-BR-36).
2. **Make primary contact:** refused for a guardian who is marked for this child (PAR-BR-34). It follows from the developer's answer, although only registration and linking were named.
3. **Registration that fills an empty address (STU-BR-84):** raises the parent's version, so that an open edit page cannot overwrite the address (PAR-BR-20, 21).

Students part 2 does not wait for this module's migration. It builds linking and "Make primary contact" without the mark (developer, 2026-12-04). Until 1 and 2 are done, the mark must not be offered to a real school.

## Known risk

Accepted by the developer on 2026-12-04: a parent who is marked "No app access" for one child still gets access to **another** child as primary contact, through registration or a CSV import. The admissions officer who does this does not see the mark (PAR-BR-37, 40), so nobody is warned. Staff with `parents.edit` must check and mark the parent for that child too, after another guardian has become the primary contact.

## Acceptance criteria

List, profile and access

- [ ] The list shows only the signed-in account's school. Search, filters, sorting and paging work together, and every Figma state appears.
- [ ] A class teacher sees only the parents of their own section's current students, and never a sibling in another class. Any other parent is "not found".
- [ ] Every action is refused without its permission. An export has only the four columns, and a teacher cannot export.

Adding and editing

- [ ] A parent can be added with only a name. An admissions officer can add one, and is refused if the request has children.
- [ ] If one of several chosen children cannot be linked, nothing is saved.
- [ ] A mobile used by another parent of the school is refused with that parent's name. An alternate number may be a landline and may be shared, but not be the parent's own mobile.
- [ ] A correction is visible for all siblings. A mobile cannot be emptied while the parent has app access, also when both happen at the same moment.
- [ ] The second of two people who save the same parent is refused, loses no entries, and sees who saved and when.

Unlinking and app access

- [ ] The only guardian and a primary contact cannot be unlinked. After any unlinking, the student has exactly one primary contact.
- [ ] A child never has more than 2 guardians with app access, also when two people change it at the same moment.
- [ ] Each unlinking is recorded with who did it and when, also whether the guardian was marked.
- [ ] Removing access marks the guardian at once, leaves the place empty and keeps the pick-up permission. Replacing a guardian does not mark them.
- [ ] A marked guardian cannot get access or become the primary contact for that child until the mark is removed.
- [ ] A parent marked for one child gets no automatic access when a sibling is registered, when they are linked to another child, or when a place becomes free. This also holds if the mark is set at the same moment.
- [ ] The same parent can be given access by hand, or be chosen as primary contact, for a child where they are not marked.
- [ ] No API answer, message or export shows the mark to anyone without `parents.edit`.

All

- [ ] Every validation message is the same in the API response, the form and on screen.

## Tests and verification

- shared: every schema, each rule and exact message.
- backend: service and supertest tests on the `_test` database, including school isolation, permissions, the teacher's view, the mark in registration and linking, and simultaneous changes on separate connections.
- frontend: RTL tests of each page and state.
- e2e: find, add, edit, link, unlink, app access, and message parity.
- All listed in `docs/execution/parents/TEST-CASES.md`.

## Open questions and assumptions

Answered: [PAR-Q-002](../../execution/parents/questions/PAR-Q-002-record-unlinking.md), the system records who unlinked a guardian.

Assumptions, reversible, approved with this spec:

1. **CSV import:** the parent in a row becomes the child's primary contact (STU-BR-34). This counts as chosen by staff, so a parent who is marked for another child still gets access for the imported child.
2. **Children who left:** a mark on a link to a child who left still counts for PAR-BR-36. Links of children who left are frozen (STU-BR-83), so that mark can no longer be removed. Staff can still give the parent access by hand for other children.
3. **Profile:** children who left stay listed on the profile, shown as "Left" and without actions. They are not counted.
4. **Search by mobile** ignores spaces and a leading +91.

Open for the designer: PAR-Q-001.
