# Module Inventory

Each module has its own folder: copy `_template/` to `docs/modules/<module>/`.

- `README.md`: spec (scope, workflows, business rules, API contract, acceptance criteria)
- `figma.md`: Figma page registry (one row per page/frame, used by `/figma-to-module`)
- `db.md`: tables and ERD for the module (from `/db-design`)

Start a module with `/new-module <name>`.

| Module        | Folder         | Status                                          | Owner   | Dependencies   | Figma      |
| ------------- | -------------- | ----------------------------------------------- | ------- | -------------- | ---------- |
| auth | [auth/](auth/) | Done, waiting for the merge into `testing` | auth session | – | [figma.md](auth/figma.md) |
| students | – | Planned | – | auth | Figma section "Students" (306:23603) |
| parents | – | Planned | – | auth, students | Figma section "Parents" (306:23604) |
