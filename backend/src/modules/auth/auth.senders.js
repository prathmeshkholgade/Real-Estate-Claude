import { env } from '../../config/env.js';
import { logger as appLogger } from '../../utils/logger.js';
import { getTestOutbox } from './auth.testOutbox.js';

// SMS and email senders behind small interfaces (AUTH-BR-18, AUTH-BR-28):
//   sms.send({ to, message })        to: E.164 mobile (+91...)
//   email.send({ to, subject, text })
// Each sender has a `kind`. Only log-only senders exist for now: they never contact a provider and
// write the message to the server log, with the recipient masked. The message itself (two-step
// code, reset or invitation link) is logged on purpose: that is the documented way to read it in
// development and tests (AUTH-BR-18, AUTH-BR-28). Nothing else secret is ever passed to a sender.
// A real provider is added later; until then production refuses to start (createSenders).

const maskMobile = (mobile) => {
  const s = String(mobile);
  return s.length > 5 ? `${s.slice(0, 3)}${'*'.repeat(s.length - 5)}${s.slice(-2)}` : '***';
};

const maskEmail = (email) => {
  const [local, domain] = String(email).split('@');
  return domain ? `${local.slice(0, 1)}***@${domain}` : '***';
};

// outbox: only in NODE_ENV=test with the test hooks on (auth.testOutbox.js), so e2e tests can read
// the latest code.
export const createLogSmsSender = ({ logger = appLogger, outbox = null } = {}) => ({
  kind: 'log',
  async send({ to, message }) {
    logger.info({ channel: 'sms', to: maskMobile(to), message }, 'SMS not sent (log-only sender)');
    outbox?.record({ channel: 'sms', to, message });
  },
});

// outbox: as for SMS; e2e tests read the latest reset link through it (AUTH-007).
export const createLogEmailSender = ({ logger = appLogger, outbox = null } = {}) => ({
  kind: 'log',
  async send({ to, subject, text }) {
    logger.info(
      { channel: 'email', to: maskEmail(to), subject, text },
      'Email not sent (log-only sender)',
    );
    outbox?.record({ channel: 'email', to, message: text });
  },
});

/**
 * The senders for this environment: log-only in development and test. In production it throws,
 * because no real provider exists yet and codes or links must never go only to a log there
 * (fail fast at startup; server.js calls getSenders() before listening).
 */
export const createSenders = ({
  isProduction = env.isProduction,
  logger = appLogger,
  outbox = getTestOutbox(),
} = {}) => {
  if (isProduction) {
    throw new Error(
      'Refusing to start in production with the log-only SMS and email senders: configure a real provider first.',
    );
  }
  return {
    sms: createLogSmsSender({ logger, outbox }),
    email: createLogEmailSender({ logger, outbox }),
  };
};

let senders;
// The app's senders, created once.
export const getSenders = () => {
  senders ??= createSenders();
  return senders;
};
