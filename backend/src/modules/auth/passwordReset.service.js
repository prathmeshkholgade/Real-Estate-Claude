import {
  AUTH_EVENTS,
  AUTH_RULES,
  PASSWORD_RESET_REQUEST_REASONS,
  REVOKE_REASONS,
  STAFF_ROLE_CODES,
  USER_STATUSES,
  authMessages,
  formatMessage,
  toIdentifierLookup,
} from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import { logger as appLogger } from '../../utils/logger.js';
import * as authRepository from './auth.repository.js';
import { getSenders } from './auth.senders.js';
import {
  buildSchoolLink,
  newLinkToken,
  setPasswordFromLink,
  wholeSecond,
} from './passwordLink.service.js';
import * as repository from './passwordLink.repository.js';

// Forgot and reset password on a school portal (AUTH-007, AUTH-BR-24..28). The platform portal
// (super admin) comes in AUTH-009.

const [ACTIVE] = USER_STATUSES;
const MINUTE = 60 * 1000;
export const RESET_LINK_PATH = '/reset-password';

const defaultRules = () => ({
  linkTtlMinutes: AUTH_RULES.resetLinkTtlMinutes,
  requestsPerHour: AUTH_RULES.resetRequestsPerHour,
});

const clockOf = ({ now, clock }) => clock ?? (now ? () => now : () => new Date());
const requireSchool = (portal) => {
  if (portal?.kind !== 'school' || !portal.school) throw new AppError('SCHOOL_NOT_FOUND');
  return portal.school;
};

/**
 * POST /api/auth/password/forgot. body = forgotPasswordSchema value { identifier }.
 * -> { body: { message: authMessages.success.forgotPassword } }, ALWAYS (AUTH-BR-24): for an
 * unknown identifier, a disabled, non-staff, password-less or email-less account, the 4th request within an
 * hour (AUTH-BR-26), a sent link and a failed email alike (developer decision D2, 2026-12-02).
 * Each case does the same database work: one account lookup, one transaction with the same
 * statement kinds (passwordLink.repository.js requestResetLink), then one event INSERT.
 * Only an active account with a staff role, a password and an email gets a link (AUTH-BR-25): a new pending
 * link (30 minutes, hash only) replaces the earlier one (`superseded`). The email is sent AFTER
 * the commit (no lock held during a send; a failed commit never emails a dead link). If the send
 * fails, the link is withdrawn (deleted, the earlier link pending again), the failure is logged
 * without personal data and `password_reset_requested` is recorded with reason `email_failed`.
 * Accepted (README AUTH-BR-24 note): only a sent link spends the send time; a real provider must
 * send through a queue so the answer does not wait for it.
 * Events: `password_reset_requested` (no reason when sent; PASSWORD_RESET_REQUEST_REASONS when not;
 * user NULL for an unknown identifier), `password_reset_limited` for the 4th request in an hour.
 */
