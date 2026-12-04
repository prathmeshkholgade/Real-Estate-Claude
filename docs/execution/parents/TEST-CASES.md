# parents test cases

Every test written for this module, how it was tested and the latest result. Update it in the same commit as the tests. One row per test case; link the ticket it proves.

| ID | Ticket | What is tested | Type | How it was tested (steps / input) | Expected result | Test file | Result (date) |
| -- | ------ | -------------- | ---- | --------------------------------- | --------------- | --------- | ------------- |
| PAR-TC-001 | stage 3 | Alternate number: format | database | Insert 8 wrong numbers (first digit 0, no +91, too short or long, other country, a space, a line break, empty) and 4 right ones, twice the same number | Wrong ones refused by name; a landline, a mobile and NULL accepted; not unique | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-002 | stage 3 | Alternate number is not the own mobile | database | Insert both the same; change either one to the other | Refused whichever changes; another parent's mobile is accepted | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-003 | stage 3 | Who changed a parent last | database | Account of another school (both ways), super admin, missing account, on insert and update; then delete the account | Refused; after the deletion only this column is empty | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-004 | stage 3 | The mark and the slots | database | Mark the primary contact or the second guardian; give a marked guardian slot 1 or 2 | Refused by the CHECK; the mark of one child does not stop slot 1 of another | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-005 | stage 3 | Defaults for code that does not know the new columns | database | Insert a parent and a link with the old columns only; mark a guardian who may pick up | No mark, no pick-up, version 1, changed now; the mark leaves the pick-up permission | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-006 | stage 3 | School isolation of unlinkings | database | Student, parent and account of the other school (both ways) or missing | Refused by name | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-007 | stage 3 | An unlinking never changes | database | Update each kind of column; record the same guardian twice | Every update refused; the second record accepted | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-008 | stage 3 | Deleting around an unlinking | database | Delete its student, its parent, its account | Student and parent refused; the account goes and the row stays | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-009 | stage 3 | Definition of `guardian_unlinkings` | database | Compare information_schema with the design | Exactly the designed columns, indexes, keys and triggers | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-010 | stage 3 | Models write and read | database | Create all three through Sequelize and load the associations | Every new column comes back; a marked guardian has no app access | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-011 | stage 3 | Model and limit equal the columns | database | Compare the model's fields and the length limit | Equal | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-012 | stage 3 | Down and up | database | Run down, look for leftovers, run up | Only the three tables and 4 triggers differ; afterwards the schema is the same | `backend/src/models/__tests__/parents.migration.test.js` | pass (2026-12-04) |
| PAR-TC-013 | stage 3 | Existing rows | database | A parent and a link from April, then up | Every old value stays (also updated_at); "last changed" is the day the parent was added | `backend/src/models/__tests__/parents.migration.test.js` | pass (2026-12-04) |
| PAR-TC-014 | stage 3 | Up fails | database | Stop at every single step (more than 20) | Nothing is left behind each time; then it runs | `backend/src/models/__tests__/parents.migration.test.js` | pass (2026-12-04) |
| PAR-TC-015 | stage 3 | Giving the second place | database | Give it to Sunita while Rohit has it | Rohit loses it and is not marked | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-016 | stage 3 | Removing access | database | Remove it from Rohit, try to give it back, mark and unmark twice, give it | Marked at once, place empty, refused until the mark is gone, pick-up unchanged | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-017 | stage 3 | Primary contact and only guardian | database | Mark and unlink the primary contact; unlink the last guardian | Refused | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-018 | stage 3 | Unlinking | database | Unlink Rohit; next are a parent marked for another child, one without a mobile, one who may | The third gets the place; who, what and the mark are recorded; a place emptied on purpose stays empty | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-019 | stage 3 | A student who left | database | All five changes of a guardian | Refused | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-020 | stage 3 | Emptying a mobile or address | database | For the primary contact, the second guardian and one without access; a save without a change | Refused only where access or primary contact needs it; no change raises no version | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-021 | stage 3 | Mark first, then a registration of a sibling | database | The mark's transaction is held open | The registration waits, sees the mark, skips the guardian | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-022 | stage 3 | Registration first, then the mark | database | The registration is held open | The mark waits; the access given for the sibling stays | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-023 | stage 3 | Mark first, then unlinking at a sibling | database | The mark is held open; the unlinking frees a place | It waits and skips the marked guardian | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-024 | stage 3 | Removing a mark, then a registration | database | The removal is held open | The registration waits and gives access | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-025 | stage 3 | Known risk | database | Register a sibling with the marked parent as primary contact | Access is given there (accepted by the developer) | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-026 | stage 3 | Emptying a mobile against giving access | database | Both orders, the first held open | The second waits and is refused | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-027 | stage 3 | Two changes of one child's guardians | database | 6 kinds of change in pairs, also twice the same, 20 rounds | One saved, one refused as changed; nothing lost | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-028 | stage 3 | Four people save one parent | database | Same version, 20 rounds | One saved, three refused | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-029 | stage 3 | Four people change two siblings | database | Mark or primary contact, unlinking, registration, emptying a mobile, 20 rounds | No raw database error; nobody marked or without a mobile has access; each child has a primary contact | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-030 | stage 3 | "Make primary contact" that does not know the mark yet | database | Run the students protocol for a marked guardian | MySQL refuses it and nothing changes | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-031 | stage 3 | Who can read the mark | database | Load a marked link directly, through the parent and through the student | The mark is in no answer; only the scope `withMark` reads it | `backend/src/models/__tests__/parents.schema.test.js` | pass (2026-12-04) |
| PAR-TC-032 | stage 3 | Mark first, then linking to a sibling | database | The mark is held open; the sibling's second place is empty | Linking waits and gives no access | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-033 | stage 3 | Linking first, then the mark | database | Linking is held open | The mark waits; the access given for the sibling stays | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-034 | stage 3 | Two parents get one mobile at once | database | The first save is held open | The second waits and is refused with the first parent's name | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-035 | stage 3 | Mobile and alternate number become equal | database | Change either one; move the old mobile to the alternate number | Refused whichever changes; the move is saved | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |
| PAR-TC-036 | stage 3 | Linking while the second place is empty | database | Link one without a mobile, then Kavitha, then another one, while Rohit and Sunita have no access; then give it to Sunita by hand | Only Kavitha gets the place; nobody else changes; by hand Sunita gets it; never more than 2 | `backend/src/models/__tests__/parents.concurrency.test.js` | pass (2026-12-04) |

Types:
- **database**: Jest against MySQL (the `_test` database), without the API.
- **unit**: Jest, one function or schema (`shared/`, backend services, frontend components).
- **integration**: Jest + supertest against the API and the `_test` database.
- **e2e**: Playwright against the running app.
- **manual**: checked by hand (for example Figma screenshot comparison); say what was compared.

## Validation parity

For every form field rule: the same invalid input, the message from `shared/`, and the three places it was checked.

| Field | Invalid input | Shared message key | Schema test (shared) | API test (`error.fields`) | UI test (on screen) |
| ----- | ------------- | ------------------ | -------------------- | ------------------------- | ------------------- |

## Not tested

- **Registration, linking and "Make primary contact" in the students code** do not know the mark yet. PAR-TC-018, 021 to 025, 032 and 033 prove the rule with `backend/src/test/parentsProtocol.js`. The real code gets its own tests when this module adds the checks (board, "Dependencies on students").
- **PAR-BR-40** (who sees the mark) is a matter of the API: stage 6.
- **The migration with many rows** was not timed. It rewrites `parents` once; a school has a few thousand parents.
