'use strict';

/**
 * auth module: initial schema (12 tables). Design: docs/modules/auth/db.md; decisions DEC-002..004.
 *
 * Written with the standard QueryInterface API: createTable (columns with Sequelize types),
 * addIndex, and addConstraint (foreign keys, CHECK constraints). Only two MySQL features have no
 * QueryInterface method and use queryInterface.sequelize.query, each in a clearly marked helper:
 *   - generated columns (users.school_key / scope, academic_sessions.current_school_id,
 *     permissions.module, login_challenges / password_reset_tokens.pending_user_id)
 *   - the school-isolation triggers (TRIGGERS below; DEC-004)
 *
 * MySQL cannot roll back DDL, so up() records every table it creates and drops those (and only
 * those) if a later step fails, so a failed run can simply be repeated.
 *
 * This is the baseline migration of the module. Never edit it once it has run on a shared
 * database: every later change is a new migration. (Edited in place on 2026-12-01 with the
 * developer's approval: until then it had run only on local development and test databases.)
 */

const TABLE_OPTIONS = { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' };

// Hashes (hex SHA-256 / HMAC-SHA-256) and bcrypt hashes: ASCII, compared exactly.
const asciiChar = (length) => `CHAR(${length}) CHARACTER SET ascii COLLATE ascii_bin`;

// Reverse dependency order, for down().
const TABLES_DOWN = [
  'auth_events',
  'password_reset_tokens',
  'login_challenges',
  'refresh_tokens',
  'sign_in_sessions',
  'user_roles',
  'users',
  'role_permissions',
  'permissions',
  'roles',
  'academic_sessions',
  'schools',
];

// Strict school isolation (AUTH-BR-35, DEC-004): rows never move to another school or account,
// links never cross schools, and the security log is append-only. MySQL does not fire triggers for
// foreign key actions, so ON DELETE CASCADE / SET NULL still work.
const TRIGGERS = [
  'trg_users_school_id_immutable',
  'trg_academic_sessions_school_id_immutable',
  'trg_sign_in_sessions_user_id_immutable',
  'trg_refresh_tokens_sign_in_session_id_immutable',
  'trg_login_challenges_user_id_immutable',
  'trg_password_reset_tokens_same_school',
  'trg_password_reset_tokens_owner_immutable',
  'trg_auth_events_same_school',
  'trg_auth_events_append_only',
];

// Builds the schema. `created` receives each table as soon as it exists, so up() can undo a
// partial run.
async function createSchema(queryInterface, Sequelize, created) {
  const { DataTypes } = Sequelize;
  const qi = queryInterface;

  // ---------- helpers ----------
  // qi.createTable is CREATE TABLE IF NOT EXISTS: refuse an existing table first, so a table this
  // run did not create is never recorded in `created` (and never dropped by the clean-up).
  const createTable = async (table, attributes, options) => {
    if (await qi.tableExists(table)) {
      throw new Error(`auth schema: table ${table} already exists; nothing was changed in it`);
    }
    await qi.createTable(table, attributes, options);
    created.push(table);
  };
  const id = (big = false) => ({
    type: big ? DataTypes.BIGINT.UNSIGNED : DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    autoIncrement: true,
    primaryKey: true,
  });
  const createdAt = () => ({
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
  });
  const updatedAt = () => ({
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
  });
  const unique = (table, fields, name) => qi.addIndex(table, fields, { unique: true, name });
  const index = (table, fields, name) => qi.addIndex(table, fields, { name });
  const foreignKey = (table, name, fields, refTable, refFields, onDelete) =>
    qi.addConstraint(table, {
      type: 'foreign key',
      name,
      fields,
      references: { table: refTable, fields: refFields },
      onDelete,
      onUpdate: 'RESTRICT',
    });
  // `fields` lists the columns the condition covers (Sequelize requires it for every constraint).
  const check = (table, name, fields, condition) =>
    qi.addConstraint(table, { type: 'check', name, fields, where: Sequelize.literal(condition) });
  // No QueryInterface method exists for generated columns.
  const generatedColumn = (table, definition) =>
    qi.sequelize.query(`ALTER TABLE \`${table}\` ADD COLUMN ${definition}`);
  // No QueryInterface method exists for triggers either. The migration account needs the TRIGGER
  // privilege (docs/ARCHITECTURE.md). `refusedWhen` is a SQL condition on NEW / OLD; the error
  // message starts with the trigger name so services and tests can recognise it.
  const trigger = (name, timing, table, refusedWhen, message) =>
    qi.sequelize.query(`
        CREATE TRIGGER ${name} ${timing} ON ${table}
        FOR EACH ROW
        BEGIN
          IF ${refusedWhen} THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${name}: ${message}';
          END IF;
        END
      `);

  // ---------- schools ----------
  await createTable(
    'schools',
    {
      id: id(),
      slug: { type: DataTypes.STRING(63), allowNull: false },
      code: { type: DataTypes.STRING(10), allowNull: false },
      name: { type: DataTypes.STRING(150), allowNull: false },
      short_name: { type: DataTypes.STRING(30), allowNull: false },
      logo_path: { type: DataTypes.STRING(255), allowNull: true },
      primary_color: { type: DataTypes.CHAR(7), allowNull: false, defaultValue: '#1F6FEB' },
      portal_description: { type: DataTypes.STRING(300), allowNull: true },
      access_note: { type: DataTypes.STRING(300), allowNull: true },
      time_zone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Kolkata' },
      status: {
        type: DataTypes.ENUM('active', 'inactive'),
        allowNull: false,
        defaultValue: 'active',
      },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  await unique('schools', ['slug'], 'uq_schools_slug');
  await unique('schools', ['code'], 'uq_schools_code');
  await check(
    'schools',
    'chk_schools_slug_format',
    ['slug'],
    "REGEXP_LIKE(slug, '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$', 'c')",
  );
  await check(
    'schools',
    'chk_schools_slug_reserved',
    ['slug'],
    "slug NOT IN ('admin', 'www', 'api')",
  );
  await check(
    'schools',
    'chk_schools_code_format',
    ['code'],
    "REGEXP_LIKE(code, '^[A-Z]{2,10}$', 'c')",
  );
  await check(
    'schools',
    'chk_schools_primary_color',
    ['primary_color'],
    "REGEXP_LIKE(primary_color, '^#[0-9A-F]{6}$', 'c')",
  );

  // ---------- academic_sessions ----------
  await createTable(
    'academic_sessions',
    {
      id: id(),
      school_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      name: { type: DataTypes.STRING(20), allowNull: false },
      starts_on: { type: DataTypes.DATEONLY, allowNull: false },
      ends_on: { type: DataTypes.DATEONLY, allowNull: false },
      is_current: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  // One current session per school: the column holds school_id only on the current row.
  await generatedColumn(
    'academic_sessions',
    'current_school_id INT UNSIGNED GENERATED ALWAYS AS (IF(is_current, school_id, NULL)) STORED AFTER is_current',
  );
  await unique('academic_sessions', ['school_id', 'name'], 'uq_academic_sessions_school_id_name');
  await unique(
    'academic_sessions',
    ['current_school_id'],
    'uq_academic_sessions_current_school_id',
  );
  await foreignKey(
    'academic_sessions',
    'fk_academic_sessions_school',
    ['school_id'],
    'schools',
    ['id'],
    'RESTRICT',
  );
  await check(
    'academic_sessions',
    'chk_academic_sessions_dates',
    ['starts_on', 'ends_on'],
    'ends_on > starts_on',
  );
  await trigger(
    'trg_academic_sessions_school_id_immutable',
    'BEFORE UPDATE',
    'academic_sessions',
    'NOT (OLD.school_id <=> NEW.school_id)',
    'an academic session cannot change school',
  );

  // ---------- roles ----------
  await createTable(
    'roles',
    {
      id: id(),
      code: { type: DataTypes.STRING(40), allowNull: false },
      name: { type: DataTypes.STRING(60), allowNull: false },
      scope: {
        type: DataTypes.ENUM('school', 'platform'),
        allowNull: false,
        defaultValue: 'school',
      },
      is_staff_role: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      requires_two_step: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_system: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  await unique('roles', ['code'], 'uq_roles_code');
  await unique('roles', ['id', 'scope'], 'uq_roles_id_scope');
  await check(
    'roles',
    'chk_roles_code_format',
    ['code'],
    "REGEXP_LIKE(code, '^[a-z][a-z0-9_]{1,39}$', 'c')",
  );
  await check(
    'roles',
    'chk_roles_platform_not_staff',
    ['scope', 'is_staff_role'],
    "scope = 'school' OR is_staff_role = 0",
  );

  // ---------- permissions ----------
  await createTable(
    'permissions',
    {
      id: id(),
      code: { type: DataTypes.STRING(60), allowNull: false },
      description: { type: DataTypes.STRING(150), allowNull: false },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  await generatedColumn(
    'permissions',
    "module VARCHAR(30) GENERATED ALWAYS AS (SUBSTRING_INDEX(code, '.', 1)) STORED NOT NULL AFTER code",
  );
  await unique('permissions', ['code'], 'uq_permissions_code');
  await index('permissions', ['module'], 'idx_permissions_module');
  await check(
    'permissions',
    'chk_permissions_code_format',
    ['code'],
    "REGEXP_LIKE(code, '^[a-z][a-z_]{1,29}[.][a-z][a-z_]{1,28}$', 'c')",
  );

  // ---------- role_permissions ----------
  await createTable(
    'role_permissions',
    {
      role_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      permission_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      created_at: createdAt(),
    },
    TABLE_OPTIONS,
  );
  await index('role_permissions', ['permission_id'], 'idx_role_permissions_permission_id');
  await foreignKey(
    'role_permissions',
    'fk_role_permissions_role',
    ['role_id'],
    'roles',
    ['id'],
    'CASCADE',
  );
  await foreignKey(
    'role_permissions',
    'fk_role_permissions_permission',
    ['permission_id'],
    'permissions',
    ['id'],
    'CASCADE',
  );

  // ---------- users ----------
  await createTable(
    'users',
    {
      id: id(),
      school_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      full_name: { type: DataTypes.STRING(100), allowNull: false },
      email: { type: DataTypes.STRING(254), allowNull: true },
      staff_id: { type: DataTypes.STRING(20), allowNull: true },
      mobile: { type: DataTypes.STRING(16), allowNull: true },
      password_hash: { type: asciiChar(60), allowNull: true },
      status: {
        type: DataTypes.ENUM('active', 'disabled'),
        allowNull: false,
        defaultValue: 'active',
      },
      failed_login_count: {
        type: DataTypes.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
      locked_until: { type: DataTypes.DATE, allowNull: true },
      last_login_at: { type: DataTypes.DATE, allowNull: true },
      password_changed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  // school_key: per-school unique keys that also hold for super admins (school_id NULL -> 0).
  // scope: target of the user_roles composite foreign key.
  await generatedColumn(
    'users',
    'school_key INT UNSIGNED GENERATED ALWAYS AS (IFNULL(school_id, 0)) STORED NOT NULL AFTER school_id',
  );
  await generatedColumn(
    'users',
    "scope ENUM('school','platform') GENERATED ALWAYS AS (IF(school_id IS NULL, 'platform', 'school')) STORED NOT NULL AFTER school_key",
  );
  await unique('users', ['school_key', 'email'], 'uq_users_school_key_email');
  await unique('users', ['school_key', 'staff_id'], 'uq_users_school_key_staff_id');
  await unique('users', ['school_key', 'mobile'], 'uq_users_school_key_mobile');
  await unique('users', ['id', 'scope'], 'uq_users_id_scope');
  await index('users', ['school_id', 'status'], 'idx_users_school_id_status');
  await foreignKey('users', 'fk_users_school', ['school_id'], 'schools', ['id'], 'RESTRICT');
  await check(
    'users',
    'chk_users_email_lower',
    ['email'],
    'email COLLATE utf8mb4_bin = LOWER(email) COLLATE utf8mb4_bin',
  );
  await check('users', 'chk_users_email_ascii', ['email'], 'CHAR_LENGTH(email) = LENGTH(email)');
  await check(
    'users',
    'chk_users_staff_id_format',
    ['staff_id'],
    "REGEXP_LIKE(staff_id, '^[A-Z0-9-]{1,20}$', 'c')",
  );
  await check(
    'users',
    'chk_users_staff_id_school',
    ['staff_id', 'school_id'],
    'staff_id IS NULL OR school_id IS NOT NULL',
  );
  await check(
    'users',
    'chk_users_mobile_format',
    ['mobile'],
    "REGEXP_LIKE(mobile, '^[+]91[6-9][0-9]{9}$')",
  );
  await check(
    'users',
    'chk_users_platform_identity',
    ['school_id', 'email', 'mobile'],
    'school_id IS NOT NULL OR (email IS NOT NULL AND mobile IS NOT NULL)',
  );
  await check(
    'users',
    'chk_users_has_identifier',
    ['email', 'staff_id', 'mobile'],
    'email IS NOT NULL OR staff_id IS NOT NULL OR mobile IS NOT NULL',
  );
  // Strict school isolation: an account never changes school, nor moves to or from the platform.
  await trigger(
    'trg_users_school_id_immutable',
    'BEFORE UPDATE',
    'users',
    'NOT (OLD.school_id <=> NEW.school_id)',
    'an account cannot change school',
  );

  // ---------- user_roles ----------
  await createTable(
    'user_roles',
    {
      user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      role_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      scope: { type: DataTypes.ENUM('school', 'platform'), allowNull: false },
      created_at: createdAt(),
    },
    TABLE_OPTIONS,
  );
  await index('user_roles', ['user_id', 'scope'], 'idx_user_roles_user_id_scope');
  await index('user_roles', ['role_id', 'scope'], 'idx_user_roles_role_id_scope');
  // Composite keys: a school account holds only school roles, a super admin only platform roles.
  await foreignKey(
    'user_roles',
    'fk_user_roles_user',
    ['user_id', 'scope'],
    'users',
    ['id', 'scope'],
    'CASCADE',
  );
  await foreignKey(
    'user_roles',
    'fk_user_roles_role',
    ['role_id', 'scope'],
    'roles',
    ['id', 'scope'],
    'RESTRICT',
  );

  // ---------- sign_in_sessions ----------
  await createTable(
    'sign_in_sessions',
    {
      id: id(true),
      user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      keep_logged_in: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      last_used_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      ip_address: { type: DataTypes.STRING(45), allowNull: false },
      user_agent: { type: DataTypes.STRING(512), allowNull: true },
      revoked_at: { type: DataTypes.DATE, allowNull: true },
      revoke_reason: {
        type: DataTypes.ENUM(
          'logout',
          'refresh_token_reused',
          'password_reset',
          'password_changed',
          'account_disabled',
          'roles_removed',
          'admin_revoked',
        ),
        allowNull: true,
      },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  await index(
    'sign_in_sessions',
    ['user_id', 'revoked_at'],
    'idx_sign_in_sessions_user_id_revoked_at',
  );
  await index('sign_in_sessions', ['expires_at'], 'idx_sign_in_sessions_expires_at');
  await foreignKey(
    'sign_in_sessions',
    'fk_sign_in_sessions_user',
    ['user_id'],
    'users',
    ['id'],
    'CASCADE',
  );
  await check(
    'sign_in_sessions',
    'chk_sign_in_sessions_expiry',
    ['expires_at', 'created_at'],
    'expires_at > created_at',
  );
  await check(
    'sign_in_sessions',
    'chk_sign_in_sessions_revoked',
    ['revoked_at', 'revoke_reason'],
    '(revoked_at IS NULL) = (revoke_reason IS NULL)',
  );
  await trigger(
    'trg_sign_in_sessions_user_id_immutable',
    'BEFORE UPDATE',
    'sign_in_sessions',
    'NOT (OLD.user_id <=> NEW.user_id)',
    'a sign-in session cannot change account',
  );

  // ---------- refresh_tokens ----------
  await createTable(
    'refresh_tokens',
    {
      id: id(true),
      sign_in_session_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      token_hash: { type: asciiChar(64), allowNull: false },
      jti: { type: asciiChar(36), allowNull: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      used_at: { type: DataTypes.DATE, allowNull: true },
      replaced_by_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  await unique('refresh_tokens', ['token_hash'], 'uq_refresh_tokens_token_hash');
  await unique('refresh_tokens', ['jti'], 'uq_refresh_tokens_jti');
  await unique('refresh_tokens', ['replaced_by_id'], 'uq_refresh_tokens_replaced_by_id');
  await index('refresh_tokens', ['sign_in_session_id'], 'idx_refresh_tokens_sign_in_session_id');
  await foreignKey(
    'refresh_tokens',
    'fk_refresh_tokens_sign_in_session',
    ['sign_in_session_id'],
    'sign_in_sessions',
    ['id'],
    'CASCADE',
  );
  await foreignKey(
    'refresh_tokens',
    'fk_refresh_tokens_replaced_by',
    ['replaced_by_id'],
    'refresh_tokens',
    ['id'],
    'SET NULL',
  );
  await trigger(
    'trg_refresh_tokens_sign_in_session_id_immutable',
    'BEFORE UPDATE',
    'refresh_tokens',
    'NOT (OLD.sign_in_session_id <=> NEW.sign_in_session_id)',
    'a refresh token cannot change sign-in session',
  );

  // ---------- login_challenges ----------
  await createTable(
    'login_challenges',
    {
      id: id(),
      user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      token_hash: { type: asciiChar(64), allowNull: false },
      code_hash: { type: asciiChar(64), allowNull: false },
      code_sent_at: { type: DataTypes.DATE, allowNull: false },
      code_expires_at: { type: DataTypes.DATE, allowNull: false },
      wrong_code_count: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      resend_count: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      keep_logged_in: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      status: {
        type: DataTypes.ENUM('pending', 'passed', 'failed', 'expired', 'superseded'),
        allowNull: false,
        defaultValue: 'pending',
      },
      ended_at: { type: DataTypes.DATE, allowNull: true },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  // One pending attempt per account. VIRTUAL, because MySQL refuses ON DELETE CASCADE on the
  // base column (user_id) of a STORED generated column.
  await generatedColumn(
    'login_challenges',
    "pending_user_id INT UNSIGNED GENERATED ALWAYS AS (IF(status = 'pending', user_id, NULL)) VIRTUAL AFTER ended_at",
  );
  await unique('login_challenges', ['token_hash'], 'uq_login_challenges_token_hash');
  await unique('login_challenges', ['pending_user_id'], 'uq_login_challenges_pending_user_id');
  await index('login_challenges', ['user_id', 'status'], 'idx_login_challenges_user_id_status');
  await index('login_challenges', ['expires_at'], 'idx_login_challenges_expires_at');
  await foreignKey(
    'login_challenges',
    'fk_login_challenges_user',
    ['user_id'],
    'users',
    ['id'],
    'CASCADE',
  );
  await check(
    'login_challenges',
    'chk_login_challenges_code_expiry',
    ['code_sent_at', 'code_expires_at'],
    'code_expires_at > code_sent_at',
  );
  await check(
    'login_challenges',
    'chk_login_challenges_wrong_codes',
    ['wrong_code_count'],
    'wrong_code_count <= 3',
  );
  await check(
    'login_challenges',
    'chk_login_challenges_resends',
    ['resend_count'],
    'resend_count <= 5',
  );
  await check(
    'login_challenges',
    'chk_login_challenges_expiry',
    ['expires_at', 'created_at'],
    'expires_at > created_at',
  );
  await check(
    'login_challenges',
    'chk_login_challenges_ended',
    ['status', 'ended_at'],
    "(status = 'pending') = (ended_at IS NULL)",
  );
  await trigger(
    'trg_login_challenges_user_id_immutable',
    'BEFORE UPDATE',
    'login_challenges',
    'NOT (OLD.user_id <=> NEW.user_id)',
    'a two-step attempt cannot change account',
  );

  // ---------- password_reset_tokens (reset and invitation links) ----------
  await createTable(
    'password_reset_tokens',
    {
      id: id(),
      user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      purpose: {
        type: DataTypes.ENUM('reset', 'invitation'),
        allowNull: false,
        defaultValue: 'reset',
      },
      token_hash: { type: asciiChar(64), allowNull: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      status: {
        type: DataTypes.ENUM('pending', 'used', 'superseded'),
        allowNull: false,
        defaultValue: 'pending',
      },
      ended_at: { type: DataTypes.DATE, allowNull: true },
      requested_ip: { type: DataTypes.STRING(45), allowNull: false },
      requested_by_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      created_at: createdAt(),
      updated_at: updatedAt(),
    },
    TABLE_OPTIONS,
  );
  await generatedColumn(
    'password_reset_tokens',
    "pending_user_id INT UNSIGNED GENERATED ALWAYS AS (IF(status = 'pending', user_id, NULL)) VIRTUAL AFTER requested_by_user_id",
  );
  await unique('password_reset_tokens', ['token_hash'], 'uq_password_reset_tokens_token_hash');
  await unique(
    'password_reset_tokens',
    ['pending_user_id'],
    'uq_password_reset_tokens_pending_user_id',
  );
  await index(
    'password_reset_tokens',
    ['user_id', 'created_at'],
    'idx_password_reset_tokens_user_id_created_at',
  );
  await index(
    'password_reset_tokens',
    ['requested_by_user_id'],
    'idx_password_reset_tokens_requested_by_user_id',
  );
  await index('password_reset_tokens', ['expires_at'], 'idx_password_reset_tokens_expires_at');
  await foreignKey(
    'password_reset_tokens',
    'fk_password_reset_tokens_user',
    ['user_id'],
    'users',
    ['id'],
    'CASCADE',
  );
  await foreignKey(
    'password_reset_tokens',
    'fk_password_reset_tokens_requested_by',
    ['requested_by_user_id'],
    'users',
    ['id'],
    'SET NULL',
  );
  await check(
    'password_reset_tokens',
    'chk_password_reset_tokens_expiry',
    ['expires_at', 'created_at'],
    'expires_at > created_at',
  );
  await check(
    'password_reset_tokens',
    'chk_password_reset_tokens_ended',
    ['status', 'ended_at'],
    "(status = 'pending') = (ended_at IS NULL)",
  );
  // The inviting admin belongs to the invited account's school, or is a super admin.
  await trigger(
    'trg_password_reset_tokens_same_school',
    'BEFORE INSERT',
    'password_reset_tokens',
    `NEW.requested_by_user_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM users r JOIN users u ON u.id = NEW.user_id
         WHERE r.id = NEW.requested_by_user_id
           AND (r.school_id IS NULL OR r.school_id <=> u.school_id))`,
    'the inviting account must belong to the same school',
  );
  // A link never changes account or inviter (ON DELETE SET NULL of the inviter still works:
  // foreign key actions do not fire triggers).
  await trigger(
    'trg_password_reset_tokens_owner_immutable',
    'BEFORE UPDATE',
    'password_reset_tokens',
    `NOT (OLD.user_id <=> NEW.user_id)
         OR NOT (OLD.requested_by_user_id <=> NEW.requested_by_user_id)`,
    'a link cannot change account or inviter',
  );

  // ---------- auth_events (security log, append-only) ----------
  await createTable(
    'auth_events',
    {
      id: id(true),
      event_type: {
        type: DataTypes.ENUM(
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
        ),
        allowNull: false,
      },
      user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      school_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      reason: { type: DataTypes.STRING(40), allowNull: true },
      ip_address: { type: DataTypes.STRING(45), allowNull: false },
      user_agent: { type: DataTypes.STRING(512), allowNull: true },
      created_at: createdAt(),
    },
    TABLE_OPTIONS,
  );
  await index('auth_events', ['user_id', 'created_at'], 'idx_auth_events_user_id_created_at');
  await index('auth_events', ['school_id', 'created_at'], 'idx_auth_events_school_id_created_at');
  await index('auth_events', ['created_at'], 'idx_auth_events_created_at');
  await foreignKey('auth_events', 'fk_auth_events_user', ['user_id'], 'users', ['id'], 'SET NULL');
  await foreignKey(
    'auth_events',
    'fk_auth_events_school',
    ['school_id'],
    'schools',
    ['id'],
    'RESTRICT',
  );
  await check(
    'auth_events',
    'chk_auth_events_reason_format',
    ['reason'],
    "REGEXP_LIKE(reason, '^[a-z_]+$', 'c')",
  );
  // An event about an account carries that account's school (NULL for a super admin).
  await trigger(
    'trg_auth_events_same_school',
    'BEFORE INSERT',
    'auth_events',
    `NEW.user_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.school_id <=> NEW.school_id)`,
    'the event school must be the account school',
  );
  // Append-only: rows are inserted and purged, never changed (SET NULL on a deleted account is a
  // foreign key action and still works).
  await trigger(
    'trg_auth_events_append_only',
    'BEFORE UPDATE',
    'auth_events',
    'TRUE',
    'security events cannot be changed',
  );
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const created = [];
    try {
      await createSchema(queryInterface, Sequelize, created);
    } catch (error) {
      // Drop only what this run created (their triggers go with them), newest first. A failed
      // drop is reported but never hides the original error, which is what gets rethrown.
      for (const table of created.reverse()) {
        try {
          await queryInterface.dropTable(table);
        } catch (dropError) {
          console.error(`auth schema clean-up: could not drop ${table}: ${dropError.message}`);
        }
      }
      throw error;
    }
  },

  // Drops the triggers, then the tables in reverse dependency order.
  async down(queryInterface) {
    for (const name of TRIGGERS) {
      await queryInterface.sequelize.query(`DROP TRIGGER IF EXISTS ${name}`);
    }
    for (const table of TABLES_DOWN) {
      await queryInterface.dropTable(table);
    }
  },
};
