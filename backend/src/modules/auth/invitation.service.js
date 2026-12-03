import {
  AUTH_EVENTS,
  AUTH_RULES,
  SCHOOL_STATUSES,
  STAFF_ROLE_CODES,
  USER_STATUSES,
  authMessages,
  formatMessage,
} from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import { logger as appLogger } from '../../utils/logger.js';
import { recordAuthEvent } from './auth.repository.js';
import { getSenders } from './auth.senders.js';
import {
  buildSchoolLink,
  newLinkToken,
  setPasswordFromLink,
  wholeSecond,
} from './passwordLink.service.js';
import * as repository from './passwordLink.repository.js';

// The invitation of a new staff account (AUTH-008, AUTH-BR-38): its own flow, never the forgot or
// reset endpoints. createInvitation has no public route: the later staff-management module calls
// it (after its own permission check, db.md "Rules for services": the sender may create accounts,
// `users.create`). Tests call it directly.

const HOUR_MS = 60 * 60 * 1000;
const [ACTIVE_USER] = USER_STATUSES;
const [ACTIVE_SCHOOL] = SCHOOL_STATUSES;
export const INVITATION_LINK_PATH = '/accept-invitation'; // assumed: the screen is pending Figma

const clockOf = ({ now, clock }) => clock ?? (now ? () => now : () => new Date());
const isId = (value) => Number.isInteger(value) && value > 0;

/**
 * createInvitation({ userId, requestedByUserId, context?, now?, clock?, ttlHours?, email?, logger? })
 *   -> { linkId, link, expiresAt }
 * One transaction (passwordLink.repository.js createInvitationLink, users row of `userId` locked
 * first): a new pending link of purpose `invitation`, valid `ttlHours` (AUTH_RULES
 * .invitationLinkTtlHours = 72), only the SHA-256 of its token stored, `requested_by_user_id` =
 * the inviter, `requested_ip` = context.ip; the account's earlier live link (any purpose) becomes
 * `superseded`. The link is `<scheme>://<slug>.<APP_BASE_DOMAIN>[:port]/accept-invitation?token=…`
 * (buildSchoolLink, the invited account's school).
 * After the commit: the email (authMessages.email.invitationSubject / invitationText) through the
 * email sender (log-only outside production), then the event `invitation_sent` (user = the invited
 * account, school = its school, db.md "Rules for services").
 * Errors (internal: no public route; lead decision 2026-12-02, review fix 1). Every refusal comes
 * from decide(), on the locked row, BEFORE any write, supersede or send:
 * - 409 CONFLICT: the account already has a password (its live reset link stays pending).
 * - 404 NOT_FOUND: an unknown account, one without a school (a platform account) or without an
 *   email address, not active, without a staff role (parents and students: developer decision
 *   2026-12-02), or of an inactive school; an inviter of another school or an unknown inviter
 *   (trigger trg_password_reset_tokens_same_school, mapped by mapAuthDbError; a super admin
 *   inviter is allowed). Nothing is written.
 * - 500 INTERNAL_ERROR when the email cannot be sent: the link is withdrawn (deleted, the
 *   superseded one pending again, as AUTH-007), the failure is logged without personal data, no
 *   event is recorded (assumed: unlike forgot, the inviter must learn it failed).
 * - TypeError for ids that are not positive integers (a programming error).
 * A failing `invitation_sent` INSERT after a delivered email is logged, never a 500 (review fix 3):
 * the invitation is live and was sent. The inviter is kept on the link (`requested_by_user_id`);
 * auth_events has no column for it (review fix 4). The acceptance still checks the account again
 * (it may change after the invitation).
 */
