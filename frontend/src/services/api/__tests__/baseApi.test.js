import { http, HttpResponse } from 'msw';
import { server, API } from '../../../test/server.js';
import { makeStore } from '../../../app/store.js';
import { credentialsSet } from '../../../modules/auth/store/authSlice.js';
import { installFakeLocks } from '../../../test/fakeLocks.js';
import { jest } from '@jest/globals';
import {
  baseApi,
  LOCK_TIMEOUT_ERROR,
  NO_REFRESH_PATHS,
  REFRESH_LOCK_NAME,
  REFRESH_LOCK_TIMEOUTS,
  withRefreshLock,
} from '../baseApi.js';

const testApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getMe: build.query({ query: () => '/me' }),
    getOther: build.query({ query: () => '/other' }),
    postPublic: build.mutation({ query: (url) => ({ url, method: 'POST', body: {} }) }),
  }),
});

const okWhenFresh = (path) =>
  http.get(`${API}${path}`, ({ request }) =>
    request.headers.get('authorization') === 'Bearer fresh'
      ? HttpResponse.json({ success: true, data: { path } })
      : HttpResponse.json(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } },
          { status: 401 },
        ),
  );

describe('baseApi refresh on 401', () => {
  test('sends the Bearer token, refreshes once for parallel 401s, and retries', async () => {
    let refreshCalls = 0;
    server.use(
      okWhenFresh('/me'),
      okWhenFresh('/other'),
      http.post(`${API}/auth/refresh`, () => {
        refreshCalls += 1;
        return HttpResponse.json({
          success: true,
          data: { accessToken: 'fresh', user: { id: 1, roles: ['admin'] } },
        });
      }),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: null } });

    const [me, other] = await Promise.all([
      store.dispatch(testApi.endpoints.getMe.initiate()),
      store.dispatch(testApi.endpoints.getOther.initiate()),
    ]);

    expect(me.data).toEqual({ success: true, data: { path: '/me' } });
    expect(other.data).toEqual({ success: true, data: { path: '/other' } });
    expect(refreshCalls).toBe(1);
    expect(store.getState().auth).toMatchObject({
      accessToken: 'fresh',
      user: { id: 1, roles: ['admin'] },
    });
  });

  test('logs out when the refresh answers 401 SESSION_EXPIRED', async () => {
    server.use(
      okWhenFresh('/me'),
      http.post(`${API}/auth/refresh`, () =>
        HttpResponse.json({ success: false, error: { code: 'SESSION_EXPIRED' } }, { status: 401 }),
      ),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: { id: 1 } } });

    const me = await store.dispatch(testApi.endpoints.getMe.initiate());

    expect(me.error.status).toBe(401);
    expect(store.getState().auth).toMatchObject({ accessToken: null, user: null, twoStep: null });
  });
});

describe('baseApi: no refresh for a request sent without an access token (AUTH-TC-149)', () => {
  test('a tokenless request that gets 401 is returned as it is: no refresh call', async () => {
    let refreshCalls = 0;
    server.use(
      okWhenFresh('/me'),
      http.post(`${API}/auth/refresh`, () => {
        refreshCalls += 1;
        return HttpResponse.json({ success: true, data: { accessToken: 'fresh', user: null } });
      }),
    );
    const store = makeStore({ auth: { accessToken: null, user: null } });

    const me = await store.dispatch(testApi.endpoints.getMe.initiate());

    expect(me.error.status).toBe(401);
    expect(refreshCalls).toBe(0);
    expect(store.getState().auth).toMatchObject({ accessToken: null, user: null });
  });

  test('the token is read when the request is sent: a token set while it runs does not count', async () => {
    let refreshCalls = 0;
    let store;
    server.use(
      http.get(`${API}/me`, () => {
        // Another request signs in while this tokenless one is in flight.
        store.dispatch(credentialsSet({ accessToken: 'later', user: { id: 2 } }));
        return HttpResponse.json(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } },
          { status: 401 },
        );
      }),
      http.post(`${API}/auth/refresh`, () => {
        refreshCalls += 1;
        return HttpResponse.json({ success: true, data: { accessToken: 'fresh', user: null } });
      }),
    );
    store = makeStore({ auth: { accessToken: null, user: null } });

    const me = await store.dispatch(testApi.endpoints.getMe.initiate());

    expect(me.error.status).toBe(401);
    expect(refreshCalls).toBe(0);
    expect(store.getState().auth).toMatchObject({ accessToken: 'later', user: { id: 2 } });
  });
});

