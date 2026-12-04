// auth constants shared by the backend (models, services, middleware) and the frontend (sidebar,
// countdowns, tries left). The ENUM lists must equal the database ENUMs of the baseline migration
// backend/src/migrations/20261130120000-create-auth-schema.cjs (checked by AUTH-TC-052); new values
// are only ever appended, by a new migration. Source: docs/modules/auth/db.md and README.md.

const list = (...values) => Object.freeze(values);
// { LOGIN_FAILED: 'login_failed', ... }: a keyed view of a list, so code names a value by key
// (a typo is undefined, caught by the tests) instead of retyping the string.
const keyed = (values) =>
  Object.freeze(Object.fromEntries(values.map((value) => [value.toUpperCase(), value])));

// schools.status (AUTH-BR-29)
export const SCHOOL_STATUSES = list('active', 'inactive');

// users.status (AUTH-BR-06)
export const USER_STATUSES = list('active', 'disabled');

// roles.scope, user_roles.scope (DEC-004)
export const ROLE_SCOPES = list('school', 'platform');

// The seeded system roles (AUTH-BR-32), equal to the reference seeder 20261130130001 (AUTH-TC-055).
export const ROLE_CODES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  PRINCIPAL: 'principal',
  SCHOOL_ADMIN: 'school_admin',
  OFFICE_STAFF: 'office_staff',
  ADMISSIONS_OFFICER: 'admissions_officer',
  ACCOUNTANT: 'accountant',
  TEACHER: 'teacher',
  PARENT: 'parent',
  STUDENT: 'student',
});
// The names people see (top bar, user menu), equal to roles.name in the reference seeder.
export const ROLE_LABELS = Object.freeze({
  super_admin: 'Super admin',
  principal: 'Principal',
  school_admin: 'School admin',
  office_staff: 'Office staff',
  admissions_officer: 'Admissions officer',
  accountant: 'Accountant',
  teacher: 'Teacher',
  parent: 'Parent',
  student: 'Student',
});
export const ALL_ROLE_CODES = list(...Object.values(ROLE_CODES));

// Roles that may log in on a school portal (roles.is_staff_role = 1, AUTH-BR-05).
export const STAFF_ROLE_CODES = list(
  ROLE_CODES.PRINCIPAL,
  ROLE_CODES.SCHOOL_ADMIN,
  ROLE_CODES.OFFICE_STAFF,
  ROLE_CODES.ADMISSIONS_OFFICER,
  ROLE_CODES.ACCOUNTANT,
  ROLE_CODES.TEACHER,
);

// Roles that must pass two-step verification at every new login (roles.requires_two_step = 1,
// AUTH-BR-12). An account needs it if any of its roles is in this list.
export const TWO_STEP_ROLE_CODES = list(
  ROLE_CODES.SUPER_ADMIN,
  ROLE_CODES.PRINCIPAL,
  ROLE_CODES.SCHOOL_ADMIN,
);

// The seeded permissions, `<module>.<action>` (AUTH-BR-33), equal to the reference seeder.
export const PERMISSIONS = Object.freeze({
  SCHOOLS_VIEW: 'schools.view',
  SCHOOLS_MANAGE: 'schools.manage',
  USERS_VIEW: 'users.view',
  USERS_CREATE: 'users.create',
  USERS_EDIT: 'users.edit',
  USERS_DISABLE: 'users.disable',
  USERS_ASSIGN_ROLES: 'users.assign_roles',
  ROLES_VIEW: 'roles.view',
  ROLES_MANAGE: 'roles.manage',
  STUDENTS_VIEW: 'students.view',
  STUDENTS_CREATE: 'students.create',
  STUDENTS_EDIT: 'students.edit',
  STUDENTS_IMPORT: 'students.import',
  STUDENTS_MANAGE_DOCUMENTS: 'students.manage_documents',
  STUDENTS_ALLOCATE_CLASS: 'students.allocate_class',
  STUDENTS_PROMOTE: 'students.promote',
  STUDENTS_TRANSFER: 'students.transfer',
  PARENTS_VIEW: 'parents.view',
  PARENTS_CREATE: 'parents.create',
  PARENTS_EDIT: 'parents.edit',
  PARENTS_UNLINK: 'parents.unlink',
  PARENTS_INVITE: 'parents.invite',
});
export const PERMISSION_CODES = list(...Object.values(PERMISSIONS));

