// AUTH-004: AD-LOG-02 Two-step verification (/login/verify), every Figma state, RTL + MSW.
// Every text is compared with the shared constant or the API's message, never retyped.
import { jest } from '@jest/globals';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import {
  AUTH_RULES,
  authMessages,
  commonMessages,
  ERROR_CODES,
  formatMessage,
} from '@real-estate/shared';
import { renderWithProviders } from '../../../../../test/renderWithProviders.jsx';
import { API, server } from '../../../../../test/server.js';
import { resendReadyAtOf } from '../../../api/authApi.js';
import { formatSentTime, SUCCESS_REDIRECT_MS } from '../TwoStepVerification.jsx';

const BRANDING_URL = `${API}/schools/current/branding`;
const VERIFY_URL = `${API}/auth/two-step/verify`;
const RESEND_URL = `${API}/auth/two-step/resend`;
const REFRESH_URL = `${API}/auth/refresh`;

const branding = {
  slug: 'greenfield',
  name: 'Greenfield International School',
  shortName: 'Greenfield',
  logoUrl: null,
  primaryColor: '#1F6FEB',
  portalDescription: 'School administration portal.',
  accessNote: null,
  currentSession: null,
};
const me = {
  id: 2,
  fullName: 'Sample Principal',
  email: 'principal@greenfield.example',
  staffId: 'GIS-STF-0001',
  mobileMasked: '+91 90000 ••••1',
  schoolId: 1,
  roles: ['principal'],
  permissions: [],
  school: { id: 1, slug: 'greenfield', name: branding.name, shortName: 'Greenfield' },
};

// The server clock (and the browser clock unless a test moves it).
const NOW = new Date('2026-12-02T05:10:00.000Z');
const SECOND = 1000;
const TOKEN = 'c'.repeat(64);
const challenge = {
  challengeToken: TOKEN,
  fullName: 'Sample Principal',
  mobileMasked: '+91 90000 ••••1',
  codeExpiresAt: new Date(NOW.getTime() + 300 * SECOND).toISOString(),
  resendAvailableAt: new Date(NOW.getTime() + 30 * SECOND).toISOString(),
  triesLeft: 3,
  resendReadyAt: NOW.getTime() + 30 * SECOND,
};
const authState = (twoStep = challenge) => ({
  auth: { accessToken: null, user: null, twoStep, loginNotice: null },
});

const apiError = (status, code, message, extra = {}, headers = {}) =>
  HttpResponse.json({ success: false, error: { code, message, ...extra } }, { status, headers });

/** Records the verify and resend bodies and the refresh calls. */
const track = () => {
  const calls = { verify: [], resend: [], refresh: 0 };
  server.events.on('request:start', ({ request }) => {
    if (request.url === REFRESH_URL) calls.refresh += 1;
  });
  return calls;
};

const useApi = (calls, { verify, resend } = {}) =>
  server.use(
    http.get(BRANDING_URL, () => HttpResponse.json({ success: true, data: branding })),
    http.post(VERIFY_URL, async ({ request }) => {
      calls.verify.push(await request.json());
      return verify ? verify(calls.verify.length) : HttpResponse.json({});
    }),
    http.post(RESEND_URL, async ({ request }) => {
      calls.resend.push(await request.json());
      return resend ? resend(calls.resend.length) : HttpResponse.json({});
    }),
    http.post(REFRESH_URL, () =>
      HttpResponse.json({ success: true, data: { accessToken: 'never', user: me } }),
    ),
  );

const advance = (ms) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

const setup = async ({ twoStep = challenge } = {}) => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const view = renderWithProviders(null, {
    route: '/login/verify',
    preloadedState: authState(twoStep),
  });
  await screen.findByText(branding.name);
  const code = () => screen.getByLabelText('Verification code');
  const verify = () => screen.getByRole('button', { name: 'Verify code' });
  const resend = () => screen.getByRole('button', { name: /^Resend code/ });
  const typeAndVerify = async (value) => {
    if (value) await user.type(code(), value);
    await user.click(verify());
  };
  return { ...view, user, code, verify, resend, typeAndVerify };
};

/** The field error under the code input, linked by aria-describedby. */
const expectFieldError = (input, message) => {
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription(message);
};

