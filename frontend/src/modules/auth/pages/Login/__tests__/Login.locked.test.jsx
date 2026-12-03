// AUTH-003: AD-LOG-01 Login / Locked (Figma 289:15283). RTL + MSW, fake timers for the unlock.
// Every text is compared with the shared constant or the API's message, never retyped.
import { jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { authMessages, ERROR_CODES, formatMessage } from '@real-estate/shared';
import { renderWithProviders } from '../../../../../test/renderWithProviders.jsx';
import { API, server } from '../../../../../test/server.js';

const BRANDING_URL = `${API}/schools/current/branding`;
const LOGIN_URL = `${API}/auth/login`;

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

// The server's clock: 2026-12-01 10:40:00 in Asia/Kolkata (05:10 UTC). The browser clock starts
// here too, unless a test moves it (clock skew).
const NOW = new Date('2026-12-01T05:10:00.000Z');
const MINUTE = 60_000;
const LOCK_MINUTES = 5;
const THRESHOLD = 5;
const UNLOCK_AT = new Date(NOW.getTime() + LOCK_MINUTES * MINUTE).toISOString();
const UNLOCK_TIME = '10:45 AM';
const STAFF_ID = 'GIS-STF-0006';
// The server sends lockedText already filled (backend credentials.service).
const LOCKED_MESSAGE = formatMessage(authMessages.alerts.lockedText, {
  count: THRESHOLD,
  time: UNLOCK_TIME,
});
const LOCKED_TITLE = formatMessage(authMessages.alerts.lockedTitle, { minutes: LOCK_MINUTES });

/**
 * A 423 ACCOUNT_LOCKED as the API sends it. `serverNow` is the response's Date header (the server
 * clock, whole seconds as HTTP sends it); null sends no Date header.
 */
const lockedResponse = (details = {}, { serverNow = NOW } = {}) =>
  HttpResponse.json(
    {
      success: false,
      error: {
        code: ERROR_CODES.ACCOUNT_LOCKED.code,
        message: LOCKED_MESSAGE,
        details: {
          unlockAt: UNLOCK_AT,
          unlockTime: UNLOCK_TIME,
          lockMinutes: LOCK_MINUTES,
          threshold: THRESHOLD,
          ...details,
        },
      },
    },
    { status: 423, headers: serverNow ? { Date: serverNow.toUTCString() } : {} },
  );

const invalidCredentialsResponse = () =>
  HttpResponse.json(
    {
      success: false,
      error: {
        code: ERROR_CODES.INVALID_CREDENTIALS.code,
        message: authMessages.errors.invalidCredentials,
        details: { threshold: THRESHOLD, lockMinutes: LOCK_MINUTES },
      },
    },
    { status: 401 },
  );

const useLogin = (respond) => {
  const calls = [];
  server.use(
    http.post(LOGIN_URL, async ({ request }) => {
      calls.push(await request.json());
      return respond(calls.length);
    }),
  );
  return calls;
};

const setup = async () => {
  server.use(http.get(BRANDING_URL, () => HttpResponse.json({ success: true, data: branding })));
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const view = renderWithProviders(null, { route: '/login' });
  await screen.findByText(branding.name);
  const identifier = () => screen.getByLabelText('Email or staff ID');
  const password = () => screen.getByLabelText('Password');
  const logIn = () => screen.getByRole('button', { name: 'Log in' });
  const lockAccount = async (typed = STAFF_ID) => {
    await user.type(identifier(), typed);
    await user.type(password(), 'Secret123');
    await user.click(logIn());
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(logIn()).not.toHaveAttribute('aria-busy'));
    return alert;
  };
  return { ...view, user, identifier, password, logIn, lockAccount };
};

/** The Default state: no alert, every control enabled. */
const expectDefaultState = ({ password, logIn }) => {
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(password()).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Show password' })).toBeEnabled();
  expect(logIn()).toBeEnabled();
};

const expectLocked = ({ logIn, password }) => {
  expect(screen.getByRole('alert')).toHaveTextContent(LOCKED_TITLE);
  expect(logIn()).toBeDisabled();
  expect(password()).toBeDisabled();
};

const advance = (ms) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

/** Fake timers that still move with real time, so MSW and user-event keep working. */
const useClock = (browserNow) =>
  jest.useFakeTimers({
    advanceTimers: true,
    now: browserNow,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });

