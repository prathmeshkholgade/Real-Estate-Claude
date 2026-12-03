import crypto from 'node:crypto';
import { AUTH_EVENTS, authMessages, formatMessage, toIdentifierLookup } from '@real-estate/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { passwordStampOf } from '../../utils/passwordStamp.js';
import { formatClockTime } from '../../utils/time.js';
import * as repository from './auth.repository.js';
import { PLATFORM_TIME_ZONE } from './portal.constants.js';
import { mayUsePortal } from './portal.scope.js';

// The ONE place that checks a password at login (AUTH-002 acceptance criterion 1). Every password
// login calls verifyCredentials (auth.service.js login): a school portal, and the platform portal
// (AUTH-009: portal.kind 'platform', lookup on school_key 0 so only super admins are found, events
// with school_id NULL, unlock time in PLATFORM_TIME_ZONE). The lockout (AUTH-003) lives inside it.
//
// It only answers "is this the right password for an account found on this portal?". What happens
// next (disabled, not staff, no mobile, two-step, sign in) is decided by the caller, and only after
// this has succeeded (AUTH-BR-05, 06, 13).

// Compared against when the account is unknown or has no password yet, so the response time does
// not reveal whether an account exists (AUTH-BR-04). Started at load so the first request is not
// slower; same cost factor as real hashes (utils/password.js).
const dummyHashPromise = hashPassword(crypto.randomBytes(32).toString('hex'));

// The lockout settings (AUTH-BR-08): env values, never code constants. Tests pass others.
const envLockSettings = () => ({
  threshold: env.AUTH_LOCK_THRESHOLD,
  lockMinutes: env.AUTH_LOCK_MINUTES,
});

// 401 INVALID_CREDENTIALS with the values of the alert's second line (README "Error codes").
export const invalidCredentialsError = (lockSettings = envLockSettings()) =>
  new AppError('INVALID_CREDENTIALS', {
    details: { threshold: lockSettings.threshold, lockMinutes: lockSettings.lockMinutes },
  });

/**
 * 423 ACCOUNT_LOCKED (README "Error codes"): the message is the shared alerts.lockedText, filled;
 * details = { unlockAt (ISO UTC), unlockTime (in the school's time zone, "10:45 AM"), lockMinutes,
 * threshold }. On the platform portal (no school) the time is shown in Asia/Kolkata
 * (PLATFORM_TIME_ZONE, developer 2026-12-02, AUTH-009).
 */
export const accountLockedError = ({ lockedUntil, timeZone, lockSettings = envLockSettings() }) => {
  const unlockTime = formatClockTime(lockedUntil, timeZone, { roundUp: true });
  return new AppError('ACCOUNT_LOCKED', {
    message: formatMessage(authMessages.alerts.lockedText, {
      count: lockSettings.threshold,
      time: unlockTime,
    }),
    details: {
      unlockAt: new Date(lockedUntil).toISOString(),
      unlockTime,
      lockMinutes: lockSettings.lockMinutes,
      threshold: lockSettings.threshold,
    },
  });
};

// The school key of the lookup, the school of the events and the time zone of the unlock time,
// from the portal (DEC-002).
const portalScope = (portal) => {
  if (portal?.kind === 'school' && portal.school) {
    return {
      kind: 'school',
      schoolKey: portal.school.id,
      eventSchoolId: portal.school.id,
      timeZone: portal.school.timeZone,
    };
  }
  if (portal?.kind === 'platform') {
    return { kind: 'platform', schoolKey: 0, eventSchoolId: null, timeZone: PLATFORM_TIME_ZONE };
  }
  throw new TypeError('verifyCredentials: needs a school or platform portal');
};

const isLocked = (lockedUntil, now) =>
  lockedUntil != null && new Date(lockedUntil).getTime() > now.getTime();

// The lock end: now + lockMinutes, rounded UP to a whole second, because users.locked_until is a
// DATETIME without fractions (MySQL would round it), so the stored value equals details.unlockAt.
const lockEnd = (now, lockMinutes) =>
  new Date(Math.ceil((now.getTime() + lockMinutes * 60_000) / 1000) * 1000);