describe('baseApi: no refresh for the public auth routes', () => {
  test.each(NO_REFRESH_PATHS.filter((path) => path !== '/auth/refresh'))(
    'a 401 from %s is returned as it is: no refresh, no logout',
    async (path) => {
      let refreshCalls = 0;
      server.use(
        http.post(`${API}${path}`, () =>
          HttpResponse.json(
            { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'x' } },
            { status: 401 },
          ),
        ),
        http.post(`${API}/auth/refresh`, () => {
          refreshCalls += 1;
          return HttpResponse.json({ success: true, data: { accessToken: 'fresh', user: null } });
        }),
      );
      const store = makeStore({ auth: { accessToken: 'kept', user: { id: 1 } } });

      const result = await store.dispatch(testApi.endpoints.postPublic.initiate(path));

      expect(result.error.status).toBe(401);
      expect(result.error.data.error.code).toBe('INVALID_CREDENTIALS');
      expect(refreshCalls).toBe(0);
      expect(store.getState().auth).toMatchObject({ accessToken: 'kept', user: { id: 1 } });
    },
  );

  test('the login route is in the list', () => {
    expect(NO_REFRESH_PATHS).toContain('/auth/login');
  });
});

describe('baseApi: refresh failure and the cross-tab refresh lock (AUTH-005)', () => {
  let locks;
  afterEach(() => locks?.uninstall());

  const refreshOk = (counter, token = 'fresh') =>
    http.post(`${API}/auth/refresh`, () => {
      counter.count += 1;
      return HttpResponse.json({
        success: true,
        data: { accessToken: token, user: { id: 1, roles: ['teacher'] } },
      });
    });

  test('a refresh that answers 401 is never retried: one refresh, signed out', async () => {
    const refresh = { count: 0 };
    server.use(
      okWhenFresh('/me'),
      okWhenFresh('/other'),
      http.post(`${API}/auth/refresh`, () => {
        refresh.count += 1;
        return HttpResponse.json(
          { success: false, error: { code: 'SESSION_EXPIRED', message: 'x' } },
          { status: 401 },
        );
      }),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: { id: 1 } } });

    const [me, other] = await Promise.all([
      store.dispatch(testApi.endpoints.getMe.initiate()),
      store.dispatch(testApi.endpoints.getOther.initiate()),
    ]);

    expect(me.error.status).toBe(401);
    expect(other.error.status).toBe(401);
    expect(refresh.count).toBe(1);
    expect(store.getState().auth.accessToken).toBeNull();
  });

  test('a retried request that is refused again is returned: no second refresh', async () => {
    const refresh = { count: 0 };
    server.use(
      http.get(`${API}/me`, () =>
        HttpResponse.json({ success: false, error: { code: 'UNAUTHORIZED' } }, { status: 401 }),
      ),
      refreshOk(refresh),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: null } });

    const me = await store.dispatch(testApi.endpoints.getMe.initiate());

    expect(me.error.status).toBe(401);
    expect(refresh.count).toBe(1);
  });

  test('parallel 401s share one refresh, taken under the "auth-refresh" Web Lock', async () => {
    locks = installFakeLocks();
    const refresh = { count: 0 };
    server.use(okWhenFresh('/me'), okWhenFresh('/other'), refreshOk(refresh));
    const store = makeStore({ auth: { accessToken: 'stale', user: null } });

    const [me, other] = await Promise.all([
      store.dispatch(testApi.endpoints.getMe.initiate()),
      store.dispatch(testApi.endpoints.getOther.initiate()),
    ]);

    expect(me.data.data.path).toBe('/me');
    expect(other.data.data.path).toBe('/other');
    expect(refresh.count).toBe(1);
    expect(locks.requests).toEqual([REFRESH_LOCK_NAME]);
    expect(REFRESH_LOCK_NAME).toBe('auth-refresh');
  });

  test('while another tab holds the lock no refresh is sent; after it, this tab still refreshes', async () => {
    locks = installFakeLocks();
    const release = locks.hold(REFRESH_LOCK_NAME); // another tab is refreshing
    const refresh = { count: 0 };
    server.use(okWhenFresh('/me'), refreshOk(refresh));
    const store = makeStore({ auth: { accessToken: 'stale', user: null } });

    const pending = store.dispatch(testApi.endpoints.getMe.initiate());
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(refresh.count).toBe(0);

    release();
    const me = await pending;
    expect(me.data.data.path).toBe('/me');
    // It refreshed itself with the (now rotated) cookie, after the other tab's refresh ended.
    expect(refresh.count).toBe(1);
    expect(store.getState().auth.accessToken).toBe('fresh');
  });

  test('two refreshes under the lock never overlap (two tabs, one cookie)', async () => {
    locks = installFakeLocks();
    let inFlight = 0;
    let maxInFlight = 0;
    server.use(
      http.post(`${API}/auth/refresh`, async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
        inFlight -= 1;
        return HttpResponse.json({ success: true, data: { accessToken: 't', user: null } });
      }),
    );
    // Two tabs' refreshes, modelled as two lock-held tasks (each tab has its own shared promise).
    const send = () =>
      withRefreshLock(() => fetch(`${API}/auth/refresh`, { method: 'POST' }).then((r) => r.json()));

    const [a, b] = await Promise.all([send(), send()]);

    expect(a.success && b.success).toBe(true);
    expect(maxInFlight).toBe(1);
    expect(locks.requests).toEqual([REFRESH_LOCK_NAME, REFRESH_LOCK_NAME]);
  });

  test('without the Web Locks API the refresh runs directly (per-tab shared refresh only)', async () => {
    expect(globalThis.navigator.locks).toBeUndefined();
    await expect(withRefreshLock(() => 42)).resolves.toBe(42);
  });
});

