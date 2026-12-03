import { models, sequelize } from '../../models/index.js';
import { mapAuthDbError } from './auth.dbErrors.js';
import { findPermissionCodes, findRoleCodes, recordAuthEvent } from './auth.repository.js';

const { User, SignInSession, RefreshToken } = models;

// Data access of refresh and logout (sign_in_sessions, refresh_tokens; AUTH-005). Every MySQL
// constraint or trigger error is mapped with mapAuthDbError.
//
// LOCK ORDER (the same as auth.repository.js createSignIn and twoStep.repository.js): every
// transaction locks the account's users row FIRST (SELECT ... FOR UPDATE by primary key), then
// reads the token and session rows and writes refresh_tokens, sign_in_sessions and auth_events. So
// every refresh and logout of one account queues on that one row: two refreshes with the same
// token run one after the other and the second finds the token already replaced (reuse).
//
// NO LOCKING READS OR UPDATES BY A NON-UNIQUE INDEX (the AUTH-004 gap-lock deadlock, db.md
// "Rules for services"): the token and session are read with plain reads by primary key, and
// changed by primary key only. The new refresh token's unique values (token_hash, jti, its id in
// replaced_by_id) are new, so their inserts need no duplicate-check locks. A deadlock (errno 1213)
// that still happens is retried once.

const ER_LOCK_DEADLOCK = 1213;
const isDeadlock = (err) => (err?.parent ?? err?.original ?? err)?.errno === ER_LOCK_DEADLOCK;

// The conditional "mark used" UPDATE changed no row: the token was exchanged by a transaction
// that did not hold the users row lock (cannot happen while every writer follows LOCK ORDER).
// The whole transaction is rolled back and run again, which then sees the token used: reuse.
class RotationRaceError extends Error {}

const mapped = async (work) => {
  try {
    return await work();
  } catch (err) {
    throw mapAuthDbError(err);
  }
};

const transactionWithRetry = async (work) => {
  try {
    return await sequelize.transaction(work);
  } catch (err) {
    if (!isDeadlock(err) && !(err instanceof RotationRaceError)) throw err;
    return sequelize.transaction(work);
  }
};

/**
 * The token row with this hash and its session's account, or null (auth.repository.js, shared with
 * a new sign-in that ends the browser's older session). The caller checks the account's school,
 * then updateSignInSession locks it. -> { tokenId, signInSessionId, userId } | null
 */
export { findSessionOfRefreshToken as findRefreshTokenOwner } from './auth.repository.js';

const TOKEN_ATTRIBUTES = ['id', 'signInSessionId', 'expiresAt', 'usedAt', 'replacedById'];
const SESSION_ATTRIBUTES = ['id', 'userId', 'keepLoggedIn', 'expiresAt', 'revokedAt'];

/**
 * Reads and changes one sign-in session through one of its refresh tokens, in one transaction:
 * 1. lock the users row of `userId` (LOCK ORDER) -> user { id, schoolId, status };
 * 2. read the token (by id) and its session (by id) with plain reads, and the account's role codes;
 * 3. await decide({ user, token, session, roles, loadPermissions }) -> { rotate?, revoke?, events?,
 *    outcome } (from session.service.js; it may sign tokens and read permissions inside this
 *    transaction, but writes nothing);
 * 4. rotate { tokenHash, jti, expiresAt, at }: INSERT the new token, mark the old one used and
 *    replaced by it (`WHERE id = ? AND used_at IS NULL`, exactly one row, db.md), set the session's
 *    last_used_at; revoke { reason, at }: revoke the session (if still active); INSERT each event.
 * -> outcome. A token of another account, or a missing row, reaches decide as null.
 */
export const updateSignInSession = (userId, tokenId, decide) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      const user = await User.findByPk(userId, {
        attributes: ['id', 'schoolId', 'status'],
        lock: transaction.LOCK.UPDATE,
        transaction,
        raw: true,
      });
      const token = user
        ? await RefreshToken.findByPk(tokenId, {
            attributes: TOKEN_ATTRIBUTES,
            transaction,
            raw: true,
          })
        : null;
      const row = token
        ? await SignInSession.findByPk(token.signInSessionId, {
            attributes: SESSION_ATTRIBUTES,
            transaction,
            raw: true,
          })
        : null;
      const session = row && row.userId === userId ? row : null;
      const roles = session ? await findRoleCodes(userId, { transaction }) : [];
      const decision = await decide({
        user: user ?? null,
        token: session ? token : null,
        session,
        roles,
        loadPermissions: (codes) => findPermissionCodes(codes, { transaction }),
      });
      const { rotate, revoke, events = [], outcome } = decision;

      if (rotate) {
        const next = await RefreshToken.create(
          {
            signInSessionId: session.id,
            tokenHash: rotate.tokenHash,
            jti: rotate.jti,
            expiresAt: rotate.expiresAt,
          },
          { transaction },
        );
        const [changed] = await RefreshToken.update(
          { usedAt: rotate.at, replacedById: next.id },
          { where: { id: token.id, usedAt: null }, transaction },
        );
        if (changed !== 1) throw new RotationRaceError('refresh token already exchanged');
        await SignInSession.update(
          { lastUsedAt: rotate.at },
          { where: { id: session.id }, transaction },
        );
      }
      if (revoke) {
        await SignInSession.update(
          { revokedAt: revoke.at, revokeReason: revoke.reason },
          { where: { id: session.id, revokedAt: null }, transaction },
        );
      }
      for (const event of events) await recordAuthEvent(event, { transaction });
      return outcome;
    }),
  );
