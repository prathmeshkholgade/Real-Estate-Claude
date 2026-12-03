// auth messages: field validation (schemas in ../schemas/auth.schema.js) and the auth API errors
// (../errors/codes.js). Texts follow Figma AD-LOG-01 / AD-LOG-02 and docs/modules/auth/README.md;
// texts marked "assumed" have no Figma copy yet. Placeholders like {time} are filled with
// formatMessage (../messages/format.js) by the backend before the message is sent, so the frontend
// shows error.message unchanged.

export const authMessages = {
  // Login and forgot password: "Email or staff ID" (V-LOG-01, AUTH-BR-03)
  identifier: {
    required: 'Enter your email or staff ID', // same pattern as V-LOG-02 (assumed wording)
    emailInvalid: 'Enter a valid email address',
    emailMax: 'Email must be at most 254 characters',
    staffIdInvalid: 'Staff ID can only contain letters, numbers and hyphens',
    staffIdMax: 'Staff ID must be at most 20 characters',
  },
  // Login password (V-LOG-02): only required; the strength rules apply when a password is set.
  loginPassword: {
    required: 'Enter your password', // Figma AD-LOG-01 / Field error
    max: 'Password must be at most 72 characters',
  },
  keepLoggedIn: {
    invalid: 'Keep me logged in must be ticked or not ticked',
  },
  // New password: reset and invitation (AUTH-BR-07, AUTH-BR-27)
  password: {
    required: 'Enter a new password',
    min: 'Password must be at least 8 characters',
    max: 'Password must be at most 72 characters',
    maxBytes: 'Password is too long: letters with accents count as more than one character',
    letter: 'Password must contain at least one letter',
    number: 'Password must contain at least one number',
    // Service rule (needs the stored hash), sent as error.fields.password with VALIDATION_ERROR.
    sameAsCurrent: 'Your new password must be different from your current password',
  },
  confirmPassword: {
    required: 'Confirm your new password',
    mismatch: 'Passwords do not match',
  },
  // Two-step verification code (V-LOG-04, AUTH-BR-14)
  code: {
    required: 'Enter the 6-digit code',
    invalid: 'The code must be 6 digits',
  },
  // The challenge token returned by login, sent back by verify and resend (not typed by a person)
  challengeToken: {
    invalid: 'Your verification has ended. Please log in again.',
  },
  // The token of an emailed reset or invitation link (not typed by a person)
  linkToken: {
    invalid: 'This link is invalid or has expired. Please request a new one.',
  },

  // API errors (ERROR_CODES in ../errors/codes.js)
  errors: {
    invalidCredentials: "That email and password don't match", // BR-LOG-05, AUTH-BR-04
    accountLocked: 'Your account is locked. Try again later, or reset your password to unlock now.',
    accountDisabled: "Your account is disabled. Contact your school's system administrator.", // AUTH-BR-06
    notStaff: 'This portal is for school staff. Please use the {schoolShortName} parent app.', // AUTH-BR-05
    notStaffGeneric: 'This portal is for school staff. Please use the parent app.',
    noMobile:
      "Your account has no mobile number for the verification code. Contact your school's system administrator.", // AUTH-BR-13 (assumed wording)
    codeWrong: "That code doesn't match. You have {n} tries left.", // AD-LOG-02 / Wrong code
    codeWrongOne: "That code doesn't match. You have 1 try left.",
    codeWrongGeneric: "That code doesn't match.",
    codeExpired: 'This code has expired', // AD-LOG-02 / Code expired
    attemptsExhausted: 'Too many wrong codes. Please log in again.', // AUTH-BR-15 (assumed wording)
    challengeEnded: 'Your verification has ended. Please log in again.', // AUTH-BR-17 (assumed)
    resendTooEarly: 'You can resend the code in {seconds} seconds.', // AUTH-BR-16 (assumed)
    resendTooEarlyGeneric: 'Please wait a moment before resending the code.',
    resendLimit: 'You cannot resend the code again. Please log in again.', // AUTH-BR-16 (assumed)
    linkInvalid: 'This link is invalid or has expired. Please request a new one.', // AUTH-BR-25
    sessionExpired: 'Your session has ended. Please log in again.', // AUTH-BR-21..23
    schoolNotFound: 'School not found', // AUTH-BR-29 (no Figma frame yet)
  },

  // Second lines and titles of the Figma alerts, for the frontend (filled from error.details)
  alerts: {
    invalidCredentials:
      'Check them and try again, or reset your password. After {count} attempts the account locks for {minutes} minutes.', // AD-LOG-01 / Error
    lockedTitle: 'Account locked for {minutes} minutes', // AD-LOG-01 / Locked
    lockedText:
      'There were {count} wrong passwords in a row. Try again at {time}, or reset your password to unlock now.',
    codeExpiredText: 'Codes work for 5 minutes. Choose Resend code to get a new one.', // AD-LOG-02
    codeResentTitle: 'New code sent at {time}', // AD-LOG-02 / Resend
    codeResentText: 'Check the latest SMS on {mobile}. Older codes no longer work.',
    verifiedTitle: 'Verified', // AD-LOG-02 / Success
    verifiedText: 'Opening your dashboard…',
  },

  // Texts sent to a person outside the app (AUTH-BR-18). Written to the server log by the log-only
  // SMS sender until a real provider exists.
  sms: {
    twoStepCode:
      '{code} is your {schoolShortName} verification code. It works for {minutes} minutes. Never share it.', // AUTH-BR-14/18 (assumed wording)
    // The super admin on the platform portal has no school to name (AUTH-009).
    twoStepCodePlatform:
      '{code} is your platform verification code. It works for {minutes} minutes. Never share it.', // AUTH-BR-14/18 (assumed wording)
  },

  // Emails (AUTH-BR-28). Written to the server log by the log-only email sender until a real
  // provider exists. {link} is built from the school's slug and APP_BASE_DOMAIN, never the request.
  email: {
    resetPasswordSubject: 'Reset your {schoolShortName} password', // AUTH-BR-25 (assumed wording)
    resetPasswordText:
      'Someone asked to reset the password of your {schoolShortName} staff account. To choose a new password, open this link within {minutes} minutes: {link} It works once. If you did not ask for this, ignore this email; your password stays the same.', // AUTH-BR-25 (assumed wording)
    invitationSubject: 'Set up your {schoolShortName} staff account', // AUTH-BR-38 (assumed wording)
    invitationText:
      'A staff account has been created for you at {schoolShortName}. To choose your password, open this link within {hours} hours: {link} It works once. If you did not expect this, ignore this email.', // AUTH-BR-38 (assumed wording)
  },

  // Success answers
  success: {
    forgotPassword: "If an account exists, we've sent a reset link to its email address", // AUTH-BR-24
    passwordReset: 'Your password has been changed. Please log in.', // assumed
    passwordSet: 'Your password has been set. Please log in.', // assumed (invitation)
    loggedOut: 'You have been logged out', // assumed; shown in the info alert on /login after logout (developer, 2026-12-02)
  },

  // Control labels with no Figma frame yet
  labels: {
    logOut: 'Log out', // developer, 2026-12-02: Tertiary button on the Home placeholder until the dashboard (AD-DSH-01) is designed
  },
};
