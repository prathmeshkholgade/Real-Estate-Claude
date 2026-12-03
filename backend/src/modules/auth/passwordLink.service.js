import crypto from 'node:crypto';
import {
  AUTH_EVENTS,
  STAFF_ROLE_CODES,
  TWO_STEP_END_REASONS,
  USER_STATUSES,
  authMessages,
} from '@real-estate/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { hashToken } from '../../utils/jwt.js';
import { hashPassword } from '../../utils/password.js';
import { isCurrentPassword } from './credentials.service.js';
import * as repository from './passwordLink.repository.js';

// The emailed single-use links (password_reset_tokens), shared by the password reset (AUTH-007)
// and the invitation acceptance (AUTH-008). Nothing here knows about the forgot/reset endpoints.
//
// A link token is 32 random bytes as 64 lower-case hex characters (resetPasswordSchema,
// acceptInvitationSchema); only its SHA-256 is stored (hashToken). The link is built from the
// school's slug and APP_BASE_DOMAIN, never from the request host (portal.middleware.js).

const [ACTIVE] = USER_STATUSES;
const SECOND = 1000;

export const wholeSecond = (date) => new Date(Math.floor(date.getTime() / SECOND) * SECOND);

// A new link token and the hash that is stored. -> { token, tokenHash }
export const newLinkToken = () => {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, tokenHash: hashToken(token) };
};

/**
 * The link a person opens: <scheme>://<slug>.<APP_BASE_DOMAIN>[:APP_PUBLIC_PORT]/<path>?token=…
 * (developer decision D1, 2026-12-02): https in production, http elsewhere; the port only when
 * APP_PUBLIC_PORT is set. The host never comes from the request.
 */
export const buildSchoolLink = ({
  school,
  path,
  token,
  baseDomain = env.APP_BASE_DOMAIN,
  isProduction = env.isProduction,
  port = env.APP_PUBLIC_PORT,
}) => {
  const url = new URL(`${isProduction ? 'https' : 'http'}://${school.slug}.${baseDomain}`);
  if (port != null) url.port = String(port);
  url.pathname = path;
  url.searchParams.set('token', token);
  return url.toString();
};

export const linkInvalidError = () => new AppError('LINK_INVALID');
export const sameAsCurrentError = () =>
  new AppError('VALIDATION_ERROR', { fields: { password: [authMessages.password.sameAsCurrent] } });

const isActiveStaff = (user, roles) =>
  user.status === ACTIVE && roles.some((code) => STAFF_ROLE_CODES.includes(code));

// Why a link cannot be used now, or null. The same LINK_INVALID for every reason (README).
// `firstPassword` (the invitation, AUTH-008): an account that already has a password is refused.
const refusal = ({ link, user, purpose, schoolId, at, roles, firstPassword = false }) => {
  if (!link || !user) return 'unknown';
  if (link.purpose !== purpose) return 'purpose';
  if (user.schoolId !== schoolId) return 'other_school';
  if (link.status !== 'pending') return 'ended';
  if (at.getTime() >= new Date(link.expiresAt).getTime()) return 'expired';
  if (roles && !isActiveStaff(user, roles)) return 'account';
  if (firstPassword && user.passwordHash) return 'has_password';
  return null;
};

/**
 * THE password-setting step (AUTH-007 reset, AUTH-008 invitation):
 *   setPasswordFromLink({ portal, token, password, purpose, eventType, revokeReason?,
 *                         userChanges?, firstPassword?, context?, now?, clock?, hash?, isCurrent? })
 * 1. finds the link by the hash of `token` (lock-free) and checks it is of `purpose`, of an
 *    account of the portal's school, pending and not expired, and that the account is active with
 *    a staff role, and with `firstPassword` (the invitation, AUTH-008) that the account has no
 *    password yet; anything else -> 400 LINK_INVALID (nothing written). These checks come BEFORE
 *    any password comparison, so the 422 below is never an answer about an unusable link (review
 *    fix 2);
 * 2. when the account already has a password, the new one must differ from it -> 422
 *    VALIDATION_ERROR fields.password = [authMessages.password.sameAsCurrent] (nothing written).
 *    Not limited per link (no column or event type to count it without a migration): only someone
 *    holding a live link (the account's email) can ask, and the link still expires (a reset link
 *    after 30 minutes, an invitation after 72 hours; an invitation never reaches this check,
 *    `firstPassword` refuses an account with a password);
 * 3. hashes the new password (slow, so before any lock);
 * 4. ONE transaction (users row locked first): checks again on the locked rows (link still
 *    pending and unexpired, account active with a staff role; the same-password check again if the
 *    password changed meanwhile), then saves password_hash and password_changed_at (+ userChanges),
 *    marks the link `used`, and with `revokeReason` (the password was replaced) revokes every
 *    active sign-in session and ends the pending two-step attempt (`two_step_attempt_ended`, reason
 *    superseded), then records `eventType`. Two requests with one link: the second finds it used -> LINK_INVALID.
 * Never signs anyone in. -> { userId, at, revokedSessions }
 * `password` is the value checked by the shared schema (AUTH-BR-07). `now` / `clock` for tests.
 */
export const setPasswordFromLink = async ({
  portal,
  token,
  password,
  purpose,
  eventType,
  revokeReason = null,
  userChanges = {},
  firstPassword = false,
  context = {},
  now,
  clock = now ? () => now : () => new Date(),
  hash = hashPassword,
  isCurrent = isCurrentPassword,
}) => {
  if (portal?.kind !== 'school' || !portal.school) throw new AppError('SCHOOL_NOT_FOUND');
  const schoolId = portal.school.id;
  const found = await repository.findLinkByTokenHash(hashToken(token));
  // roles from the lock-free read: the account must already be usable here (review fix 2).
  const roles = found?.roles ?? [];
  if (refusal({ ...found, roles, purpose, schoolId, firstPassword, at: wholeSecond(clock()) })) {
    throw linkInvalidError();
  }

  const currentHash = found.user.passwordHash;
  if (currentHash && (await isCurrent(password, currentHash))) throw sameAsCurrentError();
  const passwordHash = await hash(password);

  const result = await repository.consumeLink({
    userId: found.user.id,
    linkId: found.link.id,
    clock: () => wholeSecond(clock()),
    decide: async ({ user, link, roles, at }) => {
      const why = refusal({ link, user, purpose, schoolId, at, roles, firstPassword });
      if (why) return { refused: 'link' };
      if (
        user.passwordHash &&
        user.passwordHash !== currentHash &&
        (await isCurrent(password, user.passwordHash))
      ) {
        return { refused: 'same' };
      }
      const event = (type, reason = null) => ({
        eventType: type,
        reason,
        userId: user.id,
        schoolId,
        ip: context.ip,
        userAgent: context.userAgent,
      });
      return {
        userChanges: { ...userChanges, passwordHash, passwordChangedAt: at },
        revokeReason,
        attemptEndedEvent: event(
          AUTH_EVENTS.TWO_STEP_ATTEMPT_ENDED,
          TWO_STEP_END_REASONS.SUPERSEDED,
        ),
        events: [event(eventType)],
      };
    },
  });
  if (result.refused === 'same') throw sameAsCurrentError();
  if (result.refused) throw linkInvalidError();
  return { userId: found.user.id, at: result.at, revokedSessions: result.revokedSessions };
};
