import { commonMessages } from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import { logger as appLogger } from '../../utils/logger.js';

// Maps MySQL errors from the auth tables (constraint names of migration
// 20261130120000-create-auth-schema.cjs, DEC-004) to AppErrors with shared messages, so raw MySQL
// text never reaches a client. Services use it as:
//   try { ... } catch (err) { throw mapAuthDbError(err); }
// Rules (docs/modules/auth/db.md "Rules for services"):
// - A unique key a person can hit (email, staff ID, mobile, slug, codes, session name) is 409
//   CONFLICT with the shared message on that field. Assumed: commonMessages.conflict until a module
//   with a form for these fields adds its own wording.
// - A second pending two-step attempt or live link (a concurrent insert) is 409 CONFLICT; the
//   service may retry instead.
// - The same role given to an account twice, or the same permission to a role twice (duplicate
//   PRIMARY on user_roles / role_permissions), is 409 CONFLICT with the shared message only.
// - The two-step counter CHECKs reached by a race are the business errors they guard.
// - Same-school triggers and a missing FK target are an invalid reference: 404 NOT_FOUND (the same
//   answer as for another school's record). A row still referenced (RESTRICT) is 409 CONFLICT.
// - Everything else (other CHECKs, immutable/append-only triggers, token hash or jti collisions,
//   duplicate role or permission codes: seeded reference data with no user form) is a bug: 500 INTERNAL_ERROR, logged with the constraint name only, never the row values.
// - Anything that is not an auth constraint error is returned unchanged.

const conflictOn = (field) => () =>
  new AppError('CONFLICT', { fields: { [field]: [commonMessages.conflict] } });
const as = (code) => () => new AppError(code);
const BUG = 'bug';

const RULES = {
  uq_users_school_key_email: conflictOn('email'),
  uq_users_school_key_staff_id: conflictOn('staffId'),
  uq_users_school_key_mobile: conflictOn('mobile'),
  uq_schools_slug: conflictOn('slug'),
  uq_schools_code: conflictOn('code'),
  uq_academic_sessions_school_id_name: conflictOn('name'),
  uq_academic_sessions_current_school_id: as('CONFLICT'),
  uq_login_challenges_pending_user_id: as('CONFLICT'),
  uq_password_reset_tokens_pending_user_id: as('CONFLICT'),
  chk_login_challenges_wrong_codes: as('TWO_STEP_ATTEMPTS_EXHAUSTED'),
  chk_login_challenges_resends: as('TWO_STEP_RESEND_LIMIT'),
  trg_auth_events_same_school: as('NOT_FOUND'),
  trg_password_reset_tokens_same_school: as('NOT_FOUND'),
  // The same role or permission given twice (composite primary keys of the link tables).
  'user_roles.PRIMARY': as('CONFLICT'),
  'role_permissions.PRIMARY': as('CONFLICT'),
};

// Every other constraint of the auth tables: a bug when it fires.
const AUTH_CONSTRAINTS_BUG = new Set([
  'uq_login_challenges_token_hash',
  'uq_password_reset_tokens_token_hash',
  'uq_refresh_tokens_jti',
  'uq_refresh_tokens_replaced_by_id',
  'uq_refresh_tokens_token_hash',
  'uq_permissions_code',
  'uq_roles_code',
  'uq_roles_id_scope',
  'uq_users_id_scope',
  'chk_academic_sessions_dates',
  'chk_auth_events_reason_format',
  'chk_login_challenges_code_expiry',
  'chk_login_challenges_ended',
  'chk_login_challenges_expiry',
  'chk_password_reset_tokens_ended',
  'chk_password_reset_tokens_expiry',
  'chk_permissions_code_format',
  'chk_roles_code_format',
  'chk_roles_platform_not_staff',
  'chk_schools_code_format',
  'chk_schools_primary_color',
  'chk_schools_slug_format',
  'chk_schools_slug_reserved',
  'chk_sign_in_sessions_expiry',
  'chk_sign_in_sessions_revoked',
  'chk_users_email_ascii',
  'chk_users_email_lower',
  'chk_users_has_identifier',
  'chk_users_mobile_format',
  'chk_users_platform_identity',
  'chk_users_staff_id_format',
  'chk_users_staff_id_school',
  'trg_academic_sessions_school_id_immutable',
  'trg_auth_events_append_only',
  'trg_login_challenges_user_id_immutable',
  'trg_password_reset_tokens_owner_immutable',
  'trg_refresh_tokens_sign_in_session_id_immutable',
  'trg_sign_in_sessions_user_id_immutable',
  'trg_users_school_id_immutable',
]);

