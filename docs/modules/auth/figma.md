# auth – Figma pages

One row per Figma page/frame. Used by `/figma-to-module`. Status: `todo` | `in-progress` | `matches-figma` | `needs-design-answer`.

File key `xDYOVupqR2rj80pAQUKnfS`, page "04 - School Administration", section "Log in flow" (306:23601). Every frame is desktop 1440 × 1000; there is no mobile frame. Each frame has an "Annotation · <frame name>" next to it (numbered markers, purpose, buttons and fields, rules) and 99 Spec (314:32406) holds the V-/BR-/INT- rules. Links use `https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=<id>`.

## AD-LOG-01 Login (route `/login`)

| Page / state | Figma URL (with node-id) | Route | Breakpoints in Figma | Status | Notes |
| ------------ | ------------------------ | ----- | -------------------- | ------ | ----- |
| AD-LOG-01 Login / Default | https://www.figma.com/design/xDYOVupqR2rj80pAQUKnfS/?node-id=263-2 | /login | desktop 1440 | todo | Brand panel (logo, school name, portal description with session, access note) + login card: Email or staff ID, Password (show/hide), Keep me logged in, Forgot password?, Log in, security note. Branding from the public branding endpoint (INT-LOG-02). |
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

## Design questions

- AUTH-Q-001: Figma copy says 15 minutes; the developer chose 5. The designer should update the AD-LOG-01 / Error and / Locked text and V-LOG-03, BR-LOG-01, Q-LOG-01.
- AUTH-Q-002 and AUTH-Q-004: missing screens (above).
- No state for "too many resends" (5 max), "attempt ended after 3 wrong codes" (the message on returning to /login), disabled account, not-staff account, or admin without a mobile number. Assumed: they use the existing `Alert` in the login card.
- No mobile frame. Pages are built responsive from 375 px (frontend rules): on narrow screens the brand panel stacks above the card (assumed).
- The AD-LOG-01 annotation text for "Keep me logged in" ("selected rows show the action bar") looks like a template copy error. Treated as a plain checkbox.