describe('baseApi: only 401 SESSION_EXPIRED signs out; bounded lock and requests (AUTH-005 review)', () => {
  let locks;
  afterEach(() => {
    locks?.uninstall();
    locks = null;
    jest.useRealTimers();
  });

  test.each([
    ['429', () => HttpResponse.json({ success: false }, { status: 429 })],
    ['500', () => HttpResponse.json({ success: false }, { status: 500 })],
    ['404', () => HttpResponse.json({ success: false }, { status: 404 })],
    ['401 without SESSION_EXPIRED', () => HttpResponse.json({ success: false }, { status: 401 })],
    ['a network failure', () => HttpResponse.error()],
  ])(
    'a refresh failing with %s keeps the state and returns the original 401',
    async (_n, answer) => {
      const refresh = { count: 0 };
      server.use(
        okWhenFresh('/me'),
        http.post(`${API}/auth/refresh`, () => {
          refresh.count += 1;
          return answer();
        }),
      );
      const store = makeStore({ auth: { accessToken: 'stale', user: { id: 1 } } });

      const me = await store.dispatch(testApi.endpoints.getMe.initiate());

      expect(me.error.status).toBe(401);
      expect(me.error.data.error.code).toBe('UNAUTHORIZED');
      expect(refresh.count).toBe(1);
      expect(store.getState().auth).toMatchObject({ accessToken: 'stale', user: { id: 1 } });
    },
  );

  test('withRefreshLock gives up when the lock is not granted in time: the task never runs', async () => {
    locks = installFakeLocks();
    locks.hold(REFRESH_LOCK_NAME); // a stuck tab, never released
    const task = jest.fn(() => ({ data: 'ran' }));

    const result = await withRefreshLock(task, { lockWaitMs: 30 });

    expect(result).toEqual({ error: LOCK_TIMEOUT_ERROR });
    expect(task).not.toHaveBeenCalled();
  });

  test('a lock that is never granted: no refresh is sent, the original 401 returns, state kept', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    locks = installFakeLocks();
    locks.hold(REFRESH_LOCK_NAME);
    const refresh = { count: 0 };
    server.use(
      okWhenFresh('/me'),
      http.post(`${API}/auth/refresh`, () => {
        refresh.count += 1;
        return HttpResponse.json({ success: true, data: { accessToken: 'fresh', user: null } });
      }),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: { id: 1 } } });

    const pending = store.dispatch(testApi.endpoints.getMe.initiate());
    await jest.advanceTimersByTimeAsync(REFRESH_LOCK_TIMEOUTS.lockWaitMs + 100);
    const me = await pending;

    expect(me.error.status).toBe(401);
    expect(refresh.count).toBe(0);
    expect(store.getState().auth.accessToken).toBe('stale');
  });

  test('a hung refresh is aborted after the request timeout: state kept', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    server.use(
      okWhenFresh('/me'),
      http.post(`${API}/auth/refresh`, () => new Promise(() => {})),
    );
    const store = makeStore({ auth: { accessToken: 'stale', user: { id: 1 } } });

    const pending = store.dispatch(testApi.endpoints.getMe.initiate());
    await jest.advanceTimersByTimeAsync(REFRESH_LOCK_TIMEOUTS.requestMs + 100);
    const me = await pending;

    expect(me.error.status).toBe(401);
    expect(store.getState().auth.accessToken).toBe('stale');
  });
});
