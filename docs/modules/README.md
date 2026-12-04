# Module Inventory

Each module has its own folder: copy `_template/` to `docs/modules/<module>/`.

- `README.md`: spec (scope, workflows, business rules, API contract, acceptance criteria)
- `figma.md`: Figma page registry (one row per page/frame, used by `/figma-to-module`)
- `db.md`: tables and ERD for the module (from `/db-design`)

Start a module with `/new-module <name>`.

| Module        | Folder         | Status                                          | Owner   | Dependencies   | Figma      |
| ------------- | -------------- | ----------------------------------------------- | ------- | -------------- | ---------- |
| auth | [auth/](auth/) | Done, waiting for the merge into `testing` | auth session | – | [figma.md](auth/figma.md) |
| students | [students/](students/) | In progress (stage 3, database, finished) | students session | auth | [figma.md](students/figma.md) |
| classes & sections | – | Next module after students; needed before a real school goes live | – | auth, students | Figma section "Classes & sections" (394:54237) |
| parents | [parents/](parents/) | In progress (stage 3, database) | parents session | auth, students | Figma section "Parents" (306:23604) |