export const createInvitation = async ({
  userId,
  requestedByUserId,
  context = {},
  now,
  clock = clockOf({ now }),
  ttlHours = AUTH_RULES.invitationLinkTtlHours,
  email = getSenders().email,
  logger = appLogger,
}) => {
  if (!isId(userId) || !isId(requestedByUserId)) {
    throw new TypeError('createInvitation: userId and requestedByUserId must be positive integers');
  }
  const { token, tokenHash } = newLinkToken();
  const created = await repository.createInvitationLink({
    userId,
    clock: () => wholeSecond(clock()),
    decide: ({ user, school, roles, at }) => {
      if (
        !user ||
        !school ||
        school.status !== ACTIVE_SCHOOL ||
        !user.email ||
        user.status !== ACTIVE_USER ||
        !roles.some((code) => STAFF_ROLE_CODES.includes(code))
      ) {
        return { refused: 'not_found' };
      }
      if (user.passwordHash) return { refused: 'has_password' };
      return {
        row: {
          tokenHash,
          expiresAt: new Date(at.getTime() + ttlHours * HOUR_MS),
          requestedIp: String(context.ip ?? '').slice(0, 45),
          requestedByUserId,
        },
        url: buildSchoolLink({ school, path: INVITATION_LINK_PATH, token }),
      };
    },
  });
  if (created.refused === 'has_password') throw new AppError('CONFLICT');
  if (created.refused) throw new AppError('NOT_FOUND');
  const { at, linkId, supersededId, user, school, url } = created;

  try {
    await email.send({
      to: user.email,
      subject: formatMessage(authMessages.email.invitationSubject, {
        schoolShortName: school.shortName,
      }),
      text: formatMessage(authMessages.email.invitationText, {
        schoolShortName: school.shortName,
        hours: ttlHours,
        link: url,
      }),
    });
  } catch (err) {
    // Nothing personal in the log: no address, no link, not the provider's message.
    logger.error(
      { errName: err?.name ?? 'Error', userId: user.id, schoolId: school.id },
      'Invitation email not sent; link withdrawn',
    );
    try {
      await repository.withdrawResetLink({ userId: user.id, linkId, restoreId: supersededId });
    } catch (withdrawErr) {
      // The link stays pending but nobody knows its token (never sent, never stored).
      logger.error(
        { errName: withdrawErr?.name ?? 'Error', userId: user.id, schoolId: school.id },
        'Invitation link could not be withdrawn',
      );
    }
    throw new AppError('INTERNAL_ERROR');
  }

  try {
    await recordAuthEvent({
      eventType: AUTH_EVENTS.INVITATION_SENT,
      userId: user.id,
      schoolId: school.id,
      reason: null,
      ip: context.ip,
      userAgent: context.userAgent,
    });
  } catch (err) {
    // The email is out and the link is live: never turn that into a 500 (review fix 3).
    logger.error(
      { errName: err?.name ?? 'Error', userId: user.id, schoolId: school.id },
      'Invitation sent; invitation_sent event not recorded',
    );
  }
  return { linkId, link: url, expiresAt: new Date(at.getTime() + ttlHours * HOUR_MS) };
};

/**
 * POST /api/auth/invitation/accept. body = acceptInvitationSchema value { token, password,
 * confirmPassword }. Through setPasswordFromLink (purpose invitation, firstPassword): sets the
 * first password of an active account with a staff role that has no password yet (developer
 * decision 2026-12-02: parent and student invitations are refused until their modules define a
 * flow), clears the lockout counters (assumed, as a reset: a password-less account can be locked
 * by wrong tries, AUTH-003), ends the link (`used`) and records `invitation_accepted`. No session
 * is revoked: a password-less account has none today. If staff management ever clears a password
 * to re-invite, it must revoke the sessions itself (or pass revokeReason here). No auto-login.
 * -> { body: { message: authMessages.success.passwordSet } }
 * Errors: 400 LINK_INVALID (unknown, used, superseded, expired, other-school or reset-purpose
 * link; an account that has a password, is disabled or has no staff role); 404 SCHOOL_NOT_FOUND.
 */
export const acceptInvitation = async ({
  portal,
  body,
  context = {},
  now,
  clock,
  hash,
  isCurrent,
}) => {
  if (portal?.kind !== 'school' || !portal.school) throw new AppError('SCHOOL_NOT_FOUND');
  await setPasswordFromLink({
    portal,
    token: body.token,
    password: body.password,
    purpose: 'invitation',
    eventType: AUTH_EVENTS.INVITATION_ACCEPTED,
    firstPassword: true,
    userChanges: { failedLoginCount: 0, lockedUntil: null },
    context,
    clock: clockOf({ now, clock }),
    ...(hash ? { hash } : {}),
    ...(isCurrent ? { isCurrent } : {}),
  });
  return { body: { message: authMessages.success.passwordSet } };
};