// Decisions that repository.updateLockState applies to the account row it has just locked
// (SELECT ... FOR UPDATE). Pure: (row | null) -> { changes?, events, outcome }; outcome is
// { lockedUntil } or { gone: true }. `clock()` is read here, after bcrypt and the row lock, so the
// lock end is not short and an expired lock is never reported (review fix 4).
// A row that is locked by now (a parallel request locked it after our lookup) changes nothing and
// answers 423, like any attempt during the lock (AUTH-BR-10). No row (an unknown identifier, or an
// account deleted after the lookup): only `login_failed` without an account, then 401.
const refusedLocked = (row, event) => ({
  events: [event(AUTH_EVENTS.LOGIN_REFUSED_LOCKED)],
  outcome: { lockedUntil: row.lockedUntil },
});
const noAccount = (event) => ({
  events: [event(AUTH_EVENTS.LOGIN_FAILED, { userId: null })],
  outcome: { gone: true },
});

const onWrongPassword =
  ({ clock, lockSettings, event }) =>
  (row) => {
    if (!row) return noAccount(event);
    const now = clock();
    if (isLocked(row.lockedUntil, now)) return refusedLocked(row, event);
    const count = row.failedLoginCount + 1;
    if (count >= lockSettings.threshold) {
      // db.md users.failed_login_count: on the threshold, set locked_until and reset the count to 0.
      const lockedUntil = lockEnd(now, lockSettings.lockMinutes);
      return {
        changes: { failedLoginCount: 0, lockedUntil },
        events: [event(AUTH_EVENTS.LOGIN_FAILED), event(AUTH_EVENTS.ACCOUNT_LOCKED)],
        outcome: { lockedUntil },
      };
    }
    // An expired lock is cleared together with the new count.
    return {
      changes: { failedLoginCount: count, lockedUntil: null },
      events: [event(AUTH_EVENTS.LOGIN_FAILED)],
      outcome: { lockedUntil: null },
    };
  };

const onRightPassword =
  ({ clock, event }) =>
  (row) => {
    if (!row) return noAccount(event);
    if (isLocked(row.lockedUntil, clock())) return refusedLocked(row, event);
    // AUTH-BR-09: a correct login resets the count and clears an expired lock; nothing is written
    // when there is nothing to reset.
    const dirty = row.failedLoginCount !== 0 || row.lockedUntil != null;
    return {
      changes: dirty ? { failedLoginCount: 0, lockedUntil: null } : undefined,
      events: [],
      outcome: { lockedUntil: null },
    };
  };

/**
 * Whether `password` is the account's current password (`passwordHash`, bcrypt); false when the
 * account has no password yet. Not a login: no lockout, no event. Used by the password-setting step
 * (passwordLink.service.js, AUTH-BR-27 "must differ from the current one"), so every password
 * comparison stays in this file (AUTH-TC-148).
 */
export const isCurrentPassword = async (password, passwordHash) =>
  Boolean(passwordHash) && verifyPassword(password, passwordHash);

/**
 * verifyCredentials({ portal, identifier, password, context: { ip, userAgent }, now?, clock?,
 *                     lockSettings? })
 * -> the account (without its password hash and lockout counters):
 *    { id, schoolId, fullName, email, staffId, mobile, status, roles: [code], ... }
 * Throws 401 INVALID_CREDENTIALS, the same error and message for: unknown identifier, wrong
 * password, an account without a password yet (invitation pending, AUTH-BR-38), an account of
 * another school or a super admin on a school portal (both simply not found there), an account
 * deleted during the attempt. Each failure records `login_failed` (with the account when one was
 * found). `identifier` is the value normalized by loginSchema; it is never stored or logged.
 *
 * Lockout (AUTH-003, AUTH-BR-08..10), here so it covers every password login:
 * - a locked account (locked_until > now) gets 423 ACCOUNT_LOCKED before bcrypt, even with the
 *   right password; `login_refused_locked` is recorded and the lock does not move;
 * - a wrong password of a found account adds 1 to failed_login_count; the threshold-th one sets
 *   locked_until = now + lockMinutes (count back to 0), records `login_failed` + `account_locked`
 *   and answers 423;
 * - the right password resets the count. An unknown identifier changes no account, but runs the
 *   same transaction (userId null), so its timing matches a known account's (AUTH-BR-04).
 * The counters are written by repository.updateLockState in one transaction that locks the users
 * row first (LOCK ORDER in auth.repository.js), so parallel attempts are counted one by one.
 * Time: `now` (a fixed Date) or `clock` (a function) for tests; by default every read is a fresh
 * `new Date()`. `lockSettings` ({ threshold, lockMinutes }) defaults to env. Wrong two-step codes
 * never come here (AUTH-BR-11).
 */
