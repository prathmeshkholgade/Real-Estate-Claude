import { Op, QueryTypes } from 'sequelize';
import { AUTH_EVENTS, REVOKE_REASONS } from '@real-estate/shared';
import { models, sequelize } from '../../models/index.js';
import { passwordStampOf } from '../../utils/passwordStamp.js';
import { mapAuthDbError } from './auth.dbErrors.js';

const { User, UserRole, Role, Permission, RolePermission, SignInSession, RefreshToken, AuthEvent } =
  models;

// Data access of the sign-in routes (docs/modules/auth/db.md "Rules for services"). Every MySQL
// constraint or trigger error is mapped with mapAuthDbError, so raw MySQL text never reaches a client.
const mapped = async (work) => {
  try {
    return await work();
  } catch (err) {
    throw mapAuthDbError(err);
  }
};

const USER_AGENT_MAX = 512; // sign_in_sessions.user_agent, auth_events.user_agent
const IP_MAX = 45; // VARCHAR(45)
const clip = (value, max) => (value == null ? null : String(value).slice(0, max));

/**
 * The account a person typed, with its password hash, or null: ONE query, the same for a known
 * and an unknown identifier, so the database work before bcrypt does not reveal whether the
 * account exists (AUTH-BR-04). Its roles are loaded only after the right password
 * (findRoleCodes). Only through User.findByIdentifier on school_key (the portal's school id, 0 on
 * the platform portal), so an account of another school is never found (AUTH-BR-35, AUTH-TC-031).
 * -> { id, schoolId, fullName, email, staffId, mobile, passwordHash, status, ... } | null
 */
export const findAccountForLogin = (schoolKey, lookup) =>
  mapped(() =>
    User.scope('withPassword').findByIdentifier(schoolKey, lookup, {
      raw: true,
    }),
  );

// An account by id, without its password hash (default scope), or null. Used after a lookup by a
// token hash (two-step verify and resend), whose school the caller then checks (db.md "Rules for
// services").
export const findAccountById = (userId) =>
  mapped(() =>
    User.findByPk(userId, {
      attributes: ['id', 'schoolId', 'fullName', 'email', 'staffId', 'mobile', 'status'],
      raw: true,
    }),
  );

// The role codes of an account, sorted. Roles are read after the password matches (AUTH-002), so
// this stays a separate query from the login lookup.
// options: { transaction } to read inside a caller's transaction (two-step verify, AUTH-004).
export const findRoleCodes = (userId, { transaction } = {}) =>
  mapped(async () => {
    const roles = await UserRole.findAll({
      attributes: [],
      where: { userId },
      include: [{ model: Role, as: 'role', attributes: ['code'], required: true }],
      raw: true,
      transaction,
    });
    return roles.map((r) => r['role.code']).sort();
  });

// The sign-in session and account of a refresh token, by its hash, or null. A lock-free read by
// the unique token_hash index (refresh, logout, and a new sign-in ending the browser's older
// session). -> { tokenId, signInSessionId, userId } | null
// options: { transaction } to read inside a caller's transaction (two-step verify).
export const findSessionOfRefreshToken = (tokenHash, { transaction } = {}) =>
  mapped(async () => {
    const row = await RefreshToken.findOne({
      where: { tokenHash },
      attributes: ['id', 'signInSessionId'],
      include: [
        { model: SignInSession, as: 'signInSession', attributes: ['userId'], required: true },
      ],
      raw: true,
      transaction,
    });
    if (!row) return null;
    return {
      tokenId: row.id,
      signInSessionId: row.signInSessionId,
      userId: row['signInSession.userId'],
    };
  });

// The permission codes of these roles (role_permissions), sorted, without duplicates.
// options: { transaction } to read inside a caller's transaction (refresh, two-step verify), so a request
// holding a transaction never waits for a second pool connection.
export const findPermissionCodes = (roleCodes, { transaction } = {}) =>
  mapped(async () => {
    if (!roleCodes.length) return [];
    const rows = await RolePermission.findAll({
      attributes: [],
      include: [
        { model: Role, as: 'role', attributes: [], where: { code: roleCodes }, required: true },
        { model: Permission, as: 'permission', attributes: ['code'], required: true },
      ],
      raw: true,
      transaction,
    });
    return [...new Set(rows.map((r) => r['permission.code']))].sort();
  });