export const forgotPassword = async ({
  portal,
  body,
  context = {},
  now,
  clock = clockOf({ now }),
  rules = defaultRules(),
  email = getSenders().email,
  logger = appLogger,
}) => {
  const school = requireSchool(portal);
  const account = await authRepository.findAccountForLogin(
    school.id,
    toIdentifierLookup(body.identifier),
  );
  const { token, tokenHash } = newLinkToken();
  const link = buildSchoolLink({ school, path: RESET_LINK_PATH, token });

  const event = (eventType, { userId = null, reason = null } = {}) => ({
    eventType,
    userId,
    reason,
    schoolId: school.id,
    ip: context.ip,
    userAgent: context.userAgent,
  });

  const { outcome, linkId, supersededId } = await repository.requestResetLink({
    userId: account?.id ?? null,
    clock: () => wholeSecond(clock()),
    decide: ({ user, roles, recentResetCount, at }) => {
      if (!user || user.schoolId !== school.id) {
        return { outcome: { event: event(AUTH_EVENTS.PASSWORD_RESET_REQUESTED) } };
      }
      const notSent = (reason) => ({
        outcome: {
          event: event(AUTH_EVENTS.PASSWORD_RESET_REQUESTED, { userId: user.id, reason }),
        },
      });
      if (user.status !== ACTIVE) return notSent(PASSWORD_RESET_REQUEST_REASONS.ACCOUNT_DISABLED);
      if (!roles.some((code) => STAFF_ROLE_CODES.includes(code))) {
        return notSent(PASSWORD_RESET_REQUEST_REASONS.NOT_STAFF);
      }
      if (!user.passwordHash) return notSent(PASSWORD_RESET_REQUEST_REASONS.NO_PASSWORD);
      // A staff member without an email signs in with the staff ID: there is nowhere to send a link.
      if (!user.email) return notSent(PASSWORD_RESET_REQUEST_REASONS.NO_EMAIL);
      if (recentResetCount >= rules.requestsPerHour) {
        return {
          outcome: { event: event(AUTH_EVENTS.PASSWORD_RESET_LIMITED, { userId: user.id }) },
        };
      }
      return {
        link: {
          tokenHash,
          expiresAt: new Date(at.getTime() + rules.linkTtlMinutes * MINUTE),
          requestedIp: String(context.ip ?? '').slice(0, 45),
        },
        outcome: {
          event: event(AUTH_EVENTS.PASSWORD_RESET_REQUESTED, { userId: user.id }),
          userId: user.id,
          to: user.email,
        },
      };
    },
  });

  let recorded = outcome.event;
  if (linkId != null) {
    try {
      await email.send({
        to: outcome.to,
        subject: formatMessage(authMessages.email.resetPasswordSubject, {
          schoolShortName: school.shortName,
        }),
        text: formatMessage(authMessages.email.resetPasswordText, {
          schoolShortName: school.shortName,
          minutes: rules.linkTtlMinutes,
          link,
        }),
      });
    } catch (err) {
      // Nothing personal in the log: no address, no link, not the provider's message.
      logger.error(
        { errName: err?.name ?? 'Error', userId: outcome.userId, schoolId: school.id },
        'Reset email not sent; link withdrawn',
      );
      try {
        await repository.withdrawResetLink({
          userId: outcome.userId,
          linkId,
          restoreId: supersededId,
        });
      } catch (withdrawErr) {
        // The link stays pending but nobody knows its token (it was never sent or stored); it
        // expires in 30 minutes. Still the generic answer (D2).
        logger.error(
          { errName: withdrawErr?.name ?? 'Error', userId: outcome.userId, schoolId: school.id },
          'Reset link could not be withdrawn',
        );
      }
      recorded = event(AUTH_EVENTS.PASSWORD_RESET_REQUESTED, {
        userId: outcome.userId,
        reason: PASSWORD_RESET_REQUEST_REASONS.EMAIL_FAILED,
      });
    }
  }
  await authRepository.recordAuthEvent(recorded);
  return { body: { message: authMessages.success.forgotPassword } };
};

/**
 * POST /api/auth/password/reset. body = resetPasswordSchema value { token, password,
 * confirmPassword }. Through setPasswordFromLink (purpose reset): sets the password, unlocks the
 * account (failed_login_count 0, locked_until NULL, AUTH-BR-09), revokes every sign-in session
 * (reason password_reset, AUTH-BR-22/27; their access tokens stop at once through `sid`) and
 * records `password_reset_completed`. No auto-login.
 * -> { body: { message: authMessages.success.passwordReset } }
 * Errors: 400 LINK_INVALID; 422 fields.password = [authMessages.password.sameAsCurrent].
 */
export const resetPassword = async ({
  portal,
  body,
  context = {},
  now,
  clock,
  hash,
  isCurrent,
}) => {
  requireSchool(portal);
  await setPasswordFromLink({
    portal,
    token: body.token,
    password: body.password,
    purpose: 'reset',
    eventType: AUTH_EVENTS.PASSWORD_RESET_COMPLETED,
    revokeReason: REVOKE_REASONS.PASSWORD_RESET,
    userChanges: { failedLoginCount: 0, lockedUntil: null },
    context,
    clock: clockOf({ now, clock }),
    ...(hash ? { hash } : {}),
    ...(isCurrent ? { isCurrent } : {}),
  });
  return { body: { message: authMessages.success.passwordReset } };
};
