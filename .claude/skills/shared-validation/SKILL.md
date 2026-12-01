---
name: shared-validation
description: Create or update Joi schemas and their error messages in the shared package so backend and frontend validate every field identically with identical messages. Use whenever a form, request body, query or params shape is added or changed, or when the user mentions validation, Joi, or error messages.
argument-hint: "<module-name> [schema name]"
---

# Shared validation (Joi)

Rules: `.claude/rules/validation.md`. Check current Joi syntax with context7 if unsure (the project targets Joi 18). Always use the `Joi` exported by `@real-estate/shared` (`shared/src/validation/joi.js`), never `import Joi from 'joi'` elsewhere: Joi refuses to combine schemas built by two different Joi copies.

## Steps
1. **Collect fields** from the module spec, `db.md` (types, lengths, enums, nullability) and the Figma pages (labels, placeholders, required markers, helper text). Build a table: field | type | required | min/max | format | enum | cross-field rule | message keys. Ask the user about any rule that is not stated (for example password policy or phone format). Do not invent business rules.
2. **Messages first**: add constants to `shared/src/messages/<module>.messages.js`. Reuse `common.messages.js` for generic text. Use stable keys and human wording, for example:
   ```js
   export const itemMessages = {
     title: {
       required: 'Title is required',
       max: 'Title must be at most 150 characters',
     },
     price: {
       required: 'Price is required',
       positive: 'Price must be greater than 0',
     },
   };
   ```
3. **Schema**: `shared/src/schemas/<module>.schema.js`. Every Joi error code a rule can produce maps to a message constant through `.messages({...})`, never a literal string and never Joi's default text:
   ```js
   import { Joi } from '../validation/joi.js';
   import { itemMessages as m } from '../messages/item.messages.js';
   import { LIMITS } from '../limits.js';

   export const createItemSchema = Joi.object({
     title: Joi.string().trim().max(LIMITS.item.title).required().messages({
       'any.required': m.title.required,
       'string.empty': m.title.required, // '' and whitespace-only after trim
       'string.base': m.title.required,
       'string.max': m.title.max,
     }),
     price: Joi.number().positive().required().messages({
       'any.required': m.price.required,
       'number.base': m.price.required,
       'number.positive': m.price.positive,
     }),
   });
   export const updateItemSchema = createItemSchema.fork(['title', 'price'], (s) => s.optional());
   ```
   - Objects refuse unknown keys (the shared `VALIDATION_OPTIONS` set `allowUnknown: false`); never use `.unknown(true)` on a request schema.
   - Normalize in the schema (`.trim()`, `.lowercase()`, `.uppercase()`): with `convert: true` the validated value is the normalized one. Trim before checking a format (for an email: `Joi.string().trim().lowercase().max(254).email({ tlds: false })`).
   - Cross-field rules: `Joi.ref('other')`, `.when(...)`, or `.custom()` on the field the error belongs to, so the error path is that field.
   - Keep numeric limits in `shared/src/limits.js`, so migrations can be checked against the same numbers for VARCHAR lengths.
   - Export separate schemas for create, update, list query (`paginationQuerySchema.keys({...})` with filters and a sort allow-list) and `:id` params.
4. **Tests** in `shared/src/schemas/__tests__/<module>.schema.test.js`: one valid fixture; then, per field and per rule, a failing case asserting `validateWith(schema, input).fields[field]` equals the exact message constant (this is exactly what the API returns in `error.fields`). Include boundary values (max, max+1, empty, whitespace-only) and an unknown key.
5. **Wire up** (only if the apps exist): backend route `validate({ body: createItemSchema })`; frontend `useForm({ resolver: joiResolver(createItemSchema, VALIDATION_OPTIONS) })` (both imported from `@real-estate/shared`, `joiResolver` from `@hookform/resolvers/joi`); add a supertest case and a Playwright case asserting the same message (see the rules file).
6. If a column length or enum changed, flag that a migration is needed and that `/db-design-review` should be run.

## Done when
- [ ] No literal message strings in schemas, backend or frontend; no Joi default message can reach a user
- [ ] Every field has explicit type, required-ness, bounds and format
- [ ] Schema tests pass and cover every message
- [ ] Limits and enums match the DB
