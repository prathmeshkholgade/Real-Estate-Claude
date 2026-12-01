# Validation Rules (Joi, shared by backend and frontend)

This is a fixed rule for every form and every API: apply it without asking. Every validation error message must be visible in all three places, with the exact same text: the backend API response (`error.fields`), the frontend form validation, and on screen in the UI under the field it belongs to.

## One source of truth
- All Joi schemas live in `shared/src/schemas/<module>.schema.js`, built with the `Joi` exported by `@real-estate/shared` (never `import Joi from 'joi'` in `backend/` or `frontend/`: Joi refuses to combine schemas from two Joi copies).
- Every schema is validated with the shared `VALIDATION_OPTIONS` (`abortEarly: false`, `convert: true`, unknown keys refused, never stripped) and its errors are mapped by the shared `joiErrorToFields` / `validateWith`, in the API and in the form alike.
- All user-facing validation messages live in `shared/src/messages/<module>.messages.js` (plus `common.messages.js` for generic ones).
- `backend/` and `frontend/` import both from the `shared` workspace package. Never redefine a rule or retype a message string in either app.
- The one exception: the backend env config schema (`backend/src/config/env.js`, built with the shared `Joi`) is the only Joi schema allowed in `backend/`. It validates developer configuration, not user input, and its messages go to the developer's console only.
- A schema never contains an inline string literal as a message. Every message is a reference to a messages constant, set with `.messages({ '<joi error code>': m.<key> })` for every error code the rule can produce, so Joi's default English text never reaches a user.

## Every field is validated explicitly
For each field, decide and encode:
- Type and conversion (for example `Joi.number()` converts query strings and form inputs that arrive as strings, because `convert: true`)
- Required vs optional vs nullable (`.required()`, `.optional()`, `.allow(null)`), and whether empty string counts as missing (`string.empty`, or `.allow('')`)
- Trimming and normalization (`.trim()`, `.lowercase()` for emails), before any format check
- Length bounds (`min`/`max`). `max` must be less than or equal to the DB column length.
- Format (`.email({ tlds: false })`, `.pattern(regex)` for phone, postcode, slug, and so on), enums via `.valid(...values)` matching the DB ENUM
- Numeric range, integer vs decimal, precision for money/area
- Cross-field rules via `Joi.ref`, `.when` or `.custom` on the field the error belongs to, so the error path lands on the right field
- Unknown keys: refused by the shared options (`allowUnknown: false`); never `.unknown(true)` on a request schema. The API reports each one with `commonMessages.unknownField`

## Error contract (backend responses)
Validation failures return HTTP 422 with this exact shape:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "<common.messages invalidInput>",
    "fields": { "email": ["<message from shared>"] }
  }
}
```
- `fields` keys are the dotted field paths used in the frontend form, so the form can call `setError(path, ...)` directly.
- Non-validation errors may add `error.details` (safe values such as an unlock time); `message` is always a shared message.
- Other error codes (`NOT_FOUND`, `CONFLICT`, `UNAUTHORIZED`, `FORBIDDEN`, `INTERNAL_ERROR`) are defined in `shared/src/errors/codes.js` with their messages.
- Unique-constraint failures from MySQL (for example a duplicate email) are mapped to a field error using the shared message, not the raw Sequelize text.

## Frontend usage
- Forms use `react-hook-form` with `joiResolver(<sharedSchema>, VALIDATION_OPTIONS)` (`@hookform/resolvers/joi`; schema and options from `@real-estate/shared`).
- Server `fields` errors are mapped back into the form with `setError`. The UI never rewrites the message.

## Parity checks (required for each schema)
- A Jest test in `shared/` covers valid input, every individual rule failure, and asserts the exact message constant.
- A backend integration test (supertest) posts the same invalid payloads and asserts the same messages in `error.fields`.
- At least one Playwright test per form submits invalid input and asserts the on-screen message equals the shared constant.
