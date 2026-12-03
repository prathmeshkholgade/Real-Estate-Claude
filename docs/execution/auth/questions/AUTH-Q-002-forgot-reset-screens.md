# AUTH-Q-002: Forgot password and Set new password screens are not designed

- **Status:** open
- **Blocks:** the frontend part of the forgot/reset password ticket (the backend is not blocked)
- **Asked by:** auth session, 2026-11-30

## Context

The AD-LOG-01 annotation says "Forgot password? → sends a reset email; stays on AD-LOG-01", but there is no frame to enter the email or staff ID, and none to set the new password from the email link. The developer chose to build the real reset flow (Q8) and to ask the designer for the screens (Q19).

## Options

1. The designer adds AD-LOG-03 Forgot password (Default, Field error, Sending, Sent) and AD-LOG-04 Set new password (Default, Field errors, Saving, Success, Link expired or used) (recommended, chosen).
2. Build them from the login card's existing components without Figma.

## Answer

Developer, 2026-11-30: "Ask designer for two screens." Waiting for the frames.