const AUTH_FOREIGN_KEYS = new Set([
  'fk_academic_sessions_school',
  'fk_auth_events_school',
  'fk_auth_events_user',
  'fk_login_challenges_user',
  'fk_password_reset_tokens_requested_by',
  'fk_password_reset_tokens_user',
  'fk_refresh_tokens_replaced_by',
  'fk_refresh_tokens_sign_in_session',
  'fk_role_permissions_permission',
  'fk_role_permissions_role',
  'fk_sign_in_sessions_user',
  'fk_user_roles_role',
  'fk_user_roles_user',
  'fk_users_school',
]);

const ER_DUP_ENTRY = 1062;
const ER_ROW_IS_REFERENCED = 1451;
const ER_NO_REFERENCED_ROW = 1452;
const ER_CHECK_VIOLATED = 3819;
const ER_SIGNAL = 1644;

// The mysql2 error behind a Sequelize error (or a raw mysql2 error).
const mysqlErrorOf = (err) => {
  const raw = err?.parent ?? err?.original ?? err;
  return raw && typeof raw.sqlMessage === 'string' ? raw : null;
};

// The table an INSERT, REPLACE or UPDATE statement writes to (Sequelize keeps the statement on the
// MySQL error as `sql`), or null. Only the start of the statement is read, never its values.
const writtenTableOf = (sql) =>
  /^\s*(?:(?:INSERT|REPLACE)\s+(?:IGNORE\s+)?INTO|UPDATE)\s+(?:`?\w+`?\.)?`?(\w+)`?(?![\w.`])/i.exec(
    sql ?? '',
  )?.[1] ?? null;

// -> { constraint, errno } or null
const constraintOf = (raw) => {
  const msg = raw.sqlMessage;
  let match;
  if (raw.errno === ER_DUP_ENTRY) match = /for key '([^']+)'$/.exec(msg);
  else if (raw.errno === ER_CHECK_VIOLATED) match = /^Check constraint '([^']+)'/.exec(msg);
  else if (raw.errno === ER_ROW_IS_REFERENCED || raw.errno === ER_NO_REFERENCED_ROW)
    match = /CONSTRAINT `([^`]+)`/.exec(msg);
  else if (raw.errno === ER_SIGNAL || raw.sqlState === '45000')
    match = /^(trg_[a-z0-9_]+):/.exec(msg);
  if (!match) return null;
  // Duplicate-key names come as "<table>.<key>" from MySQL 8.0.19, and as "<key>" alone on 8.0.16
  // to 8.0.18 (also supported). A primary key is called PRIMARY on every table, so it keeps its
  // table ("user_roles.PRIMARY"), taken from the failed statement when MySQL does not name it.
  const table = match[1] === 'PRIMARY' ? writtenTableOf(raw.sql) : null;
  const name = table ? `${table}.PRIMARY` : match[1];
  const constraint = /\.PRIMARY$/.test(name) ? name : name.split('.').pop();
  return { constraint, errno: raw.errno };
};

/**
 * mapAuthDbError(err, { logger }) -> an AppError for an auth constraint error, or `err` unchanged.
 */
export const mapAuthDbError = (err, { logger = appLogger } = {}) => {
  const raw = mysqlErrorOf(err);
  const found = raw && constraintOf(raw);
  if (!found) return err;
  const { constraint, errno } = found;

  let kind = RULES[constraint];
  if (!kind && AUTH_FOREIGN_KEYS.has(constraint)) {
    kind = errno === ER_ROW_IS_REFERENCED ? as('CONFLICT') : as('NOT_FOUND');
  }
  if (!kind && AUTH_CONSTRAINTS_BUG.has(constraint)) kind = BUG;
  if (!kind) return err;

  if (kind === BUG) {
    logger.error({ constraint }, 'Auth database constraint failed (bug)');
    return new AppError('INTERNAL_ERROR');
  }
  return kind();
};
