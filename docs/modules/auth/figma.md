# auth – Figma pages

One row per Figma page/frame. Used by `/figma-to-module`. Status: `todo` | `in-progress` | `matches-figma` | `needs-design-answer`.

File key `xDYOVupqR2rj80pAQUKnfS`, page "04 - School Administration", section "Log in flow" (306:23601). Every frame is desktop 1440 × 1000; there is no mobile frame. Each frame has an "Annotation · <frame name>" next to it (numbered markers, purpose, buttons and fields, rules) and 99 Spec (314:32406) holds the V-/BR-/INT- rules. Links use `https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=<id>`.

## AD-LOG-01 Login (route `/login`)

| Page / state | Figma URL (with node-id) | Route | Breakpoints in Figma | Status | Notes |
| ------------ | ------------------------ | ----- | -------------------- | ------ | ----- |
| AD-LOG-01 Login / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-2 | /login | desktop 1440 | matches-figma | Brand panel (logo, school name, portal description with session, access note) + login card: Email or staff ID, Password (show/hide), Keep me logged in, Forgot password?, Log in, security note. Branding from the public branding endpoint (INT-LOG-02). Built in AUTH-001 (2026-12-01) in `frontend/src/modules/auth/pages/Login/`, compared at 1440 × 1000 (screenshots in `docs/execution/auth/screenshots/AUTH-001/`). Submit is AUTH-002. |
| AD-LOG-01 Login / Field error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-15225 | /login | desktop 1440 | todo | Field message under Password: "Enter your password" (V-LOG-02). Email or staff ID uses the same pattern (V-LOG-01). Messages come from `shared/`. |
| AD-LOG-01 Login / Error | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-56 | /login | desktop 1440 | todo | Alert above the fields: "That email and password don't match" + "Check them and try again, or reset your password. After 5 attempts the account locks for 5 minutes." (Figma says 15: AUTH-Q-001). The same alert also shows the disabled, not-staff and no-mobile messages (assumed). |
| AD-LOG-01 Login / Loading | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-114 | /login | desktop 1440 | todo | All fields, the checkbox and Forgot password disabled; Log in shows loading. |
| AD-LOG-01 Login / Locked | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=289-15283 | /login | desktop 1440 | todo | Alert: "Account locked for 5 minutes" + "There were 5 wrong passwords in a row. Try again at {time}, or reset your password to unlock now." (Figma says 15: AUTH-Q-001). Password and Log in disabled; Forgot password stays active. |

## AD-LOG-02 Two-step verification (route `/login/verify`)

