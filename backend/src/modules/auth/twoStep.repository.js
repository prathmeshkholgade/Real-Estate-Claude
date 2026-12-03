import { models, sequelize } from '../../models/index.js';
import { passwordStampOf } from '../../utils/passwordStamp.js';
import { mapAuthDbError } from './auth.dbErrors.js';
import {
  PasswordChangedError,
  findPermissionCodes,
  findRoleCodes,
  findSessionOfRefreshToken,
  recordAuthEvent,
  writeSignIn,
} from './auth.repository.js';

const { User, LoginChallenge } = models;

// Data access of the two-step attempts (login_challenges, AUTH-004). Every MySQL constraint or
// trigger error is mapped with mapAuthDbError.
//
// LOCK ORDER (the same as auth.repository.js createSignIn and updateLockState): every transaction
// locks the account's users row FIRST (SELECT ... FOR UPDATE), then touches login_challenges and
// inserts auth_events. So all two-step writes of one account (a new login, verify, resend) queue
// on that one row: two verifies of the same code run one after the other and only the first finds
// the attempt pending (no double sign-in, no deadlock, no 500).
//
// NO LOCKING READS OR UPDATES BY A NON-UNIQUE INDEX on login_challenges (review fix 1): an
// `UPDATE ... WHERE user_id = ? AND status = 'pending'` that matches nothing takes a next-key (gap)
// lock on idx_login_challenges_user_id_status. Two DIFFERENT accounts starting their first attempt
// at the same time (the newest user ids share the supremum gap) then each wait for the other's
// insert: an InnoDB deadlock. The account's own users row lock already serializes its attempts,
// so the pending attempt is found with a plain (non-locking) read and changed by primary key.
// A deadlock (errno 1213) that still happens is retried once.

const ER_LOCK_DEADLOCK = 1213;
const isDeadlock = (err) => (err?.parent ?? err?.original ?? err)?.errno === ER_LOCK_DEADLOCK;

const mapped = async (work) => {
  try {
    return await work();
  } catch (err) {
    throw mapAuthDbError(err);
  }
};

// One transaction, retried once after a deadlock (the whole transaction was rolled back by InnoDB).
const transactionWithRetry = async (work) => {
  try {
    return await sequelize.transaction(work);
  } catch (err) {
    if (!isDeadlock(err)) throw err;
    return sequelize.transaction(work);
  }
};

const USER_ATTRIBUTES = ['id', 'schoolId', 'status', 'lockedUntil'];
const lockUser = (userId, transaction) =>
  User.findByPk(userId, {
    attributes: USER_ATTRIBUTES,
    lock: transaction.LOCK.UPDATE,
    transaction,
    raw: true,
  });

/**
 * Starts a two-step attempt, in one transaction (db.md "Rules for services"):
 * 1. lock the users row (LOCK ORDER) and, with `passwordStamp` (the password checked at login,
 *    credentials.service.js), compare it with the stored password: if a reset committed since,
 *    throw PasswordChangedError (nothing is written or sent). From here on a reset waits for this
 *    transaction and then ends the new attempt itself (passwordLink.repository.js consumeLink);
 * 2. find the account's pending attempt with a plain read; if there is one, end it by primary key
 *    as `superseded` and record `events.superseded`;
 * 3. insert the new attempt (challenge: { tokenHash, codeHash, codeSentAt, codeExpiresAt,
 *    keepLoggedIn, expiresAt, createdAt }) and record `events.sent`;
 * 4. `deliver()` (the SMS), still inside the transaction: if it throws, everything above is rolled
 *    back (no attempt, no code_sent event, the previous attempt still pending).
 * -> { superseded: 0 | 1 }
 */