export const verifyCredentials = async ({
  portal,
  identifier,
  password,
  context = {},
  now,
  clock = now ? () => now : () => new Date(),
  lockSettings = envLockSettings(),
}) => {
  const { kind, schoolKey, eventSchoolId, timeZone } = portalScope(portal);
  const account = await repository.findAccountForLogin(schoolKey, toIdentifierLookup(identifier));

  const event = (eventType, { userId = account?.id ?? null } = {}) => ({
    eventType,
    userId,
    schoolId: eventSchoolId,
    ip: context.ip,
    userAgent: context.userAgent,
  });
  const lockedError = (lockedUntil) => accountLockedError({ lockedUntil, timeZone, lockSettings });

  // AUTH-BR-10: during the lock nothing is compared or counted. Skipping bcrypt reveals nothing
  // more than the 423 itself does (only a found account can be locked; accepted risk, README
  // AUTH-BR-04 note).
  if (account && isLocked(account.lockedUntil, clock())) {
    await repository.recordAuthEvent(event(AUTH_EVENTS.LOGIN_REFUSED_LOCKED));
    throw lockedError(account.lockedUntil);
  }

  const hash = account?.passwordHash ?? (await dummyHashPromise);
  const passwordMatches = await verifyPassword(password, hash);

  // A wrong password: counted (and locked at the threshold) in one transaction.
  const refuseAsWrongPassword = async (userId) => {
    const outcome = await repository.updateLockState(
      userId,
      onWrongPassword({ clock, lockSettings, event }),
    );
    if (outcome.lockedUntil) throw lockedError(outcome.lockedUntil);
    throw invalidCredentialsError(lockSettings);
  };

  if (!account || !account.passwordHash || !passwordMatches) {
    // Unknown identifier: the same transaction without an account (AUTH-BR-04, AUTH-TC-176/179).
    // Assumed: an account without a password yet counts like any wrong password.
    return refuseAsWrongPassword(account?.id ?? null);
  }

  // Platform portal (AUTH-009 review fix 3): only super_admin may sign in there (AUTH-BR-05). A
  // platform account without it (active or disabled) is answered exactly like a wrong password and
  // COUNTED as one (assumed), before any reset of the lockout state and before the disabled check,
  // so the platform reveals nothing about it and the right password never unlocks it. Roles are
  // read here, after bcrypt (as below for every account); a role removed after this read is caught
  // again by the two-step, which re-reads the roles under the users-row lock.
  const platformRoles = kind === 'platform' ? await repository.findRoleCodes(account.id) : null;
  if (platformRoles && !mayUsePortal({ kind }, platformRoles)) {
    return refuseAsWrongPassword(account.id);
  }

  // Right password. Nothing to reset (count 0, no lock in the lookup): no transaction (review
  // fix 6). Accepted tiny race: if `threshold` parallel wrong passwords commit a lock between our
  // lookup and now, this one attempt still signs in; with something to reset, the transaction
  // re-checks the lock under the row lock and answers 423.
  if (account.failedLoginCount !== 0 || account.lockedUntil != null) {
    const outcome = await repository.updateLockState(account.id, onRightPassword({ clock, event }));
    if (outcome.gone) throw invalidCredentialsError(lockSettings);
    if (outcome.lockedUntil) throw lockedError(outcome.lockedUntil);
  }

  // Roles only now, after the right password: before bcrypt a known and an unknown identifier
  // cost the same single lookup (AUTH-BR-04, AUTH-TC-146).
  const roles = platformRoles ?? (await repository.findRoleCodes(account.id));
  const { passwordHash: _hash, failedLoginCount: _count, lockedUntil: _lock, ...user } = account;
  // passwordStamp: what writeSignIn compares with the locked row (AUTH-007 review fix 1).
  return { ...user, roles, passwordStamp: passwordStampOf(account) };
};
