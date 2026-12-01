import crypto from 'node:crypto';
import { toIdentifierLookup } from '@real-estate/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import * as repository from './auth.repository.js';

// The ONE place that checks a password at login (AUTH-002 acceptance criterion 1). Every password
// login calls verifyCredentials: the school portal now (auth.service.js login), the platform
// portal in AUTH-009 (same call with portal.kind 'platform': lookup on school_key 0, events with
// school_id NULL). AUTH-003 adds the lockout inside it (marked below), so no caller changes.
//
// It only answers "is this the right password for an account found on this portal?". What happens
// next (disabled, not staff, no mobile, two-step, sign in) is decided by the caller, and only after
// this has succeeded (AUTH-BR-05, 06, 13).

// Compared against when the account is unknown or has no password yet, so the response time does
// not reveal whether an account exists (AUTH-BR-04). Started at load so the first request is not
// slower; same cost factor as real hashes (utils/password.js).
const dummyHashPromise = hashPassword(crypto.randomBytes(32).toString('hex'));

// 401 INVALID_CREDENTIALS with the values of the alert's second line (README "Error codes").
export const invalidCredentialsError = () =>
  new AppError('INVALID_CREDENTIALS', {
    details: { threshold: env.AUTH_LOCK_THRESHOLD, lockMinutes: env.AUTH_LOCK_MINUTES },
  });

// The school key of the lookup and the school of the events, from the portal (DEC-002).
const portalScope = (portal) => {
  if (portal?.kind === 'school' && portal.school) {
    return { schoolKey: portal.school.id, eventSchoolId: portal.school.id };
  }
  if (portal?.kind === 'platform') return { schoolKey: 0, eventSchoolId: null };
  throw new TypeError('verifyCredentials: needs a school or platform portal');
};

/**
 * verifyCredentials({ portal, identifier, password, context: { ip, userAgent } })
 * -> the account (without its password hash):
 *    { id, schoolId, fullName, email, staffId, mobile, status, roles: [code], ... }
 * Throws 401 INVALID_CREDENTIALS, the same error and message for: unknown identifier, wrong
 * password, an account without a password yet (invitation pending, AUTH-BR-38), an account of
 * another school or a super admin on a school portal (both simply not found there). Each failure
 * records `login_failed` (with the account when one was found). `identifier` is the value
 * normalized by loginSchema; it is never stored or logged.
 */
export const verifyCredentials = async ({ portal, identifier, password, context = {} }) => {
  const { schoolKey, eventSchoolId } = portalScope(portal);
  const account = await repository.findAccountForLogin(schoolKey, toIdentifierLookup(identifier));

  // AUTH-003 slots in here: if the account is locked, record `login_refused_locked` and throw
  // 423 ACCOUNT_LOCKED before the password is compared (AUTH-BR-10).

  const hash = account?.passwordHash ?? (await dummyHashPromise);
  const passwordMatches = await verifyPassword(password, hash);

  if (!account || !account.passwordHash || !passwordMatches) {
    // AUTH-003 slots in here: count the wrong password of a found account and lock it at the
    // threshold (AUTH-BR-08); a correct password resets the count (AUTH-BR-09, below).
    await repository.recordAuthEvent({
      eventType: 'login_failed',
      userId: account?.id ?? null,
      schoolId: eventSchoolId,
      ip: context.ip,
      userAgent: context.userAgent,
    });
    throw invalidCredentialsError();
  }

  // Roles only now, after the right password: before bcrypt a known and an unknown identifier
  // cost the same single lookup (AUTH-BR-04, AUTH-TC-146).
  const roles = await repository.findRoleCodes(account.id);
  const { passwordHash: _hash, ...user } = account;
  return { ...user, roles };
};
