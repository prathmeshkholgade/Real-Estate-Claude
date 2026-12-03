import { env } from '../../config/env.js';

// TEST ONLY (NODE_ENV=test and ENABLE_TEST_HOOKS=true): an in-memory list of the messages the log-only senders "sent", so a
// Playwright journey can read the latest two-step code through the test-only route
// (testHooks.routes.js) instead of the server log (AUTH-004). It exists only in a test process with
// the hooks switched on: getTestOutbox() returns null otherwise (development, production, a test
// process without ENABLE_TEST_HOOKS), and createSenders passes it to the
// SMS sender only when it exists. Bounded, so a long e2e run cannot grow it without limit.

const MAX_MESSAGES = 500;

export const createOutbox = () => {
  const messages = [];
  return {
    record({ channel, to, message, sentAt = new Date() }) {
      messages.push({ channel, to, message, sentAt });
      if (messages.length > MAX_MESSAGES) messages.shift();
    },
    // The latest message of this channel to this recipient (that `matches`, if given), or null.
    latest(channel, to, matches = () => true) {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const m = messages[i];
        if (m.channel === channel && m.to === to && matches(m)) return m;
      }
      return null;
    },
    clear() {
      messages.length = 0;
    },
  };
};

let outbox;
// The process's outbox when the test hooks are on (env.testHooksEnabled), otherwise null.
export const getTestOutbox = ({ enabled = env.testHooksEnabled } = {}) => {
  if (!enabled) return null;
  outbox ??= createOutbox();
  return outbox;
};