beforeEach(() => {
  jest.useFakeTimers({
    advanceTimers: true,
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});

afterEach(() => {
  jest.useRealTimers();
  server.events.removeAllListeners();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('AD-LOG-02 / Default (Figma 322:32637)', () => {
  test('title, subtitle with the masked mobile and full name, field, countdown, Verify code', async () => {
    useApi(track());
    const { code, verify, resend } = await setup();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Enter the 6-digit code' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'P' &&
          el.textContent ===
            `We sent it by SMS to ${challenge.mobileMasked} for ${challenge.fullName}. The code works for 5 minutes.`,
      ),
    ).toBeInTheDocument();
    expect(code()).toHaveValue('');
    expect(code()).toHaveAttribute('inputmode', 'numeric');
    expect(code()).toHaveAttribute('autocomplete', 'one-time-code');
    expect(resend()).toBeDisabled();
    expect(resend()).toHaveTextContent('Resend code (again in 0:30)');
    expect(verify()).toBeEnabled();
    expect(
      screen.getByText('Two-step verification is required for school admin roles.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('the countdown runs every second and Resend code is enabled at 0', async () => {
    useApi(track());
    const { resend } = await setup();

    await advance(6 * SECOND);
    expect(resend()).toHaveTextContent('Resend code (again in 0:24)');
    await advance(24 * SECOND);
    expect(resend()).toHaveTextContent(/^Resend code$/);
    expect(resend()).toBeEnabled();
  });

  test('without a challenge in memory (reload, typed URL) the page goes to /login', async () => {
    useApi(track());
    const { router } = renderWithProviders(null, {
      route: '/login/verify',
      preloadedState: authState(null),
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.getByRole('heading', { level: 1, name: 'Log in' })).toBeInTheDocument();
  });
});

describe('client validation (shared twoStepVerifySchema)', () => {
  test.each([
    ['empty', '', authMessages.code.required],
    ['letters', '12a456', authMessages.code.invalid],
    ['too short', '12345', authMessages.code.invalid],
    ['too long', '1234567', authMessages.code.invalid],
  ])('%s: the shared message under the field, no request', async (_name, value, message) => {
    const calls = track();
    useApi(calls);
    const { code, typeAndVerify } = await setup();

    await typeAndVerify(value);

    await waitFor(() => expectFieldError(code(), message));
    expect(code()).toHaveFocus();
    expect(calls.verify).toHaveLength(0);
  });
});

describe('AD-LOG-02 / Verifying (Figma 339:36214)', () => {
  test('the field is locked, Resend is disabled and Verify code shows its spinner', async () => {
    let release;
    const calls = track();
    useApi(calls, {
      verify: () =>
        new Promise((resolve) => {
          release = () => resolve(apiError(401, 'TWO_STEP_CODE_WRONG', 'x'));
        }),
    });
    const { code, verify, resend, typeAndVerify } = await setup();
    await advance(30 * SECOND);

    await typeAndVerify('482917');

    await waitFor(() => expect(verify()).toHaveAttribute('aria-busy', 'true'));
    expect(verify()).toBeDisabled();
    expect(code()).toHaveAttribute('readonly');
    expect(resend()).toBeDisabled();
    await waitFor(() => expect(calls.verify).toEqual([{ challengeToken: TOKEN, code: '482917' }]));
    await act(async () => release());
    await waitFor(() => expect(verify()).not.toHaveAttribute('aria-busy'));
    expect(code()).not.toHaveAttribute('readonly');
  });
});

describe('AD-LOG-02 / Success (Figma 322:32933)', () => {
  test('signed_in: credentials in memory, the Verified alert, then Home', async () => {
    const calls = track();
    useApi(calls, {
      verify: () =>
        HttpResponse.json({
          success: true,
          data: { status: 'signed_in', accessToken: 'access-2fa', user: me },
        }),
    });
    const { store, router, verify, code, typeAndVerify } = await setup();

    await typeAndVerify('482917');

    const alert = await screen.findByRole('status');
    expect([...alert.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      authMessages.alerts.verifiedTitle,
      authMessages.alerts.verifiedText,
    ]);
    expect(store.getState().auth).toMatchObject({ accessToken: 'access-2fa', user: me });
    expect(verify()).toHaveAttribute('aria-busy', 'true');
    expect(code()).toHaveAttribute('readonly');
    expect(router.state.location.pathname).toBe('/login/verify');

    await advance(SUCCESS_REDIRECT_MS);

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(store.getState().auth).toMatchObject({
      accessToken: 'access-2fa',
      user: me,
      twoStep: null,
      loginNotice: null,
    });
    expect(calls.refresh).toBe(0);
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
  });
});

describe('AD-LOG-02 / Wrong code (Figma 322:32705)', () => {
  test('401 TWO_STEP_CODE_WRONG: the API message (tries left) under the field, the code kept, no refresh', async () => {
    const calls = track();
    const message = formatMessage(authMessages.errors.codeWrong, { n: 2 });
    useApi(calls, {
      verify: () =>
        apiError(401, ERROR_CODES.TWO_STEP_CODE_WRONG.code, message, {
          details: { triesLeft: 2 },
        }),
    });
    const { store, code, verify, typeAndVerify } = await setup();

    await typeAndVerify('482971');

    await waitFor(() => expectFieldError(code(), message));
    expect(code()).toHaveValue('482971');
    await waitFor(() => expect(code()).toHaveFocus());
    expect(verify()).toBeEnabled();
    expect(store.getState().auth.twoStep.triesLeft).toBe(2);
    expect(store.getState().auth.accessToken).toBeNull();
    expect(calls.refresh).toBe(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('server 422 parity: error.fields.code shown under the field unchanged', async () => {
    const calls = track();
    useApi(calls, {
      verify: () =>
        apiError(422, ERROR_CODES.VALIDATION_ERROR.code, commonMessages.invalidInput, {
          fields: { code: [authMessages.code.invalid] },
        }),
    });
    const { code, typeAndVerify } = await setup();

    await typeAndVerify('482917');

    await waitFor(() => expectFieldError(code(), authMessages.code.invalid));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('AD-LOG-02 / Code expired (Figma 322:32781)', () => {
  test('401 TWO_STEP_CODE_EXPIRED: alert, field cleared, Verify code disabled until a code is typed', async () => {
    const calls = track();
    useApi(calls, {
      verify: () =>
        apiError(401, ERROR_CODES.TWO_STEP_CODE_EXPIRED.code, authMessages.errors.codeExpired),
    });
    const { user, code, verify, typeAndVerify } = await setup();

    await typeAndVerify('482917');

    const alert = await screen.findByRole('alert');
    expect([...alert.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      authMessages.errors.codeExpired,
      authMessages.alerts.codeExpiredText,
    ]);
    expect(code()).toHaveValue('');
    expect(code()).not.toHaveAttribute('aria-invalid');
    await waitFor(() => expect(verify()).toBeDisabled());
    expect(verify()).not.toHaveAttribute('aria-busy');

    await user.type(code(), '1');
    expect(verify()).toBeEnabled();
    expect(calls.refresh).toBe(0);
  });
});

describe('AD-LOG-02 / Resend (Figma 322:32856)', () => {
  const resendData = (sentAt) => ({
    codeSentAt: sentAt.toISOString(),
    codeExpiresAt: new Date(sentAt.getTime() + 300 * SECOND).toISOString(),
    resendAvailableAt: new Date(sentAt.getTime() + 30 * SECOND).toISOString(),
    resendsLeft: 4,
    mobileMasked: challenge.mobileMasked,
  });

  test('a new code: info alert with the sent time and the mobile, field cleared, countdown restarts', async () => {
    const calls = track();
    const sentAt = new Date(NOW.getTime() + 31 * SECOND);
    useApi(calls, {
      resend: () =>
        HttpResponse.json(
          { success: true, data: resendData(sentAt) },
          { headers: { Date: sentAt.toUTCString() } },
        ),
    });
    const { user, store, code, resend } = await setup();
    await user.type(code(), '48');
    await advance(31 * SECOND);

    await user.click(resend());

    const alert = await screen.findByRole('status');
    const time = formatSentTime(sentAt.toISOString());
    expect(time).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    expect([...alert.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      formatMessage(authMessages.alerts.codeResentTitle, { time }),
      formatMessage(authMessages.alerts.codeResentText, { mobile: challenge.mobileMasked }),
    ]);
    expect(calls.resend).toEqual([{ challengeToken: TOKEN }]);
    expect(code()).toHaveValue('');
    expect(resend()).toBeDisabled();
    expect(resend()).toHaveTextContent('Resend code (again in 0:30)');
    expect(store.getState().auth.twoStep).toMatchObject({
      resendAvailableAt: resendData(sentAt).resendAvailableAt,
      codeExpiresAt: resendData(sentAt).codeExpiresAt,
    });
  });

  test('the countdown is measured in server time (Date header), whatever the browser clock says', async () => {
    const calls = track();
    // The server is 10 minutes ahead of the browser.
    const serverNow = new Date(NOW.getTime() + 600 * SECOND + 31 * SECOND);
    useApi(calls, {
      resend: () =>
        HttpResponse.json(
          { success: true, data: resendData(serverNow) },
          { headers: { Date: serverNow.toUTCString() } },
        ),
    });
    const { user, resend } = await setup();
    await advance(31 * SECOND);

    await user.click(resend());

    await screen.findByRole('status');
    expect(resend()).toHaveTextContent('Resend code (again in 0:30)');
    await advance(30 * SECOND);
    expect(resend()).toBeEnabled();
  });

  test('429 TWO_STEP_RESEND_TOO_EARLY: the API message and a countdown from retryAfterSeconds', async () => {
    const calls = track();
    const message = formatMessage(authMessages.errors.resendTooEarly, { seconds: 12 });
    useApi(calls, {
      resend: () =>
        apiError(429, ERROR_CODES.TWO_STEP_RESEND_TOO_EARLY.code, message, {
          details: { retryAfterSeconds: 12 },
        }),
    });
    const { user, resend } = await setup();
    await advance(30 * SECOND);

    await user.click(resend());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(resend()).toBeDisabled();
    expect(resend()).toHaveTextContent('Resend code (again in 0:12)');
  });
});

describe('the attempt ends: back to /login with the API message in the Login alert', () => {
  test.each([
    [
      'verify',
      ERROR_CODES.TWO_STEP_ATTEMPTS_EXHAUSTED.code,
      authMessages.errors.attemptsExhausted,
      401,
    ],
    ['verify', ERROR_CODES.TWO_STEP_CHALLENGE_ENDED.code, authMessages.errors.challengeEnded, 401],
    ['resend', ERROR_CODES.TWO_STEP_RESEND_LIMIT.code, authMessages.errors.resendLimit, 429],
    ['resend', ERROR_CODES.TWO_STEP_CHALLENGE_ENDED.code, authMessages.errors.challengeEnded, 401],
  ])('%s %s', async (action, errorCode, message, status) => {
    const calls = track();
    useApi(calls, { [action]: () => apiError(status, errorCode, message) });
    const { user, store, router, typeAndVerify, resend } = await setup();

    if (action === 'verify') await typeAndVerify('482917');
    else {
      await advance(30 * SECOND);
      await user.click(resend());
    }

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(message)).toBeInTheDocument();
    expect(store.getState().auth).toMatchObject({
      accessToken: null,
      twoStep: null,
      loginNotice: null,
    });
    expect(calls.refresh).toBe(0);
  });
});

describe('other failures stay on the page', () => {
  test('429 TOO_MANY_REQUESTS on verify: the API message in the error alert', async () => {
    useApi(track(), {
      verify: () =>
        apiError(429, ERROR_CODES.TOO_MANY_REQUESTS.code, commonMessages.tooManyRequests),
    });
    const { router, typeAndVerify } = await setup();

    await typeAndVerify('482917');

    expect(await screen.findByRole('alert')).toHaveTextContent(commonMessages.tooManyRequests);
    expect(router.state.location.pathname).toBe('/login/verify');
  });

  test('network failure: the shared network message', async () => {
    useApi(track(), { verify: () => HttpResponse.error() });
    const { typeAndVerify } = await setup();

    await typeAndVerify('482917');

    expect(await screen.findByRole('alert')).toHaveTextContent(commonMessages.networkError);
  });
});

describe('resendReadyAtOf (authApi): when Resend code may be pressed, on the browser clock', () => {
  test('server time: resendAvailableAt minus the Date header, from when the answer arrived', () => {
    const receivedAt = NOW.getTime() - 3600 * SECOND; // browser clock one hour behind
    expect(
      resendReadyAtOf({
        resendAvailableAt: challenge.resendAvailableAt,
        serverDate: NOW.toUTCString(),
        receivedAt,
      }),
    ).toBe(receivedAt + 30 * SECOND);
  });

  test('without a Date header: the rule wait (AUTH_RULES.twoStepResendWaitSeconds)', () => {
    expect(
      resendReadyAtOf({ resendAvailableAt: challenge.resendAvailableAt, receivedAt: 1000 }),
    ).toBe(1000 + AUTH_RULES.twoStepResendWaitSeconds * SECOND);
  });

  test('a time already passed is never negative', () => {
    expect(
      resendReadyAtOf({
        resendAvailableAt: new Date(NOW.getTime() - 5 * SECOND).toISOString(),
        serverDate: NOW.toUTCString(),
        receivedAt: 1000,
      }),
    ).toBe(1000);
  });
});

describe('review fixes (AUTH-004)', () => {
  test('Verify code is disabled while a resend is in flight; Enter sends no verify', async () => {
    let release;
    const calls = track();
    const sentAt = new Date(NOW.getTime() + 31 * SECOND);
    useApi(calls, {
      resend: () =>
        new Promise((resolve) => {
          release = () =>
            resolve(
              HttpResponse.json({
                success: true,
                data: {
                  codeSentAt: sentAt.toISOString(),
                  codeExpiresAt: new Date(sentAt.getTime() + 300 * SECOND).toISOString(),
                  resendAvailableAt: new Date(sentAt.getTime() + 30 * SECOND).toISOString(),
                  resendsLeft: 4,
                  mobileMasked: challenge.mobileMasked,
                },
              }),
            );
        }),
    });
    const { user, code, verify, resend } = await setup();
    await user.type(code(), '482917');
    await advance(31 * SECOND);

    await user.click(resend());

    await waitFor(() => expect(verify()).toBeDisabled());
    expect(verify()).not.toHaveAttribute('aria-busy');
    await user.type(code(), '{Enter}');
    expect(calls.verify).toHaveLength(0);
    await waitFor(() => expect(release).toBeInstanceOf(Function));
    await act(async () => release());
    await screen.findByRole('status');
    expect(verify()).toBeEnabled();
  });

  test('signed_in drops the challenge at once; leaving before Home opens leaves no stale challenge', async () => {
    const calls = track();
    useApi(calls, {
      verify: () =>
        HttpResponse.json({
          success: true,
          data: { status: 'signed_in', accessToken: 'access-2fa', user: me },
        }),
    });
    const { store, unmount, typeAndVerify } = await setup();

    await typeAndVerify('482917');

    await screen.findByRole('status');
    // The Success state still shows the name and mobile from the page's own copy.
    expect(screen.getByText(new RegExp(challenge.fullName))).toBeInTheDocument();
    expect(store.getState().auth.twoStep).toBeNull();
    expect(store.getState().auth.accessToken).toBe('access-2fa');
    unmount();
    await advance(SUCCESS_REDIRECT_MS);

    const again = renderWithProviders(null, { route: '/login/verify', store });
    await waitFor(() => expect(again.router.state.location.pathname).toBe('/login'));
  });

  test('a resend answer with an unreadable codeSentAt shows the current time, never "null"', async () => {
    const calls = track();
    useApi(calls, {
      resend: () =>
        HttpResponse.json({
          success: true,
          data: {
            codeSentAt: 'not-a-date',
            codeExpiresAt: challenge.codeExpiresAt,
            resendAvailableAt: challenge.resendAvailableAt,
            resendsLeft: 4,
            mobileMasked: challenge.mobileMasked,
          },
        }),
    });
    const { user, resend } = await setup();
    await advance(30 * SECOND);

    await user.click(resend());

    const alert = await screen.findByRole('status');
    const title = alert.querySelector('p').textContent;
    expect(title).not.toMatch(/null/);
    expect(title).toBe(
      formatMessage(authMessages.alerts.codeResentTitle, {
        time: formatSentTime(new Date().toISOString()),
      }),
    );
  });
});
