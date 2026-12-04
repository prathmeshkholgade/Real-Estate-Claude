# STU-Q-006: Controls the decided rules need but Figma does not have

- **Status:** open (designer)
- **Blocks:** only the control named in each row (the database and the API are not blocked)
- **Asked by:** students session, 2026-12-03

## Context

| Frame | Needed | Why | Until then |
| ----- | ------ | --- | ---------- |
| AD-STU-02 | A session field: current or next academic session | R2-Q20 | The wizard uses the current session |
| AD-STU-02 | The duplicate warning for a registered student | R2-Q22, text approved | The existing warning with the approved text |
| AD-STU-02 | "Delete draft", with a confirmation | R2-Q21 | Drafts are deleted only by the 90-day rule |
| AD-STU-11, 13 | "Cancel transfer", with a confirmation | R1-Q6, R2-Q27 | Available in the API only |
| AD-STU-12 | Undo on the profile until the change takes effect | R2-Q24 | Undo only on the message |
| AD-STU-16 | Changing a linked guardian's relationship | STU-BR-64 | Available in the API only |
| AD-STU-16 | "Make primary contact" for a linked guardian, with the refusal when there is no mobile | STU-BR-65, text approved | Available in the API only |
| AD-STU-23 | "Mark verified" on a document awaiting review | R2-Q26 | Available in the API only |
| AD-STU-23 | **Before go-live:** an upload control with a type choice (and the session of a report card) | Figma mentions the choice but has no frame. Optional documents never show as Missing (STU-BR-51), so they have no row to upload from, also not after a deletion | Upload only from the row of a listed document. An optional document can be replaced there, but not added; the API accepts it |
| AD-STU-23 | The documents tab for a teacher, who cannot open files | R2-Q15 | The same tab without actions |

## Options

1. The designer adds them (recommended).

## Answer

Developer, 2026-12-03: the session field was asked for explicitly; the others follow from accepted recommendations. Waiting for the frames.

Developer, 2026-12-04: the upload control with a type choice also waits for the designer, and must be solved before a real school goes live.