| Page / state | Figma URL (with node-id) | Route | Breakpoints in Figma | Status | Notes |
| ------------ | ------------------------ | ----- | -------------------- | ------ | ----- |
| AD-LOG-02 Two-step verification / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32637 | /login/verify | desktop 1440 | todo | Title "Enter the 6-digit code", subtitle with masked mobile and name ("We sent it by SMS to +91 98450 ••••5 for Meera Nair. The code works for 5 minutes."), Verification code field, "Resend code (again in 0:24)" countdown (30 s, BR-LOG-04), Verify code, security note. Only for admin roles (BR-LOG-06). |
| AD-LOG-02 Two-step verification / Verifying | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=339-36214 | /login/verify | desktop 1440 | todo | Code field locked, Verify code loading. |
| AD-LOG-02 Two-step verification / Success | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32933 | /login/verify | desktop 1440 | todo | Success alert "Verified" / "Opening your dashboard…", then redirect to Home (placeholder for AD-DSH-01, AUTH-Q-003). |
| AD-LOG-02 Two-step verification / Wrong code | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32705 | /login/verify | desktop 1440 | todo | Field error "That code doesn't match. You have {n} tries left." Resend available. 3rd wrong code → back to /login (V-LOG-04). |
| AD-LOG-02 Two-step verification / Code expired | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32781 | /login/verify | desktop 1440 | todo | Alert "This code has expired" / "Codes work for 5 minutes. Choose Resend code to get a new one."; field cleared; Verify code disabled until a code is typed. |
| AD-LOG-02 Two-step verification / Resend | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=322-32856 | /login/verify | desktop 1440 | todo | Info alert "New code sent at {time}" / "Check the latest SMS on {masked mobile}. Older codes no longer work."; countdown "Resend code (again in 0:30)". Max 5 resends (AUTH-BR-16) has no design. |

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
- Shared components in `frontend/src/components/ui/`: `AuthLayout` + `AuthCard`, `BrandLogo`, `TextInput`, `PasswordInput`, `Checkbox`, `Button` (`PrimaryButton` with `loading`, `TertiaryButton`), with the Figma hover, pressed, focus, error and disabled variants. `Alert` is not built yet (AUTH-002).
- School colour: Figma's brand panel uses `color/brand/primary` (#17365D) and the logo mark `color/brand/default` (#2563EB). Neither is the school's `primaryColor` (#1F6FEB for Greenfield), and the Brand / Logo note says "Never recolour". So the page follows the Figma tokens and does **not** apply `primaryColor` (assumed; see design questions).
- Logo: the school logo (`logoUrl`) replaces the placeholder mark, 32 px high. Without a logo, or if the image fails to load, the mark shows the first letter of the short name. The short name is the wordmark. The API sends `logoUrl: null` until uploads are served.
- Long texts: the school name, description, access note, wordmark and card subtitle wrap anywhere (`overflow-wrap: anywhere`), so a long name never clips or scrolls sideways (checked at 1440, 1280 and 375 with a 112-character unbroken name).
- Session text: Figma shows "… and transport — session 2026–2027.". The page builds it from `portalDescription` (its final full stop moves after the session) and `currentSession.name`. With no current session the description is shown unchanged. Without a description no description line is shown, even when there is a session (no invented copy; design question below).
- Loading and other errors: the layout and the card render at once. The brand panel stays empty (`aria-busy`) and the subtitle keeps its line until the branding arrives. A branding error other than `SCHOOL_NOT_FOUND` (network, 5xx after two retries; 429 without retry) keeps that empty brand panel (no design, design question below); the branding is asked again on every visit. `SCHOOL_NOT_FOUND` renders the app's NotFound page.
- Default values: the Figma frame shows sample values (email, password, ticked checkbox). The real form starts empty and unticked (`loginSchema` default `keepLoggedIn: false`). The 1440 comparison types the same sample values.
- Responsive: the brand panel is `min(560px, 40%)` wide. Below 1024 px it stacks above the card (padding 32/24 px, and 24/16 px below 480 px). The card keeps 40 px padding down to 480 px and uses 24/16 px below.
- Show password: Figma has only the eye icon, so the same icon is used in both states. It is a toggle button with the fixed accessible name "Show password"; `aria-pressed` gives the state (the label no longer changes to "Hide password", review fix 2026-12-01).

## Design questions

- The school's `primaryColor` is not used anywhere on AD-LOG-01 (the brand panel and buttons use fixed Figma tokens). Should it theme the brand panel or the brand colour? (AUTH-001, open.)
- No eye-off icon for the shown-password state (the same eye is used).
- Branding failed state: AD-LOG-01 has no design for when the branding cannot be loaded (server error, network, too many requests). The page keeps an empty brand panel next to a working login card. Should it show a message or a retry? (AUTH-001 review, open.)
- A school with a current session but no portal description: Figma's only copy is "<description> — session <name>.". The page shows no description line at all (the earlier "Session <name>" text was invented and removed). Is a session-only line wanted, and with what text? (AUTH-001 review, open.)

- AUTH-Q-001: Figma copy says 15 minutes; the developer chose 5. The designer should update the AD-LOG-01 / Error and / Locked text and V-LOG-03, BR-LOG-01, Q-LOG-01.
- AUTH-Q-002 and AUTH-Q-004: missing screens (above).
- No state for "too many resends" (5 max), "attempt ended after 3 wrong codes" (the message on returning to /login), disabled account, not-staff account, or admin without a mobile number. Assumed: they use the existing `Alert` in the login card.
- No mobile frame. Pages are built responsive from 375 px (frontend rules): on narrow screens the brand panel stacks above the card (assumed).
- The AD-LOG-01 annotation text for "Keep me logged in" ("selected rows show the action bar") looks like a template copy error. Treated as a plain checkbox.