/**
 * One security event (AUTH-BR-36). schoolId is the portal's school (NULL on the platform portal),
 * userId only from a lookup scoped to that school (trg_auth_events_same_school). Never a password,
 * code, token or the typed identifier. reason: a short machine code from a shared constant (for
 * example TWO_STEP_END_REASONS on two_step_attempt_ended), never free text.
 */
export const recordAuthEvent = (
  { eventType, userId = null, schoolId = null, reason = null, ip, userAgent },
  options = {},
) =>
  mapped(() =>
    AuthEvent.create(
      {
        eventType,
        userId,
        schoolId,
        reason,
        ipAddress: clip(ip ?? '', IP_MAX),
        userAgent: clip(userAgent, USER_AGENT_MAX),
      },
      options,
    ),
  );

/**
 * The lockout counters of one account (AUTH-003, AUTH-BR-08..10), in one transaction:
 * 1. SELECT failed_login_count, locked_until ... FOR UPDATE: the exclusive lock on the users row
 *    FIRST (LOCK ORDER below), so parallel attempts of one account queue here and each one sees the
 *    count the previous one committed (no lost update, no deadlock with the event inserts);
 * 2. decide(row) -> { changes?, events, outcome } (pure, from credentials.service.js);
 * 3. UPDATE users with `changes` (if any), then INSERT each event, in the same transaction.
 * -> outcome.
 *
 * userId null (an unknown identifier, AUTH-BR-04): the same transaction with the same number of
 * statements, without touching any account: a lock-free SELECT of the id 0 (ids start at 1), a
 * second lock-free SELECT standing in for the UPDATE, the event insert, COMMIT. A wrong password
 * of a known account and an unknown identifier therefore cost the same round trips (AUTH-TC-179).
 * An account deleted after the lookup takes the same path: decide(null).
 */
const ATTRIBUTES = ['id', 'failedLoginCount', 'lockedUntil'];
const NO_ACCOUNT_ID = 0;

export const updateLockState = (userId, decide) =>
  mapped(() =>
    sequelize.transaction(async (transaction) => {
      const row =
        userId == null
          ? await User.findByPk(NO_ACCOUNT_ID, { attributes: ATTRIBUTES, transaction, raw: true })
          : await User.findByPk(userId, {
              attributes: ATTRIBUTES,
              lock: transaction.LOCK.UPDATE,
              transaction,
              raw: true,
            });
      const { changes, events = [], outcome } = decide(row ?? null);
      if (row && changes) {
        await User.update(changes, { where: { id: userId }, transaction });
      } else if (!row) {
        // Stand-in for the UPDATE (see above); reads nothing.
        await User.findByPk(NO_ACCOUNT_ID, { attributes: ['id'], transaction, raw: true });
      }
      for (const event of events) await recordAuthEvent(event, { transaction });
      return outcome;
    }),
  );

/**
 * Signs an account in, in one transaction: the sign-in session (AUTH-BR-20), its first refresh
 * token (hash only, AUTH-BR-19: refresh = { tokenHash, jti, expiresAt }, never the token itself),
 * last_login_at, and the login_succeeded event. -> { signInSessionId }
 *
 * LOCK ORDER (keep it; updateLockState above follows it too):
 * the users row is locked FIRST, by the UPDATE of last_login_at, before any insert. The inserts
 * into sign_in_sessions / refresh_tokens / auth_events take a shared lock on the users row (foreign
 * key check); if the UPDATE came after them, two simultaneous sign-ins of one account would each
 * hold the shared lock and wait for the other's exclusive one: an InnoDB deadlock (errno 1213, a
 * 500 for one of them). With the exclusive lock first, the second sign-in simply waits (AUTH-TC-145).
 */
// The rows of a sign-in, inside the caller's transaction (createSignIn below, or the two-step
// verification after the right code, twoStep.repository.js). The caller must already hold, or
// take here as the first statement, the users row lock (LOCK ORDER above).
// endSessionId (review C4): the same account's older session of this browser (its refresh cookie
// came with the sign-in): revoked by primary key with reason `logout` if still active. No `logout`
// event: the person did not press Log out; the new `login_succeeded` records what happened.
// onSessionCreated(signInSessionId): called right after the session insert (signs the access
// token with its sid, signIn.service.js prepareSignIn); a throw rolls everything back.
// The password checked at login is no longer the stored one (writeSignIn, createChallenge);
// signIn.service.js and twoStep.service.js answer it like a wrong password.
export class PasswordChangedError extends Error {
  constructor() {
    super('password changed since it was checked');
    this.name = 'PasswordChangedError';
  }
}

