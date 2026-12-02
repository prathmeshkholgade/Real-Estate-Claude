import { http, HttpResponse } from 'msw';
import { server, API } from '../../../test/server.js';
import { makeStore } from '../../../app/store.js';
import { credentialsSet } from '../../../modules/auth/store/authSlice.js';
import { baseApi, NO_REFRESH_PATHS } from '../baseApi.js';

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

  test('logs out when the refresh fails', async () => {
    server.use(
      okWhenFresh('/me'),
      http.post(`${API}/auth/refresh`, () =>
        HttpResponse.json({ success: false, error: { code: 'UNAUTHORIZED' } }, { status: 401 }),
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
