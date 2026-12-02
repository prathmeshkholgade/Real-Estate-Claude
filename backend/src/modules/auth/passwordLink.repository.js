import { Op } from 'sequelize';
import { models, sequelize } from '../../models/index.js';
import { mapAuthDbError } from './auth.dbErrors.js';
import { findRoleCodes, recordAuthEvent } from './auth.repository.js';

const { User, School, PasswordResetToken, SignInSession, LoginChallenge } = models;

// Data access of the emailed single-use links (password_reset_tokens: purpose reset, AUTH-007, and
// invitation, AUTH-008). Every MySQL constraint or trigger error is mapped with mapAuthDbError.
//
// LOCK ORDER (as in auth.repository.js, twoStep.repository.js, session.repository.js): every
// transaction locks the account's users row FIRST (SELECT ... FOR UPDATE by primary key), then
// reads and writes password_reset_tokens, sign_in_sessions and auth_events. So every link write of
// one account (two forgot requests, two resets with one link, a reset next to a refresh or login)
// queues on that one row.
//
// NO LOCKING READS OR UPDATES BY A NON-UNIQUE INDEX (the AUTH-004 gap-lock deadlock, db.md "Rules
// for services"): the pending link, the request count and the account's sessions are found with
// plain reads, and changed by primary key only. The one-live-link unique index
// (uq_password_reset_tokens_pending_user_id) still refuses a second pending row. A deadlock (errno
// 1213) that still happens is retried once.

const ER_LOCK_DEADLOCK = 1213;
const isDeadlock = (err) => (err?.parent ?? err?.original ?? err)?.errno === ER_LOCK_DEADLOCK;
const HOUR_MS = 60 * 60 * 1000;
const NO_ACCOUNT_ID = 0; // ids start at 1: a read of id 0 finds nothing and locks nothing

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
    if (!isDeadlock(err)) throw err;
    return sequelize.transaction(work);
  }
};

// unscoped: the default scope hides password_hash; an explicit attribute list reads it once.
const USER_ATTRIBUTES = ['id', 'schoolId', 'email', 'status', 'passwordHash'];
const lockUser = (userId, transaction) =>
  User.unscoped().findByPk(userId, {
    attributes: USER_ATTRIBUTES,
    lock: transaction.LOCK.UPDATE,
    transaction,
    raw: true,
  });
const readNothing = (transaction) =>
  User.unscoped().findByPk(NO_ACCOUNT_ID, { attributes: ['id'], transaction, raw: true });

/**
 * A forgot-password request (AUTH-BR-24..26), in one transaction that writes only the link:
 * 1. lock the users row of `userId` -> user { id, schoolId, email, status, passwordHash };
 * 2. read its role codes, the number of reset links created since `at - 1 hour` (purpose reset
 *    only, db.md) and its pending link (any purpose), all with plain reads;
 * 3. decide({ user, roles, recentResetCount, at }) -> { link?, outcome } (passwordReset.service.js;
 *    it writes nothing). `at` comes from `clock()`, read after the row lock;
 * 4. with a link: end the pending link by primary key (`superseded`) and INSERT the new one.
 * The events and the email come AFTER the commit (review D2): the users row lock is never held
 * during a send, and a failed commit never emails a dead link. A failed send is undone by
 * withdrawResetLink.
 *
 * userId null (an unknown identifier, AUTH-BR-24): the same statements without touching an
 * account (lock-free reads of id 0 stand in for the lock, the reads and the writes), so an unknown,
 * an ineligible and a known account send the same statement kinds in the same order (AUTH-TC-341).
 * -> { at, outcome, linkId | null, supersededId | null }
 */
