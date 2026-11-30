import { http, HttpResponse } from 'msw';
import { server, API } from '../../../test/server.js';
import { makeStore } from '../../../app/store.js';
import { baseApi } from '../baseApi.js';

const testApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getMe: build.query({ query: () => '/me' }),
    getOther: build.query({ query: () => '/other' }),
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
    expect(store.getState().auth).toEqual({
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
    expect(store.getState().auth).toEqual({ accessToken: null, user: null });
  });
});
