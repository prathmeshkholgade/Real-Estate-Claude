import crypto from 'node:crypto';
import {
  AUTH_EVENTS,
  AUTH_RULES,
  TWO_STEP_END_REASONS,
  USER_STATUSES,
  authMessages,
  formatMessage,
} from '@real-estate/shared';
import { AppError } from '../../utils/AppError.js';
import { hashToken, hashTwoStepCode } from '../../utils/jwt.js';
import * as authRepository from './auth.repository.js';
import { getSenders } from './auth.senders.js';
import { invalidCredentialsError } from './credentials.service.js';
import { belongsToPortal, mayPassTwoStep, signInScopeOf } from './portal.scope.js';
import { assertAccessToken, maskMobile, prepareSignIn } from './signIn.service.js';
import * as repository from './twoStep.repository.js';

// Two-step verification of admin roles on a school portal (AUTH-004, AUTH-BR-11..18) and of the
// super admin on the platform portal (AUTH-009; school null, events with school_id NULL):
// startTwoStep (after the right password), verifyTwoStep, resendTwoStep. An attempt is only usable
// on the portal of its account (a super admin's never on a school host, a school's never on the
// platform host).
//
// One attempt = one login_challenges row. Only hashes are stored: the challenge token (sent to
// the browser) as SHA-256, the code as an HMAC with TWO_STEP_CODE_SECRET (hashTwoStepCode). The
// row holds only the LATEST code's hash, so a resend makes every older code fail by construction.
// The code is sent only through the SMS sender (log-only outside production, AUTH-BR-18).
//
// Every write runs in ONE repository transaction that locks the account's users row first (LOCK
// ORDER, twoStep.repository.js). The decision is taken on the locked rows (attempt, account, its
// roles as they are now) and everything it needs (tokens, permissions) is prepared before anything
// is written. The SMS is sent and the sign-in rows are written inside that same transaction, so a
// failing SMS or sign-in leaves the attempt exactly as it was (review fixes 3 and 5).
// Wrong codes are counted on the attempt only, never on the password lock (AUTH-BR-11).
//
// Time: `clock` (a function) or `now` for tests; every time is cut to a whole second because the
// DATETIME columns hold whole seconds (docs/execution/wiki/gotchas.md), so what the API answers
// equals what is stored. `rules` defaults to AUTH_RULES (tests pass others).

const [ACTIVE] = USER_STATUSES;
const SECOND = 1000;
const MINUTE = 60 * SECOND;

const wholeSecond = (date) => new Date(Math.floor(date.getTime() / SECOND) * SECOND);
const plus = (date, ms) => new Date(date.getTime() + ms);
const iso = (date) => new Date(date).toISOString();
const ms = (date) => new Date(date).getTime();

// The rules (AUTH_RULES in shared). The database holds hard limits too: CHECKs
// chk_login_challenges_wrong_codes (wrong_code_count <= 3) and chk_login_challenges_resends
// (resend_count <= 5). Raising maxWrongCodes or maxResends above them needs a migration first;
// lower values (as the unit tests inject) are fine.
const defaultRules = () => ({
  codeLength: AUTH_RULES.twoStepCodeLength,
  codeTtlSeconds: AUTH_RULES.twoStepCodeTtlSeconds,
  resendWaitSeconds: AUTH_RULES.twoStepResendWaitSeconds,
  maxResends: AUTH_RULES.twoStepMaxResends,
  maxWrongCodes: AUTH_RULES.twoStepMaxWrongCodes,
  attemptTtlMinutes: AUTH_RULES.twoStepAttemptTtlMinutes,
});

// Developer decision (2026-12-02): an account locked by wrong passwords AFTER its password step can
// still finish the two-step with the right code (the lock guards the password, which was already
// right). To change that rule, flip this one value (AUTH-TC-231 pins the current behaviour).
const LOCK_ENDS_TWO_STEP = false;

const clockOf = ({ now, clock }) => clock ?? (now ? () => now : () => new Date());

// A uniformly random 6-digit code ("000000".."999999") from the CSPRNG.
export const generateTwoStepCode = (length = AUTH_RULES.twoStepCodeLength) =>
  String(crypto.randomInt(0, 10 ** length)).padStart(length, '0');

// A random challenge token: 32 bytes as 64 lower-case hex characters (twoStepVerifySchema).
const newChallengeToken = () => crypto.randomBytes(32).toString('hex');

// Compares the HMAC of the typed code with the stored one in constant time.
export const codeMatches = (code, storedHash) => {
  const typed = Buffer.from(hashTwoStepCode(code), 'hex');
  const stored = Buffer.from(String(storedHash ?? ''), 'hex');
  return typed.length === stored.length && crypto.timingSafeEqual(typed, stored);
};