export const requestResetLink = ({ userId, clock, decide }) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      const id = userId ?? NO_ACCOUNT_ID;
      const user =
        userId == null ? await readNothing(transaction) : await lockUser(id, transaction);
      const at = clock();
      const roles = await findRoleCodes(id, { transaction });
      const recentResetCount = await PasswordResetToken.count({
        where: { userId: id, purpose: 'reset', createdAt: { [Op.gt]: new Date(at - HOUR_MS) } },
        transaction,
      });
      const pending = await PasswordResetToken.findOne({
        where: { userId: id, status: 'pending' },
        attributes: ['id'],
        transaction,
        raw: true,
      });
      const { link, outcome } = decide({ user: user ?? null, roles, recentResetCount, at });
      const supersede = Boolean(link && pending);
      if (supersede) {
        await PasswordResetToken.update(
          { status: 'superseded', endedAt: at },
          { where: { id: pending.id }, transaction },
        );
      } else {
        await readNothing(transaction); // stands in for the UPDATE
      }
      let linkId = null;
      if (link) {
        // createdAt is `at` (kept by Sequelize when given), so expires_at > created_at holds and the
        // hourly count uses the same clock.
        const row = await PasswordResetToken.create(
          { userId: id, purpose: 'reset', ...link, createdAt: at },
          { transaction },
        );
        linkId = row.id;
      } else {
        await readNothing(transaction); // stands in for the INSERT
      }
      return { at, outcome, linkId, supersededId: supersede ? pending.id : null };
    }),
  );

/**
 * Creates an invitation link (AUTH-008, AUTH-BR-38), in one transaction that writes only the link:
 * 1. lock the users row of `userId` -> user { id, schoolId, email, status, passwordHash }; read its
 *    school (plain, by primary key) -> { id, slug, shortName, status } | null and its role codes;
 * 2. decide({ user, school, roles, at }) -> { refused } | { row: { tokenHash, expiresAt,
 *    requestedIp, requestedByUserId }, url } (invitation.service.js; it writes nothing). A refusal
 *    returns before any write: nothing is superseded, inserted or sent (review fix 1). `at` comes
 *    from `clock()`, read after the row lock;
 * 3. find the account's pending link (any purpose) with a plain read and end it by primary key
 *    (`superseded`; the gap-lock pattern, db.md), then INSERT the invitation. The BEFORE INSERT
 *    trigger trg_password_reset_tokens_same_school refuses an inviter of another school (a super
 *    admin is allowed) or an unknown inviter: mapped to 404 NOT_FOUND and the whole transaction
 *    (the supersede too) rolls back. The trigger and the FK check read the inviter's users row with
 *    a shared lock: two admins inviting each other's accounts at the same moment could deadlock
 *    (rare; the 1213 retry covers it).
 * No hourly limit (purpose reset only, db.md). The event and the email come after the commit (as
 * requestResetLink); a failed send is undone by withdrawResetLink.
 * -> { refused } | { at, linkId, supersededId | null, user: { id, email, schoolId }, school, url }
 */
export const createInvitationLink = ({ userId, clock, decide }) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      const user = await lockUser(userId, transaction);
      const school =
        user?.schoolId != null
          ? await School.findByPk(user.schoolId, {
              attributes: ['id', 'slug', 'shortName', 'status'],
              transaction,
              raw: true,
            })
          : null;
      const roles = user ? await findRoleCodes(userId, { transaction }) : [];
      const at = clock();
      const decision = decide({ user: user ?? null, school, roles, at });
      if (decision.refused) return { refused: decision.refused };
      const pending = await PasswordResetToken.findOne({
        where: { userId, status: 'pending' },
        attributes: ['id'],
        transaction,
        raw: true,
      });
      if (pending) {
        await PasswordResetToken.update(
          { status: 'superseded', endedAt: at },
          { where: { id: pending.id }, transaction },
        );
      }
      const row = await PasswordResetToken.create(
        { userId, purpose: 'invitation', ...decision.row, createdAt: at },
        { transaction },
      );
      return {
        at,
        linkId: row.id,
        supersededId: pending?.id ?? null,
        user: { id: user.id, email: user.email, schoolId: user.schoolId },
        school,
        url: decision.url,
      };
    }),
  );

/**
 * Undoes a link whose email could not be sent (review D2), in one transaction (users row first).
 * Purpose-agnostic despite its name: forgot (reset links) and createInvitation (invitation links)
 * both use it. It
 * DELETEs the link `linkId` by primary key; if it was still the live link, the link it superseded
 * (`restoreId`) becomes pending again, exactly as it was before the request. If a newer request has
 * superseded `linkId` meanwhile, only `linkId` is deleted (the newer link stays live).
 * -> { withdrawn: boolean, restored: boolean }
 */