// auth_events.event_type (AUTH-BR-36)
export const AUTH_EVENT_TYPES = list(
  'login_succeeded',
  'login_failed',
  'login_refused_locked',
  'login_refused_disabled',
  'login_refused_not_staff',
  'login_refused_no_mobile',
  'account_locked',
  'two_step_code_sent',
  'two_step_code_resent',
  'two_step_code_wrong',
  'two_step_passed',
  'two_step_attempt_ended',
  'logout',
  'refresh_token_reused',
  'password_reset_requested',
  'password_reset_limited',
  'password_reset_completed',
  'invitation_sent',
  'invitation_accepted',
);
// Keyed: AUTH_EVENTS.LOGIN_FAILED === 'login_failed' (services and repositories use these).
export const AUTH_EVENTS = keyed(AUTH_EVENT_TYPES);

// login_challenges.status (AUTH-BR-14..17)
export const LOGIN_CHALLENGE_STATUSES = list(
  'pending',
  'passed',
  'failed',
  'expired',
  'superseded',
);

// auth_events.reason of two_step_attempt_ended (db.md auth_events.reason): why the attempt ended.
// The 3rd wrong code, the 15-minute attempt found expired on use, a newer password login, a resend
// asked for after the last allowed one.
export const TWO_STEP_END_REASONS = Object.freeze({
  TOO_MANY_WRONG_CODES: 'too_many_wrong_codes',
  EXPIRED: 'expired',
  SUPERSEDED: 'superseded',
  RESEND_LIMIT: 'resend_limit',
});

// auth_events.reason of password_reset_requested (AUTH-BR-24..26): why no link was sent. A sent
// link has no reason; an unknown identifier has no account and no reason. The 4th request within an
// hour is the separate event password_reset_limited. EMAIL_FAILED: the link was created but the
// email sender failed, so the link was withdrawn again (AUTH-007 review D2).
export const PASSWORD_RESET_REQUEST_REASONS = Object.freeze({
  ACCOUNT_DISABLED: 'account_disabled',
  NOT_STAFF: 'not_staff',
  NO_PASSWORD: 'no_password',
  NO_EMAIL: 'no_email',
  EMAIL_FAILED: 'email_failed',
});

// password_reset_tokens.purpose and .status (AUTH-BR-25, AUTH-BR-38)
export const PASSWORD_TOKEN_PURPOSES = list('reset', 'invitation');
export const PASSWORD_TOKEN_STATUSES = list('pending', 'used', 'superseded');

// sign_in_sessions.revoke_reason (AUTH-BR-21, AUTH-BR-22)
export const SIGN_IN_SESSION_REVOKE_REASONS = list(
  'logout',
  'refresh_token_reused',
  'password_reset',
  'password_changed',
  'account_disabled',
  'roles_removed',
  'admin_revoked',
);
// Keyed: REVOKE_REASONS.LOGOUT === 'logout'.
export const REVOKE_REASONS = keyed(SIGN_IN_SESSION_REVOKE_REASONS);

// Fixed business rules (README AUTH-BR-*). The lock threshold and length are settings
// (AUTH_LOCK_THRESHOLD, AUTH_LOCK_MINUTES in backend/.env, AUTH-BR-08), not constants.
export const AUTH_RULES = Object.freeze({
  twoStepCodeLength: 6, // AUTH-BR-14
  twoStepCodeTtlSeconds: 5 * 60, // AUTH-BR-14
  twoStepResendWaitSeconds: 30, // AUTH-BR-16
  twoStepMaxResends: 5, // AUTH-BR-16
  twoStepMaxWrongCodes: 3, // AUTH-BR-15
  twoStepAttemptTtlMinutes: 15, // AUTH-BR-17 (assumption in the spec)
  sessionHours: 12, // AUTH-BR-20, "Keep me logged in" unticked
  keepLoggedInDays: 30, // AUTH-BR-20, ticked
  resetLinkTtlMinutes: 30, // AUTH-BR-25
  resetRequestsPerHour: 3, // AUTH-BR-26
  invitationLinkTtlHours: 72, // db.md password_reset_tokens.purpose (assumed, stage 4)
});

// AUTH-BR-03: an identifier that contains "@" is an email, otherwise a staff ID. Takes the value
// already normalized by the login or forgot-password schema and returns the argument
// User.findByIdentifier expects.
export const toIdentifierLookup = (identifier) =>
  identifier.includes('@') ? { email: identifier } : { staffId: identifier };