export const writeSignIn = async (
  {
    user,
    schoolId,
    keepLoggedIn,
    expiresAt,
    ip,
    userAgent,
    refresh,
    endSessionId,
    now,
    onSessionCreated,
  },
  { transaction },
) => {
  // The access token is signed with the new session id (AUTH-006): without the callback the
  // sign-in would answer without a token, so refuse before writing anything.
  if (typeof onSessionCreated !== 'function') {
    throw new TypeError('writeSignIn: onSessionCreated is required (it signs the access token)');
  }
  // First statement: the exclusive lock on the users row (see LOCK ORDER above).
  await User.update({ lastLoginAt: now }, { where: { id: user.id }, transaction });
  // A password login carries the stamp of the password it checked (credentials.service.js). If a
  // reset committed since (between bcrypt and now), refuse: nothing is written (AUTH-007 review
  // fix 1). An admin's login is compared the same way when its two-step attempt is created
  // (twoStep.repository.js createChallenge); the verification itself carries no stamp, because a
  // reset after that point ends the pending attempt.
  if (user.passwordStamp !== undefined) {
    const row = await User.unscoped().findByPk(user.id, {
      attributes: ['passwordHash', 'passwordChangedAt'],
      lock: transaction.LOCK.UPDATE,
      transaction,
      raw: true,
    });
    if (!row || passwordStampOf(row) !== user.passwordStamp) throw new PasswordChangedError();
  }
  if (endSessionId != null) {
    await SignInSession.update(
      { revokedAt: now, revokeReason: REVOKE_REASONS.LOGOUT },
      {
        where: { id: endSessionId, userId: user.id, revokedAt: null, expiresAt: { [Op.gt]: now } },
        transaction,
      },
    );
  }
  const session = await SignInSession.create(
    {
      userId: user.id,
      keepLoggedIn,
      expiresAt,
      lastUsedAt: now,
      ipAddress: clip(ip ?? '', IP_MAX),
      userAgent: clip(userAgent, USER_AGENT_MAX),
    },
    { transaction },
  );
  // The access token names this session (sid, AUTH-006): signed here, before the commit.
  onSessionCreated(session.id);
  await RefreshToken.create(
    {
      signInSessionId: session.id,
      tokenHash: refresh.tokenHash,
      jti: refresh.jti,
      expiresAt: refresh.expiresAt,
    },
    { transaction },
  );
  await recordAuthEvent(
    { eventType: AUTH_EVENTS.LOGIN_SUCCEEDED, userId: user.id, schoolId, ip, userAgent },
    { transaction },
  );
  return { signInSessionId: session.id };
};

export const createSignIn = (record) =>
  mapped(() => sequelize.transaction((transaction) => writeSignIn(record, { transaction })));

/**
 * What authenticate checks on every request (AUTH-006): the sign-in session named by the access
 * token's `sid`, its account's school and status, and the account's role codes as they are NOW.
 * ONE statement, by primary key (sign_in_sessions.id -> users.id -> user_roles (user_id, role_id)
 * -> roles.id), lock-free. -> { id, userId, expiresAt, revokedAt, schoolId, status, roles } | null
 */
export const findSessionForAccess = (sessionId) =>
  mapped(async () => {
    const rows = await sequelize.query(
      `SELECT s.id, s.user_id AS userId, s.expires_at AS expiresAt, s.revoked_at AS revokedAt,
              u.school_id AS schoolId, u.status, r.code AS roleCode
       FROM sign_in_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE s.id = ?`,
      { replacements: [sessionId], type: QueryTypes.SELECT },
    );
    if (!rows.length) return null;
    const [first] = rows;
    return {
      id: Number(first.id),
      userId: first.userId,
      expiresAt: first.expiresAt,
      revokedAt: first.revokedAt,
      schoolId: first.schoolId,
      status: first.status,
      roles: rows
        .map((row) => row.roleCode)
        .filter(Boolean)
        .sort(),
    };
  });