export const withdrawResetLink = ({ userId, linkId, restoreId = null }) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      await lockUser(userId, transaction);
      const link = await PasswordResetToken.findByPk(linkId, {
        attributes: ['id', 'userId', 'status'],
        transaction,
        raw: true,
      });
      if (!link || link.userId !== userId) return { withdrawn: false, restored: false };
      await PasswordResetToken.destroy({ where: { id: link.id }, transaction });
      let restored = false;
      if (link.status === 'pending' && restoreId != null) {
        const [changed] = await PasswordResetToken.update(
          { status: 'pending', endedAt: null },
          { where: { id: restoreId, userId, status: 'superseded' }, transaction },
        );
        restored = changed === 1;
      }
      return { withdrawn: true, restored };
    }),
  );

/**
 * The link with this token hash and its account, without any lock, or null (lookups by token hash
 * are global: the caller checks the account's school, db.md "Rules for services").
 * -> { link: { id, userId, purpose, status, expiresAt }, user: { id, schoolId, email, status,
 *    passwordHash }, roles: [code] } | null
 */
export const findLinkByTokenHash = (tokenHash) =>
  mapped(async () => {
    const link = await PasswordResetToken.findOne({
      where: { tokenHash },
      attributes: ['id', 'userId', 'purpose', 'status', 'expiresAt'],
      raw: true,
    });
    if (!link) return null;
    const user = await User.unscoped().findByPk(link.userId, {
      attributes: USER_ATTRIBUTES,
      raw: true,
    });
    if (!user) return null;
    const roles = await findRoleCodes(user.id);
    return { link, user, roles };
  });

/**
 * Uses one link, in one transaction:
 * 1. lock the users row of `userId`; read the link by primary key and the role codes (plain);
 * 2. await decide({ user, link, roles, at }) -> { refused } | { userChanges, revokeReason?, events }
 *    (passwordLink.service.js; it may compare a password, but writes nothing). `at` comes from
 *    `clock()`, read after the row lock;
 * 3. UPDATE users by primary key, mark the link `used` (`WHERE id = ? AND status = 'pending'`, by
 *    primary key); when `revokeReason` is given (the password was replaced), end every sign-in
 *    made with the old password: revoke every active sign-in session and end the pending two-step
 *    attempt as `superseded` with `attemptEndedEvent` (both found with plain reads, changed by
 *    primary key; review fix 1); INSERT the events.
 * -> { refused } | { at, revokedSessions }
 */
export const consumeLink = ({ userId, linkId, clock, decide }) =>
  mapped(() =>
    transactionWithRetry(async (transaction) => {
      const user = await lockUser(userId, transaction);
      const at = clock();
      const link = user
        ? await PasswordResetToken.findByPk(linkId, {
            attributes: ['id', 'userId', 'purpose', 'status', 'expiresAt'],
            transaction,
            raw: true,
          })
        : null;
      const roles = link ? await findRoleCodes(userId, { transaction }) : [];
      const decision = await decide({
        user: user ?? null,
        link: link && link.userId === userId ? link : null,
        roles,
        at,
      });
      if (decision.refused) return { refused: decision.refused };

      const { userChanges, revokeReason, attemptEndedEvent, events = [] } = decision;
      await User.update(userChanges, { where: { id: userId }, transaction });
      const [used] = await PasswordResetToken.update(
        { status: 'used', endedAt: at },
        { where: { id: link.id, status: 'pending' }, transaction },
      );
      // Cannot happen while every writer follows LOCK ORDER (the link was pending under the lock).
      if (used !== 1) throw new Error('consumeLink: the link was ended by another transaction');
      let revokedSessions = 0;
      if (revokeReason) {
        const sessions = await SignInSession.findAll({
          where: { userId, revokedAt: null, expiresAt: { [Op.gt]: at } },
          attributes: ['id'],
          transaction,
          raw: true,
        });
        if (sessions.length) {
          [revokedSessions] = await SignInSession.update(
            { revokedAt: at, revokeReason },
            { where: { id: sessions.map((s) => s.id), revokedAt: null }, transaction },
          );
        }
        const attempt = await LoginChallenge.findOne({
          where: { userId, status: 'pending' },
          attributes: ['id'],
          transaction,
          raw: true,
        });
        if (attempt) {
          await LoginChallenge.update(
            { status: 'superseded', endedAt: at },
            { where: { id: attempt.id }, transaction },
          );
          if (attemptEndedEvent) await recordAuthEvent(attemptEndedEvent, { transaction });
        }
      }
      for (const event of events) await recordAuthEvent(event, { transaction });
      return { at, revokedSessions };
    }),
  );