// The SMS names the school; the super admin's (no school) uses the platform text.
const smsText = (code, school, rules) => {
  const minutes = Math.round(rules.codeTtlSeconds / 60);
  if (!school) return formatMessage(authMessages.sms.twoStepCodePlatform, { code, minutes });
  return formatMessage(authMessages.sms.twoStepCode, {
    code,
    schoolShortName: school.shortName,
    minutes,
  });
};

// The errors of the contract (README "Error codes"), with the filled messages.
export const codeWrongError = (triesLeft) =>
  new AppError('TWO_STEP_CODE_WRONG', {
    message:
      triesLeft === 1
        ? authMessages.errors.codeWrongOne
        : formatMessage(authMessages.errors.codeWrong, { n: triesLeft }),
    details: { triesLeft },
  });

export const resendTooEarlyError = (retryAfterSeconds) =>
  new AppError('TWO_STEP_RESEND_TOO_EARLY', {
    message: formatMessage(authMessages.errors.resendTooEarly, { seconds: retryAfterSeconds }),
    details: { retryAfterSeconds },
  });

const OUTCOME_ERRORS = {
  ended: () => new AppError('TWO_STEP_CHALLENGE_ENDED'),
  codeExpired: () => new AppError('TWO_STEP_CODE_EXPIRED'),
  exhausted: () => new AppError('TWO_STEP_ATTEMPTS_EXHAUSTED'),
  resendLimit: () => new AppError('TWO_STEP_RESEND_LIMIT'),
  wrong: ({ triesLeft }) => codeWrongError(triesLeft),
  tooEarly: ({ retryAfterSeconds }) => resendTooEarlyError(retryAfterSeconds),
};
const throwFor = (outcome) => {
  throw OUTCOME_ERRORS[outcome.kind](outcome);
};

const isLocked = (user, at) => user.lockedUntil != null && ms(user.lockedUntil) > ms(at);

/**
 * After the right password of an admin-role account with a mobile (auth.service.js login); school
 * is the portal's school, null for the super admin on the platform portal (AUTH-009):
 * creates the attempt, sends the code by SMS and records `two_step_code_sent` (a pending attempt of
 * the same account is ended as superseded first, with `two_step_attempt_ended`). The SMS is sent
 * inside the transaction: if it fails, nothing is kept (500; the previous attempt stays pending).
 * A password that changed since it was checked (a reset committed meanwhile) is 401
 * INVALID_CREDENTIALS with nothing written and no SMS.
 * -> { body: { status: 'two_step_required', challengeToken, fullName, mobileMasked, codeExpiresAt,
 *    resendAvailableAt, triesLeft } } (no session, no token, no cookie).
 */
export const startTwoStep = async ({
  user,
  school,
  keepLoggedIn = false,
  context = {},
  now,
  clock = clockOf({ now }),
  rules = defaultRules(),
  sms = getSenders().sms,
  generateCode = () => generateTwoStepCode(rules.codeLength),
}) => {
  const at = wholeSecond(clock());
  const challengeToken = newChallengeToken();
  const code = generateCode();
  const challenge = {
    tokenHash: hashToken(challengeToken),
    codeHash: hashTwoStepCode(code),
    codeSentAt: at,
    codeExpiresAt: plus(at, rules.codeTtlSeconds * SECOND),
    keepLoggedIn: Boolean(keepLoggedIn),
    expiresAt: plus(at, rules.attemptTtlMinutes * MINUTE),
    createdAt: at,
  };
  const event = (eventType, reason = null) => ({
    eventType,
    reason,
    userId: user.id,
    schoolId: school?.id ?? null,
    ip: context.ip,
    userAgent: context.userAgent,
  });
  const record = {
    userId: user.id,
    passwordStamp: user.passwordStamp,
    challenge,
    now: at,
    events: {
      superseded: event(AUTH_EVENTS.TWO_STEP_ATTEMPT_ENDED, TWO_STEP_END_REASONS.SUPERSEDED),
      sent: event(AUTH_EVENTS.TWO_STEP_CODE_SENT),
    },
    deliver: () => sms.send({ to: user.mobile, message: smsText(code, school, rules) }),
  };
  try {
    await repository.createChallenge(record);
  } catch (err) {
    // A reset committed between the password check and this attempt: like a wrong password.
    if (err?.name === 'PasswordChangedError') throw invalidCredentialsError();
    throw err;
  }
  return {
    body: {
      status: 'two_step_required',
      challengeToken,
      fullName: user.fullName,
      mobileMasked: maskMobile(user.mobile),
      codeExpiresAt: iso(challenge.codeExpiresAt),
      resendAvailableAt: iso(plus(at, rules.resendWaitSeconds * SECOND)),
      triesLeft: rules.maxWrongCodes,
    },
  };
};

