// A fake Web Locks API (navigator.locks) for tests. request(name, [options,] callback) queues per
// name like the browser does (exclusive), honours options.signal (an abort before the grant
// rejects with an AbortError and the callback never runs) and records every request.
// hold(name) takes the lock as "another tab" until the returned release() is called (never
// calling it models a stuck tab).
const noop = () => undefined;

export function installFakeLocks() {
  const queues = new Map();
  const requests = [];

  const run = (name, callback, signal) => {
    const previous = queues.get(name) ?? Promise.resolve();
    let granted = false;
    let settled;
    const result = new Promise((resolve, reject) => {
      const abort = () => {
        if (!granted) reject(new DOMException('The lock request was aborted.', 'AbortError'));
      };
      if (signal?.aborted) {
        abort();
        return;
      }
      signal?.addEventListener('abort', abort, { once: true });
      previous.then(() => {
        signal?.removeEventListener('abort', abort);
        if (signal?.aborted) return;
        granted = true;
        settled = Promise.resolve()
          .then(() => callback({ name, mode: 'exclusive' }))
          .then(resolve, reject);
      });
    });
    // The next request waits for this one's callback only when it was granted.
    queues.set(
      name,
      previous.then(() => (granted ? settled.then(noop, noop) : undefined)),
    );
    return result;
  };

  const locks = {
    request: (name, optionsOrCallback, maybeCallback) => {
      const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
      const options = typeof optionsOrCallback === 'function' ? {} : (optionsOrCallback ?? {});
      requests.push(name);
      return run(name, callback, options.signal);
    },
  };

  const hold = (name) => {
    let release;
    const released = new Promise((resolve) => {
      release = resolve;
    });
    run(name, () => released);
    return release;
  };

  Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: locks });
  return {
    requests,
    hold,
    uninstall: () => {
      delete globalThis.navigator.locks;
    },
  };
}