beforeEach(() => {
  useClock(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AD-LOG-01 Login / Locked (423 ACCOUNT_LOCKED)', () => {
  test('the alert shows the shared title and the API message unchanged as its body', async () => {
    useLogin(() => lockedResponse());
    const { lockAccount } = await setup();

    const alert = await lockAccount();

    const [title, body, ...rest] = alert.querySelectorAll('p');
    expect(title.textContent).toBe(LOCKED_TITLE);
    expect(body.textContent).toBe(LOCKED_MESSAGE);
    expect(rest).toHaveLength(0);
    // The unlock time is the API's details.unlockTime, inside the API's message.
    expect(within(alert).getByText(LOCKED_MESSAGE)).toHaveTextContent(UNLOCK_TIME);
    // The error tone, inside the card above the fields (Figma "Login error").
    expect(screen.getByRole('form', { name: 'Log in' })).toContainElement(alert);
  });

  test('Password, its toggle and Log in are disabled; the identifier, Keep me logged in and Forgot password stay active', async () => {
    useLogin(() => lockedResponse());
    const { lockAccount, identifier, password, logIn } = await setup();

    await lockAccount();

    await waitFor(() => expect(logIn()).toBeDisabled());
    expect(logIn()).not.toHaveAttribute('aria-busy');
    expect(password()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Show password' })).toBeDisabled();
    expect(identifier()).toBeEnabled();
    expect(identifier()).toHaveValue(STAFF_ID);
    expect(screen.getByRole('checkbox', { name: 'Keep me logged in' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeEnabled();
    // No field error (the lock is not about a field).
    expect(identifier()).not.toHaveAttribute('aria-invalid');
    expect(password()).not.toHaveAttribute('aria-invalid');
  });

  test('the focus moves to Email or staff ID (the clicked Log in is disabled)', async () => {
    useLogin(() => lockedResponse());
    const { lockAccount, identifier } = await setup();

    await lockAccount();

    await waitFor(() => expect(identifier()).toHaveFocus());
  });

  test('a click on the disabled Log in sends nothing', async () => {
    const calls = useLogin(() => lockedResponse());
    const { user, lockAccount, logIn } = await setup();

    await lockAccount();
    await waitFor(() => expect(logIn()).toBeDisabled());
    await user.click(logIn());

    expect(calls).toHaveLength(1);
  });

  test('Enter in the identifier or password field, or a form submit, sends nothing while locked', async () => {
    const calls = useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    await waitFor(() => expect(view.logIn()).toBeDisabled());
    await view.user.type(view.identifier(), '{Enter}');
    await view.user.type(view.password(), '{Enter}');
    fireEvent.submit(screen.getByRole('form', { name: 'Log in' }));
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
    });

    expect(calls).toHaveLength(1);
    expectLocked(view);
  });
});

describe('Locked: when it ends (server clock)', () => {
  test('when unlockAt passes the page is back to Default', async () => {
    useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    advance(LOCK_MINUTES * MINUTE - 2_000);
    expectLocked(view);

    advance(3_000);
    expectDefaultState(view);
    expect(view.password()).toHaveValue('Secret123');
  });

  test('the unlock follows unlockAt, not lockMinutes', async () => {
    // A lock that ends 30 s after the server's now (for example a request late in the lock).
    const unlockAt = new Date(NOW.getTime() + 30_000).toISOString();
    useLogin(() => lockedResponse({ unlockAt }));
    const view = await setup();

    await view.lockAccount();
    advance(28_000);
    expectLocked(view);
    advance(3_000);
    expectDefaultState(view);
  });

  test('a browser clock 6 minutes ahead still waits the server time left (not cleared at once)', async () => {
    jest.useRealTimers();
    useClock(new Date(NOW.getTime() + 6 * MINUTE));
    useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    advance(1_000);
    expectLocked(view);
    advance(LOCK_MINUTES * MINUTE - 4_000);
    expectLocked(view);
    advance(4_000);
    expectDefaultState(view);
  });

  test('a browser clock 3 minutes behind unlocks after the server time left, not 8 minutes', async () => {
    jest.useRealTimers();
    useClock(new Date(NOW.getTime() - 3 * MINUTE));
    useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    advance(LOCK_MINUTES * MINUTE - 2_000);
    expectLocked(view);
    advance(3_000);
    expectDefaultState(view);
  });

  test('without a Date header the wait is lockMinutes from when the 423 arrived', async () => {
    jest.useRealTimers();
    // A browser clock far ahead: unlockAt is already in its past.
    useClock(new Date(NOW.getTime() + 60 * MINUTE));
    useLogin(() => lockedResponse({}, { serverNow: null }));
    const view = await setup();

    await view.lockAccount();
    advance(LOCK_MINUTES * MINUTE - 2_000);
    expectLocked(view);
    advance(3_000);
    expectDefaultState(view);
  });

  test('an unlockAt not after the Date header still keeps the lock for a moment (never cleared at once)', async () => {
    useLogin(() => lockedResponse({ unlockAt: new Date(NOW.getTime() - MINUTE).toISOString() }));
    const view = await setup();

    await view.lockAccount();
    expectLocked(view);
    advance(500);
    expectLocked(view);
    advance(1_000);
    expectDefaultState(view);
  });

  test('without lockMinutes the API message is the only line; without unlockAt only the identifier ends the lock', async () => {
    useLogin(() => lockedResponse({ lockMinutes: undefined, unlockAt: undefined }));
    const view = await setup();

    const alert = await view.lockAccount();

    expect(alert.querySelectorAll('p')).toHaveLength(1);
    expect(alert).toHaveTextContent(LOCKED_MESSAGE);
    expect(alert).not.toHaveTextContent('{minutes}');
    await waitFor(() => expect(view.logIn()).toBeDisabled());
    advance(60 * MINUTE);
    expect(view.logIn()).toBeDisabled();
    await view.user.type(view.identifier(), '7');
    expectDefaultState(view);
  });
});

describe('Locked: the identifier', () => {
  test('another identifier ends the Locked state', async () => {
    useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    await view.user.type(view.identifier(), '7');

    expectDefaultState(view);
  });

  test('the same identifier after normalization keeps the lock (spaces, case, re-filled value)', async () => {
    useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount('teacher@greenfield.example');
    // Trailing space: trimmed by the shared schema, the same account.
    await view.user.type(view.identifier(), ' ');
    expectLocked(view);
    // Autofill (or a paste) puts the same value back in one change, in another case.
    fireEvent.change(view.identifier(), { target: { value: 'Teacher@Greenfield.Example' } });
    expectLocked(view);
    fireEvent.change(view.identifier(), { target: { value: 'teacher@greenfield.example' } });
    expectLocked(view);
  });

  test('a staff ID typed again in lower case keeps the lock', async () => {
    useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    fireEvent.change(view.identifier(), { target: { value: STAFF_ID.toLowerCase() } });
    expectLocked(view);
  });

  test('after another identifier, a submit that is locked again shows Locked again', async () => {
    const calls = useLogin(() => lockedResponse());
    const view = await setup();

    await view.lockAccount();
    await view.user.type(view.identifier(), '7');
    expectDefaultState(view);
    await view.user.click(view.logIn());

    expect(await screen.findByRole('alert')).toHaveTextContent(LOCKED_TITLE);
    await waitFor(() => expect(view.logIn()).toBeDisabled());
    expect(calls).toHaveLength(2);
    expect(calls[1].identifier).toBe(`${STAFF_ID}7`);
  });
});

describe('Other errors are not a lock', () => {
  test('401 INVALID_CREDENTIALS keeps the Error alert and every control enabled', async () => {
    useLogin(() => invalidCredentialsResponse());
    const view = await setup();

    const alert = await view.lockAccount();

    expect(alert).toHaveTextContent(authMessages.errors.invalidCredentials);
    expect(alert).not.toHaveTextContent(LOCKED_TITLE);
    await waitFor(() => expect(view.logIn()).toBeEnabled());
    expect(view.password()).toBeEnabled();
    // Typing in the identifier does not clear an Error alert (only the Locked state).
    await view.user.type(view.identifier(), '7');
    expect(screen.getByRole('alert')).toHaveTextContent(authMessages.errors.invalidCredentials);
  });

  test('after the lock, a 401 on the next try shows the Error alert, not Locked', async () => {
    useLogin((n) => (n === 1 ? lockedResponse() : invalidCredentialsResponse()));
    const view = await setup();

    await view.lockAccount();
    advance(LOCK_MINUTES * MINUTE + 1_000);
    expectDefaultState(view);
    await view.user.click(view.logIn());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(authMessages.errors.invalidCredentials);
    expect(alert).not.toHaveTextContent(LOCKED_TITLE);
    expect(view.logIn()).toBeEnabled();
  });
});