/**
 * The account of an attempt as seen from this portal, before any write: the attempt must exist
 * and its account must belong to the portal (the school's, or school_id NULL on the platform;
 * lookups by token hash are global, db.md "Rules for services"). Anything else is
 * TWO_STEP_CHALLENGE_ENDED, the same answer for an unknown token, another school's token and a
 * token of the other kind of portal, and nothing is written.
 */
const loadAttemptAccount = async ({ portal, challengeToken }) => {
  const scope = signInScopeOf(portal);
  const tokenHash = hashToken(challengeToken);
  const userId = await repository.findChallengeUserId(tokenHash);
  const account = userId == null ? null : await authRepository.findAccountById(userId);
  if (!account || !belongsToPortal(scope, account)) throw OUTCOME_ERRORS.ended();
  return { tokenHash, account, scope, school: scope.school };
};

/**
 * The checks every verify and resend makes on the locked rows, in this order (README contract):
 * no attempt / not pending / account disabled, not of this portal, or without the portal's role
 * (a staff role on a school portal, super_admin on the platform) and a two-step role any more ->
 * ended (nothing written); the 15-minute attempt is over -> ended, and the attempt becomes
 * `expired` with `two_step_attempt_ended` (reason expired).
 * -> a decision, or null when the attempt is usable.
 */
const checkAttempt = ({ challenge, user, roles, scope, at, event }) => {
  const ended = { outcome: { kind: 'ended' } };
  if (!challenge || challenge.status !== 'pending') return ended;
  if (!user || user.status !== ACTIVE || !belongsToPortal(scope, user)) return ended;
  if (!mayPassTwoStep(scope, roles)) return ended;
  if (LOCK_ENDS_TWO_STEP && isLocked(user, at)) return ended;
  if (ms(at) >= ms(challenge.expiresAt)) {
    return {
      changes: { status: 'expired', endedAt: at },
      events: [event(AUTH_EVENTS.TWO_STEP_ATTEMPT_ENDED, TWO_STEP_END_REASONS.EXPIRED)],
      outcome: { kind: 'ended' },
    };
  }
  return null;
};

const eventFor =
  ({ account, scope, context }) =>
  (eventType, reason = null) => ({
    eventType,
    reason,
    userId: account.id,
    schoolId: scope.schoolId,
    ip: context.ip,
    userAgent: context.userAgent,
  });

/**
 * POST /api/auth/two-step/verify. body = twoStepVerifySchema value { challengeToken, code }.
 * -> the same sign-in as a non-admin login (session, access token, refresh cookie with the
 *    keepLoggedIn chosen on the login page). With the right code, the tokens and permissions are
 *    prepared from the roles read under the lock, then ONE transaction marks the attempt `passed`,
 *    records `two_step_passed` and writes the sign-in (`login_succeeded`): if any part fails the
 *    attempt stays pending and the same code can be tried again; simultaneous requests sign in
 *    once (the others find the attempt passed).
 * Errors: TWO_STEP_CHALLENGE_ENDED, TWO_STEP_CODE_EXPIRED (nothing counted; resend still possible),
 * TWO_STEP_CODE_WRONG { triesLeft } (`two_step_code_wrong`), TWO_STEP_ATTEMPTS_EXHAUSTED on the
 * last allowed wrong code (attempt `failed`, `two_step_code_wrong` + `two_step_attempt_ended`).
 * loadPermissions: replaceable for tests (a failing permission read, AUTH-TC-227).
 */
export const verifyTwoStep = async ({
  portal,
  body,
  context = {},
  previousRefreshToken,
  now,
  clock = clockOf({ now }),
  rules = defaultRules(),
  loadPermissions,
}) => {
  const { challengeToken, code } = body;
  const { tokenHash, account, scope, school } = await loadAttemptAccount({
    portal,
    challengeToken,
  });
  const event = eventFor({ account, scope, context });
  let prepared;

  const outcome = await repository.updateChallenge(
    account.id,
    tokenHash,
    async ({ challenge, user, roles, ...reads }) => {
      const at = wholeSecond(clock());
      const refused = checkAttempt({ challenge, user, roles, scope, at, event });
      if (refused) return refused;
      if (ms(at) >= ms(challenge.codeExpiresAt)) return { outcome: { kind: 'codeExpired' } };

      if (codeMatches(code, challenge.codeHash)) {
        // Everything that can fail before anything is written (permissions, tokens), read on the
        // attempt's own transaction (reads: loadPermissions, findPreviousSession).
        prepared = await prepareSignIn({
          user: { ...account, status: user.status, roles },
          school,
          keepLoggedIn: Boolean(challenge.keepLoggedIn),
          context,
          previousRefreshToken,
          now: at,
          findPreviousSession: reads.findPreviousSession,
          loadPermissions: loadPermissions ?? reads.loadPermissions,
        });
        return {
          changes: { status: 'passed', endedAt: at },
          events: [event(AUTH_EVENTS.TWO_STEP_PASSED)],
          signIn: prepared.record,
          outcome: { kind: 'passed' },
        };
      }
      const wrongCodeCount = challenge.wrongCodeCount + 1;
      if (wrongCodeCount >= rules.maxWrongCodes) {
        return {
          changes: { wrongCodeCount, status: 'failed', endedAt: at },
          events: [
            event(AUTH_EVENTS.TWO_STEP_CODE_WRONG),
            event(AUTH_EVENTS.TWO_STEP_ATTEMPT_ENDED, TWO_STEP_END_REASONS.TOO_MANY_WRONG_CODES),
          ],
          outcome: { kind: 'exhausted' },
        };
      }
      return {
        changes: { wrongCodeCount },
        events: [event(AUTH_EVENTS.TWO_STEP_CODE_WRONG)],
        outcome: { kind: 'wrong', triesLeft: rules.maxWrongCodes - wrongCodeCount },
      };
    },
  );

  if (outcome.kind !== 'passed') throwFor(outcome);
  return assertAccessToken(prepared.result);
};

