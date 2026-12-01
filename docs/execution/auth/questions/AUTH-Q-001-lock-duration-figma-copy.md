# AUTH-Q-001: Lock length is 5 minutes, but Figma says 15

- **Status:** answered (2026-11-30)
- **Blocks:** nothing
- **Asked by:** auth session, 2026-11-30

## Context

Figma V-LOG-03, BR-LOG-01, the cover question Q-LOG-01 and the copy on AD-LOG-01 / Error ("After 5 attempts the account locks for 15 minutes") and / Locked ("Account locked for 15 minutes") all say 15 minutes.

## Options

1. 15 minutes, as in Figma.
2. 5 minutes (chosen by the developer).

## Answer

Developer, 2026-11-30: "Lock duration 5 minutes." 5 wrong passwords in a row still trigger the lock. The lock length is a setting. The UI copy says "5 minutes"; the designer should update the Figma copy and Q-LOG-01.
