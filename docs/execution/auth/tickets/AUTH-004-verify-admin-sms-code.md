# AUTH-004: Verify admin sign-in with an SMS code

- **Status:** ready-for-agent
- **Module:** auth
- **Blocked by:** AUTH-002
- **Cites:** docs/modules/auth/README.md §Business rules (AUTH-BR-11..18), §Interfaces; db.md "Notes for stage 4" (SMS stub outside production)
- **Figma:** AD-LOG-02 Two-step verification / Default (322:32637), / Verifying (339:36214), / Success (322:32933), / Wrong code (322:32705), / Code expired (322:32781), / Resend (322:32856)

## What to build

A principal or school admin who passes the password step from AUTH-002 gets a two-step attempt: a 6-digit code is "sent" to their mobile (written to the server log in development and test) and the verification screen opens with the masked mobile. The right code signs them in exactly like a non-admin login. A wrong code shows the tries left, the 3rd wrong code ends the attempt and returns to login, a code older than 5 minutes is refused as expired, and the whole attempt ends 15 minutes after the password step. Resend is allowed 30 s after the last SMS, at most 5 times, and makes older codes stop working.

## Acceptance criteria

- [ ] After the right password an admin-role account gets `two_step_required` with a challenge token and the masked mobile; the code is stored only as an HMAC hash and written to the log only outside production.
- [ ] The right code signs in (session, access token, refresh cookie, as AUTH-002) and is single-use.
- [ ] Errors: wrong code returns 401 `TWO_STEP_CODE_WRONG` with tries left; the 3rd returns 401 `TWO_STEP_ATTEMPTS_EXHAUSTED`; an expired code returns 401 `TWO_STEP_CODE_EXPIRED`; an ended or 15-minute-old attempt returns 401 `TWO_STEP_CHALLENGE_ENDED`.
- [ ] Errors: resend before 30 s returns 429 `TWO_STEP_RESEND_TOO_EARLY`; the 6th resend returns 429 `TWO_STEP_RESEND_LIMIT`; after a resend the older code is refused.
- [ ] Wrong codes do not count toward the password lock (AUTH-BR-11).
- [ ] Validation: code rejects empty, non-digit and wrong-length input with the shared messages (API and form identical).
- [ ] Security events: code sent, code wrong, code passed, attempt ended.
- [ ] A test-only hook lets Playwright read the latest code; it does not exist outside `NODE_ENV=test`.
- [ ] UI: all six AD-LOG-02 states match Figma, including the 30 s countdown; the max-resend case uses the existing Alert (assumed in figma.md).
- [ ] Tests: service unit tests with a controlled clock; supertest; RTL; Playwright admin two-step journey.

## Out of scope

- Super admin two-step on the platform portal (AUTH-009). A real SMS provider.

## Verification

<Filled when done.>
