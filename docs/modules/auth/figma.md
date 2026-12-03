# auth – Figma pages

One row per Figma page/frame. Used by `/figma-to-module`. Status: `todo` | `in-progress` | `matches-figma` | `needs-design-answer`.

File key `xDYOVupqR2rj80pAQUKnfS`, page "04 - School Administration", section "Log in flow" (306:23601). Every frame is desktop 1440 × 1000; there is no mobile frame. Each frame has an "Annotation · <frame name>" next to it (numbered markers, purpose, buttons and fields, rules) and 99 Spec (314:32406) holds the V-/BR-/INT- rules. Links use `https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=<id>`.

## AD-LOG-01 Login (route `/login`)

| Page / state | Figma URL (with node-id) | Route | Breakpoints in Figma | Status | Notes |
| ------------ | ------------------------ | ----- | -------------------- | ------ | ----- |
| AD-LOG-01 Login / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-2 | /login | desktop 1440 | matches-figma | Brand panel (logo, school name, portal description with session, access note) + login card: Email or staff ID, Password (show/hide), Keep me logged in, Forgot password?, Log in, security note. Branding from the public branding endpoint (INT-LOG-02). Built in AUTH-001 (2026-12-01) in `frontend/src/modules/auth/pages/Login/`, compared at 1440 × 1000 (screenshots in `docs/execution/auth/screenshots/AUTH-001/`). Submit is AUTH-002. |
| AD-LOG-01 Login / Field error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-15225 | /login | desktop 1440 | matches-figma (1 open question: password placeholder) | Field message under Password: "Enter your password" (V-LOG-02). Email or staff ID uses the same pattern (V-LOG-01). Messages come from `shared/` (client `loginSchema` or the API's `error.fields`, same text). Built in AUTH-002 (2026-12-01), compared at 1440 × 1000 and checked at 1366 × 768, 1280 × 720, 375 × 812 (`docs/execution/auth/screenshots/AUTH-002/`). The empty password field shows no placeholder (Figma shows "Enter your password" inside it: design question). |
| AD-LOG-01 Login / Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-56 | /login | desktop 1440 | matches-figma | Alert above the fields: "That email and password don't match" + "Check them and try again, or reset your password. After 5 attempts the account locks for 5 minutes." (Figma says 15: AUTH-Q-001; Figma's curly apostrophe vs the shared straight one). The same alert also shows the disabled, not-staff and no-mobile messages, 429 and 500 (assumed): the title is the API's `error.message` unchanged, the second line only for `INVALID_CREDENTIALS` (`authMessages.alerts.invalidCredentials` with `details.threshold` / `lockMinutes`). Built in AUTH-002 (2026-12-01) with the shared `Alert` (tone error), compared at 1440 × 1000 and checked at 1366 × 768, 1280 × 720, 375 × 812. |
| AD-LOG-01 Login / Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-114 | /login | desktop 1440 | matches-figma | All fields, the checkbox and Forgot password disabled; Log in shows loading. Built in AUTH-002 (2026-12-01): disabled inputs use the grey eye and grey check icons from Figma (`icon-eye-disabled.svg`, `icon-check-disabled.svg`), compared at 1440 × 1000. |
| AD-LOG-01 Login / Locked | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-15283 | /login | desktop 1440 | matches-figma | Alert: "Account locked for 5 minutes" + "There were 5 wrong passwords in a row. Try again at {time}, or reset your password to unlock now." (Figma says 15: AUTH-Q-001). Password and Log in disabled; Forgot password stays active. Built in AUTH-003 (2026-12-01) with the shared `Alert` (tone error): title `alerts.lockedTitle` from `details.lockMinutes`, body the API's `error.message` unchanged (holds `details.unlockTime`, in the school's zone). Email or staff ID and Keep me logged in stay active. After the 423 the focus goes to Email or staff ID. The state ends when the lock time has passed, measured in server time (`unlockAt` minus the response's `Date` header, or `lockMinutes` without it), or when the identifier becomes another account (its normalized value differs; assumed, no rule in Figma). Compared at 1440 × 1000 and checked at 1366 × 768, 1280 × 720, 375 × 812 (`docs/execution/auth/screenshots/AUTH-003/`). |

## AD-LOG-02 Two-step verification (route `/login/verify`)

| Page / state | Figma URL (with node-id) | Route | Breakpoints in Figma | Status | Notes |
| ------------ | ------------------------ | ----- | -------------------- | ------ | ----- |
| AD-LOG-02 Two-step verification / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32637 | /login/verify | desktop 1440 | matches-figma | Built in AUTH-004 (2026-12-02) in `frontend/src/modules/auth/pages/TwoStepVerification/`, compared at 1440 × 1000 and checked at 1366 × 768, 1280 × 720, 375 × 812 (`docs/execution/auth/screenshots/AUTH-004/`); the field starts empty (Figma shows a sample code). Title "Enter the 6-digit code", subtitle with masked mobile and name ("We sent it by SMS to +91 98450 ••••5 for Meera Nair. The code works for 5 minutes."), Verification code field, "Resend code (again in 0:24)" countdown (30 s, BR-LOG-04), Verify code, security note. Only for admin roles (BR-LOG-06). |
| AD-LOG-02 Two-step verification / Verifying | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=339-36214 | /login/verify | desktop 1440 | matches-figma | Code field locked, Verify code loading. Built as read-only (keeps the Figma look; the input stays focusable), Resend code disabled while the code is checked (annotation: "buttons are locked"). Compared at 1440 × 1000. |
| AD-LOG-02 Two-step verification / Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32933 | /login/verify | desktop 1440 | matches-figma (1 difference) | Success alert "Verified" / "Opening your dashboard…", then redirect to Home (placeholder for AD-DSH-01, AUTH-Q-003). Shared `alerts.verifiedTitle/Text`; Home opens after 1 s (assumed, no duration in Figma). Difference: Resend code is disabled (grey) while Home opens; Figma shows it enabled in brand blue (design question). Compared at 1440 × 1000. |
| AD-LOG-02 Two-step verification / Wrong code | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32705 | /login/verify | desktop 1440 | matches-figma (1 difference) | The API's `error.message` (shared `codeWrong` / `codeWrongOne`, already filled) under the field; the typed code stays; focus back on the field. Difference: the typed code is `text/primary`; Figma shows it `text/secondary` in the error variant (shared `TextInput`, not changed here; design question). Compared at 1440 × 1000 and the three other sizes. Field error "That code doesn't match. You have {n} tries left." Resend available. 3rd wrong code → back to /login (V-LOG-04). |
| AD-LOG-02 Two-step verification / Code expired | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32781 | /login/verify | desktop 1440 | matches-figma (1 difference) | Built with the `Alert` error tone because the frame uses the error tint and red alert-circle (not warning). Title: the API's `error.message` (`errors.codeExpired`), body `alerts.codeExpiredText`. Difference: the field stays enabled and empty (the annotation says "cleared; type the new code"), while the frame draws it in the disabled style with "—" (design question). Compared at 1440 × 1000. Alert "This code has expired" / "Codes work for 5 minutes. Choose Resend code to get a new one."; field cleared; Verify code disabled until a code is typed. |
| AD-LOG-02 Two-step verification / Resend | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32856 | /login/verify | desktop 1440 | matches-figma | `alerts.codeResentTitle` with `codeSentAt` as `h:mm AM/PM` in the browser's time zone (assumed: the resend answer has no formatted school-zone time), `alerts.codeResentText` with the masked mobile; field cleared; countdown again from `resendAvailableAt` (server time). Compared at 1440 × 1000. Info alert "New code sent at {time}" / "Check the latest SMS on {masked mobile}. Older codes no longer work."; countdown "Resend code (again in 0:30)". Max 5 resends (AUTH-BR-16) has no design. |

## Not designed yet

| Page | Figma URL | Route | Status | Notes |
| ---- | --------- | ----- | ------ | ----- |
| AD-LOG-03 Forgot password | – | /forgot-password | needs-design-answer | AUTH-Q-002. States needed: Default, Field error, Sending, Sent (generic answer). |
| AD-LOG-04 Set new password | – | /reset-password | needs-design-answer | AUTH-Q-002. States needed: Default, Field errors, Saving, Success, Link expired or already used. |
| Platform portal login (super admin) | – | admin.\<domain\>/login | needs-design-answer | AUTH-Q-004. |
| School not found | – | any route on an unknown subdomain | needs-design-answer | Unknown or inactive school slug (AUTH-BR-29). |

## Shared components seen on these pages

From the Figma component library (main component names), all for `frontend/src/components/ui/`:

- `Brand / Logo`: school logo + short name (brand panel).
- `Input / Text`: Email or staff ID, Verification code.
- `Input / Password` with `Icon / eye`: password with show/hide.
- `Checkbox` with `Icon / check`: Keep me logged in.
- `Button / Primary`: Log in, Verify code (with loading state).
- `Button / Tertiary`: Forgot password?, Resend code (with disabled countdown).
- `Alert` with `Icon / alert-circle`: Login error, Code message (error, warning/expired, info/resent, success variants).
- Layout: the two-column auth layout (560 px brand panel + form side with a 440 px card) is shared by AD-LOG-01 and AD-LOG-02, and will be reused for AD-LOG-03/04 and the platform portal.

## Implementation notes (AUTH-001, 2026-12-01)

- Tokens: `frontend/src/styles/tokens.css` holds the Figma variables and the Greenfield/Desktop text styles (Inter, self-hosted with `@fontsource/inter` weights 400/500/600/700 imported in `frontend/src/main.jsx`; no Google Fonts request, review fix 2026-12-01). Assets in `frontend/src/assets/auth/`: `icon-eye.svg`, `icon-check.svg`, `icon-alert-circle.svg`, `icon-loader.svg` (downloaded from Figma).
- Shared components in `frontend/src/components/ui/`: `AuthLayout` + `AuthCard`, `BrandLogo`, `TextInput`, `PasswordInput`, `Checkbox`, `Button` (`PrimaryButton` with `loading`, `TertiaryButton`), with the Figma hover, pressed, focus, error and disabled variants. `Alert` added in AUTH-002 (below).
- School colour: Figma's brand panel uses `color/brand/primary` (#17365D) and the logo mark `color/brand/default` (#2563EB). Neither is the school's `primaryColor` (#1F6FEB for Greenfield), and the Brand / Logo note says "Never recolour". So the page follows the Figma tokens and does **not** apply `primaryColor` (assumed; see design questions).
- Logo: the school logo (`logoUrl`) replaces the placeholder mark, 32 px high. Without a logo, or if the image fails to load, the mark shows the first letter of the short name. The short name is the wordmark. The API sends `logoUrl: null` until uploads are served.
- Long texts: the school name, description, access note, wordmark and card subtitle wrap anywhere (`overflow-wrap: anywhere`), so a long name never clips or scrolls sideways (checked at 1440, 1280 and 375 with a 112-character unbroken name).
- Session text: Figma shows "… and transport — session 2026–2027.". The page builds it from `portalDescription` (its final full stop moves after the session) and `currentSession.name`. With no current session the description is shown unchanged. Without a description no description line is shown, even when there is a session (no invented copy; design question below).
- Loading and other errors: the layout and the card render at once. The brand panel stays empty (`aria-busy`) and the subtitle keeps its line until the branding arrives. A branding error other than `SCHOOL_NOT_FOUND` (network, 5xx after two retries; 429 without retry) keeps that empty brand panel (no design, design question below); the branding is asked again on every visit. `SCHOOL_NOT_FOUND` renders the app's NotFound page.
- Default values: the Figma frame shows sample values (email, password, ticked checkbox). The real form starts empty and unticked (`loginSchema` default `keepLoggedIn: false`). The 1440 comparison types the same sample values.
- Responsive: the brand panel is `min(560px, 40%)` wide. Below 1024 px it stacks above the card (padding 32/24 px, and 24/16 px below 480 px). The card keeps 40 px padding down to 480 px and uses 24/16 px below.
- Show password: Figma has only the eye icon, so the same icon is used in both states. It is a toggle button with the fixed accessible name "Show password"; `aria-pressed` gives the state (the label no longer changes to "Hide password", review fix 2026-12-01).

## Implementation notes (AUTH-002, 2026-12-01)

- `Alert` (`frontend/src/components/ui/Alert/`, Figma 250:2601): tones `error`, `warning`, `info`, `success`, each with its Figma tint and 20 px icon (`icon-alert-error.svg`, `-warning`, `-info`, `-success` in `frontend/src/assets/auth/`). Title Label/M, body Body/S, both `color/text/primary`. Error alerts have `role="alert"`, the others `role="status"`. The Success variant's action button ("Download error report") is not built yet (no page uses it).
- Tokens added: `--color-status-error-subtle`, `--color-status-warning-text`, `--color-status-warning-subtle`, `--color-status-success-text`, `--color-status-success-subtle`.
- Loading: the inputs, the Show password toggle, the checkbox and Forgot password are disabled; the toggle and the ticked checkbox use the Figma disabled icons (grey eye, grey check) instead of the earlier 50 % opacity.
- A server `422` with `error.fields` shows only the field messages (Figma Field error has no alert) and moves the focus to the first errored field once the submit has settled; a `422` without fields, or whose fields match no form field, shows the form-level message (`applyServerErrors`' return value, the API's `error.message`) in the alert (review fixes 2026-12-01).
- `two_step_required` (admin roles): nothing is stored and the page stays as it is until AUTH-004 adds `/login/verify` (no screen invented). Since AUTH-004 the challenge goes to the auth slice (memory only) and `/login/verify` opens.

## Implementation notes (AUTH-004, 2026-12-02)

- Page `frontend/src/modules/auth/pages/TwoStepVerification/` (route `/login/verify`), same brand panel and card as AD-LOG-01; components reused: `AuthLayout`/`AuthCard`, `BrandLogo`, `TextInput`, `PrimaryButton` (loading), `TertiaryButton` size S (disabled countdown), `Alert` (error, info, success). The Figma icons (alert-circle red, info, check, loader, field error) are byte-identical to the files already in `frontend/src/assets/auth/`; no new asset or token.
- The challenge (`challengeToken`, `fullName`, `mobileMasked`, `codeExpiresAt`, `resendAvailableAt`, `triesLeft`) lives only in the auth slice. A reload or a typed `/login/verify` without it goes to `/login`.
- Countdown "Resend code (again in m:ss)": from `resendAvailableAt` measured against the response's `Date` header (as the Locked state), or 30 s (`AUTH_RULES.twoStepResendWaitSeconds`) without it. "5 minutes" in the subtitle comes from `AUTH_RULES.twoStepCodeTtlSeconds`.
- No design, existing Alert used (as assumed above): 3rd wrong code (`TWO_STEP_ATTEMPTS_EXHAUSTED`), attempt over (`TWO_STEP_CHALLENGE_ENDED`) and resend limit (`TWO_STEP_RESEND_LIMIT`) go back to `/login` with the API's message in the Login Error alert (shown once). `TWO_STEP_RESEND_TOO_EARLY` shows the API's message in the error alert and restarts the countdown from `details.retryAfterSeconds`.
- Responsive: the same rules as AD-LOG-01 (brand panel stacks above the card below 1024 px); no horizontal scroll at 375 × 812.
- Design questions (AUTH-004): Code expired field style (disabled look vs "type the new code"); Resend code colour during Success; the typed code colour in the error variant; how long Success shows before Home (1 s assumed); the "New code sent at" time zone (browser's zone assumed).

## Design questions

- The school's `primaryColor` is not used anywhere on AD-LOG-01 (the brand panel and buttons use fixed Figma tokens). Should it theme the brand panel or the brand colour? (AUTH-001, open.)
- No eye-off icon for the shown-password state (the same eye is used).
- AD-LOG-01 / Field error shows "Enter your password" as a placeholder inside the empty password field. The built field has no placeholder (the Default state has none, and using the error text as a placeholder would repeat it). Wanted? (AUTH-002, open.)
- Branding failed state: AD-LOG-01 has no design for when the branding cannot be loaded (server error, network, too many requests). The page keeps an empty brand panel next to a working login card. Should it show a message or a retry? (AUTH-001 review, open.)
- A school with a current session but no portal description: Figma's only copy is "<description> — session <name>.". The page shows no description line at all (the earlier "Session <name>" text was invented and removed). Is a session-only line wanted, and with what text? (AUTH-001 review, open.)

- Locked state: Figma has no rule for when the form is usable again. Built: when the lock time has passed in server time (`unlockAt` minus the response's `Date` header) or when the identifier becomes another account (AUTH-003, assumed, to confirm).
- AUTH-Q-001: Figma copy says 15 minutes; the developer chose 5. The designer should update the AD-LOG-01 / Error and / Locked text and V-LOG-03, BR-LOG-01, Q-LOG-01.
- AUTH-Q-002 and AUTH-Q-004: missing screens (above).
- No state for "too many resends" (5 max), "attempt ended after 3 wrong codes" (the message on returning to /login), disabled account, not-staff account, or admin without a mobile number. Assumed: they use the existing `Alert` in the login card.
- No mobile frame. Pages are built responsive from 375 px (frontend rules): on narrow screens the brand panel stacks above the card (assumed).
- Log out control (AUTH-005, developer 2026-12-02): no frame. Built as the shared Tertiary button (size M) with `authMessages.labels.logOut` under the Home placeholder text, shown only while signed in; after logout /login shows `authMessages.success.loggedOut` once in the info `Alert`. Where it lives: in the user menu of the top bar, built by the students module (developer, 2026-12-03). Is the logged-out notice wanted with that tone? (open.)
- The AD-LOG-01 annotation text for "Keep me logged in" ("selected rows show the action bar") looks like a template copy error. Treated as a plain checkbox.