/**
 * POST /api/auth/two-step/resend. body = twoStepResendSchema value { challengeToken }.
 * A new code replaces the stored hash (older codes stop working), the 5-minute code time restarts,
 * the wrong-code count stays (counted per attempt), `two_step_code_resent` is recorded and the SMS
 * is sent inside the same transaction (a failing SMS keeps the old code, counters and wait).
 * -> { body: { codeSentAt, codeExpiresAt, resendAvailableAt, resendsLeft, mobileMasked } }
 * Errors: TWO_STEP_CHALLENGE_ENDED; TWO_STEP_RESEND_LIMIT when `maxResends` resends are used up:
 * the attempt ends (`failed`, `two_step_attempt_ended` reason resend_limit) and the person logs in
 * again (review fix 2); TWO_STEP_RESEND_TOO_EARLY { retryAfterSeconds } before `resendWaitSeconds`
 * after the last SMS.
 */
export const resendTwoStep = async ({
  portal,
  body,
  context = {},
  now,
  clock = clockOf({ now }),
  rules = defaultRules(),
  sms = getSenders().sms,
  generateCode = () => generateTwoStepCode(rules.codeLength),
}) => {
  const { tokenHash, account, scope, school } = await loadAttemptAccount({
    portal,
    challengeToken: body.challengeToken,
  });
  // Assumed: an account whose mobile was removed since the password step cannot get a new code.
  if (!account.mobile) throw OUTCOME_ERRORS.ended();
  const event = eventFor({ account, scope, context });
  const code = generateCode();
  const codeHash = hashTwoStepCode(code);

  const outcome = await repository.updateChallenge(
    account.id,
    tokenHash,
    async ({ challenge, user, roles }) => {
      const at = wholeSecond(clock());
      const refused = checkAttempt({ challenge, user, roles, scope, at, event });
      if (refused) return refused;
      if (challenge.resendCount >= rules.maxResends) {
        return {
          changes: { status: 'failed', endedAt: at },
          events: [event(AUTH_EVENTS.TWO_STEP_ATTEMPT_ENDED, TWO_STEP_END_REASONS.RESEND_LIMIT)],
          outcome: { kind: 'resendLimit' },
        };
      }
      const availableAt = plus(challenge.codeSentAt, rules.resendWaitSeconds * SECOND);
      if (ms(at) < ms(availableAt)) {
        const retryAfterSeconds = Math.ceil((ms(availableAt) - ms(at)) / SECOND);
        return { outcome: { kind: 'tooEarly', retryAfterSeconds } };
      }
      const resendCount = challenge.resendCount + 1;
      const codeExpiresAt = plus(at, rules.codeTtlSeconds * SECOND);
      return {
        changes: { codeHash, codeSentAt: at, codeExpiresAt, resendCount },
        events: [event(AUTH_EVENTS.TWO_STEP_CODE_RESENT)],
        deliver: () => sms.send({ to: account.mobile, message: smsText(code, school, rules) }),
        outcome: { kind: 'resent', at, codeExpiresAt, resendsLeft: rules.maxResends - resendCount },
      };
    },
  );

  if (outcome.kind !== 'resent') throwFor(outcome);
  return {
    body: {
      codeSentAt: iso(outcome.at),
      codeExpiresAt: iso(outcome.codeExpiresAt),
      resendAvailableAt: iso(plus(outcome.at, rules.resendWaitSeconds * SECOND)),
      resendsLeft: outcome.resendsLeft,
      mobileMasked: maskMobile(account.mobile),
    },
  };
};