export const createChallenge = ({ userId, passwordStamp, challenge, now, events, deliver }) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      // unscoped: the default scope hides password_hash.
      const row = await User.unscoped().findByPk(userId, {
        attributes: ['id', 'passwordHash', 'passwordChangedAt'],
        lock: transaction.LOCK.UPDATE,
        transaction,
        raw: true,
      });
      if (passwordStamp !== undefined && (!row || passwordStampOf(row) !== passwordStamp)) {
        throw new PasswordChangedError();
      }
      const pending = await LoginChallenge.findOne({
        where: { userId, status: 'pending' },
        attributes: ['id'],
        transaction,
        raw: true,
      });
      if (pending) {
        await LoginChallenge.update(
          { status: 'superseded', endedAt: now },
          { where: { id: pending.id }, transaction },
        );
        await recordAuthEvent(events.superseded, { transaction });
      }
      // createdAt is the password-step time the service computed expiresAt from (a given createdAt
      // is kept by Sequelize), so chk_login_challenges_expiry always holds.
      await LoginChallenge.create({ userId, ...challenge }, { transaction });
      await recordAuthEvent(events.sent, { transaction });
      if (deliver) await deliver();
      return { superseded: pending ? 1 : 0 };
    }),
  );

// The account of an attempt, by the hash of its challenge token, or null. A lock-free read: the
// caller then locks that account's row in updateChallenge (users row first, LOCK ORDER).
export const findChallengeUserId = (tokenHash) =>
  mapped(async () => {
    const row = await LoginChallenge.findOne({
      where: { tokenHash },
      attributes: ['userId'],
      raw: true,
    });
    return row?.userId ?? null;
  });

/**
 * Reads and changes one attempt, in one transaction:
 * 1. lock the users row of `userId` (LOCK ORDER) -> user { id, schoolId, status, lockedUntil };
 * 2. find the attempt with this token hash of that account with a plain read, then lock it by
 *    primary key (FOR UPDATE on `id`; never a locking read by an index of login_challenges), and
 *    read the account's role codes, as they are now;
 * 3. await decide({ challenge, user, roles, loadPermissions, findPreviousSession })
 *    -> { changes?, events?, signIn?, deliver?, outcome } (from twoStep.service.js; it may prepare
 *    tokens, so it is async, but it writes nothing). It reads ONLY through the two given functions,
 *    which run on this transaction: a read of its own would need a second pool connection while
 *    this one is held, and as many verifies as the pool has connections would block each other;
 * 4. UPDATE the attempt with `changes`, INSERT each event, write the sign-in rows (`signIn`, a
 *    record for writeSignIn) and finally `deliver()` (the SMS), all in this transaction: if any
 *    step throws, nothing is kept (the attempt stays as it was).
 * -> outcome. A decision that refuses still commits its changes and events (a wrong code counts).
 */
export const updateChallenge = (userId, tokenHash, decide) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      const user = await lockUser(userId, transaction);
      // Plain read by the token hash (no locking read on an index of login_challenges), then the
      // row found is locked by primary key: the users row lock already serializes this account.
      const found = user
        ? await LoginChallenge.findOne({
            where: { tokenHash, userId },
            attributes: ['id'],
            transaction,
            raw: true,
          })
        : null;
      const challenge = found
        ? await LoginChallenge.findByPk(found.id, {
            lock: transaction.LOCK.UPDATE,
            transaction,
            raw: true,
          })
        : null;
      const roles = challenge ? await findRoleCodes(userId, { transaction }) : [];
      const decision = await decide({
        challenge: challenge ?? null,
        user: user ?? null,
        roles,
        loadPermissions: (codes) => findPermissionCodes(codes, { transaction }),
        findPreviousSession: (hash) => findSessionOfRefreshToken(hash, { transaction }),
      });
      const { changes, events = [], signIn, deliver, outcome } = decision;
      if (challenge && changes) {
        await LoginChallenge.update(changes, { where: { id: challenge.id }, transaction });
      }
      for (const event of events) await recordAuthEvent(event, { transaction });
      if (signIn) await writeSignIn(signIn, { transaction });
      if (deliver) await deliver();
      return outcome;
    }),
  );
