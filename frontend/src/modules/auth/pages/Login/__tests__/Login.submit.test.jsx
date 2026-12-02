// AUTH-002: submitting the login form (AD-LOG-01 Login / Field error, Error, Loading).
// RTL + MSW; every message is compared with the shared constant, never retyped.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import {
  authMessages,
  commonMessages,
  ERROR_CODES,
  formatMessage,
  LIMITS,
} from '@real-estate/shared';
import { renderWithProviders } from '../../../../../test/renderWithProviders.jsx';
import { API, server } from '../../../../../test/server.js';

const BRANDING_URL = `${API}/schools/current/branding`;
const LOGIN_URL = `${API}/auth/login`;
const REFRESH_URL = `${API}/auth/refresh`;

// Synthetic school and account (same school as the dev sample seeder).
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
  id: 7,
  fullName: 'Sample Teacher',
  email: 'teacher@greenfield.example',
  staffId: 'GIS-STF-0006',
  mobileMasked: null,
  schoolId: 1,
  roles: ['teacher'],
  permissions: [],
  school: {
    id: 1,
    slug: 'greenfield',
    name: branding.name,
    shortName: 'Greenfield',
    timeZone: 'Asia/Kolkata',
  },
};

const apiError = (status, code, message, extra = {}) =>
  HttpResponse.json({ success: false, error: { code, message, ...extra } }, { status });

/** Records each login request body and the number of refresh calls. */
const track = () => {
  const calls = { login: [], refresh: 0 };
  server.events.on('request:start', ({ request }) => {
    if (request.url === REFRESH_URL) calls.refresh += 1;
  });
  return calls;
};

const useLogin = (calls, respond) =>
  server.use(
    http.post(LOGIN_URL, async ({ request }) => {
      calls.login.push(await request.json());
      return respond(request);
    }),
    http.post(REFRESH_URL, () =>
      HttpResponse.json({ success: true, data: { accessToken: 'never', user: me } }),
    ),
  );

const setup = async () => {
  server.use(http.get(BRANDING_URL, () => HttpResponse.json({ success: true, data: branding })));
  const user = userEvent.setup();
  const view = renderWithProviders(null, { route: '/login' });
  await screen.findByText(branding.name);
  const fill = async ({ identifier, password, keep } = {}) => {
    if (identifier !== undefined)
      await user.type(screen.getByLabelText('Email or staff ID'), identifier);
    if (password !== undefined) await user.type(screen.getByLabelText('Password'), password);
    if (keep) await user.click(screen.getByRole('checkbox', { name: 'Keep me logged in' }));
  };
  const submit = () => user.click(screen.getByRole('button', { name: 'Log in' }));
  return { ...view, user, fill, submit };
};

/** The field error under an input: linked by aria-describedby, input marked aria-invalid. */
const expectFieldError = (label, message) => {
  const input = screen.getByLabelText(label);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  const describedBy = input.getAttribute('aria-describedby');
  expect(describedBy).toBeTruthy();
  expect(document.getElementById(describedBy)).toHaveTextContent(message);
  expect(input).toHaveAccessibleDescription(message);
};

afterEach(() => {
  server.events.removeAllListeners();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('AD-LOG-01 Login / Field error: client validation (shared loginSchema)', () => {
  test('empty fields: the shared required messages under both fields, no request', async () => {
    const calls = track();
    useLogin(calls, () => HttpResponse.json({}));
    const { submit } = await setup();

    await submit();

    expectFieldError('Email or staff ID', authMessages.identifier.required);
    expectFieldError('Password', authMessages.loginPassword.required);
    expect(screen.getByLabelText('Email or staff ID')).toHaveFocus();
    expect(calls.login).toHaveLength(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('only the password missing (Figma 289:15225): the message under Password only', async () => {
    const calls = track();
    useLogin(calls, () => HttpResponse.json({}));
    const { fill, submit } = await setup();

    await fill({ identifier: 'teacher@greenfield.example' });
    await submit();

    expectFieldError('Password', authMessages.loginPassword.required);
    expect(screen.getByLabelText('Email or staff ID')).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(authMessages.identifier.required)).not.toBeInTheDocument();
    expect(calls.login).toHaveLength(0);
  });

  test.each([
    ['a malformed email', 'teacher@', authMessages.identifier.emailInvalid],
    ['a staff ID with other characters', 'GIS STF 0006', authMessages.identifier.staffIdInvalid],
    [
      'a too long staff ID',
      'G'.repeat(LIMITS.auth.staffIdMax + 1),
      authMessages.identifier.staffIdMax,
    ],
    [
      'a too long email',
      `${'a'.repeat(LIMITS.auth.emailMax)}@x.example`,
      authMessages.identifier.emailMax,
    ],
  ])('identifier with %s shows the shared message', async (_case, identifier, message) => {
    const calls = track();
    useLogin(calls, () => HttpResponse.json({}));
    const { fill, submit } = await setup();

    await fill({ identifier, password: 'Secret123' });
    await submit();

    expectFieldError('Email or staff ID', message);
    expect(calls.login).toHaveLength(0);
  });

  test('a password over 72 characters shows the shared max message', async () => {
    const calls = track();
    useLogin(calls, () => HttpResponse.json({}));
    const { fill, submit } = await setup();

    await fill({ identifier: 'GIS-STF-0006', password: 'a'.repeat(LIMITS.auth.passwordMax + 1) });
    await submit();

    expectFieldError('Password', authMessages.loginPassword.max);
    expect(calls.login).toHaveLength(0);
  });
});

describe('AD-LOG-01 Login / Field error: server 422 error.fields', () => {
  test('the API field messages are shown under the fields with the same text', async () => {
    const calls = track();
    useLogin(calls, () =>
      apiError(422, ERROR_CODES.VALIDATION_ERROR.code, commonMessages.invalidInput, {
        fields: {
          identifier: [authMessages.identifier.emailInvalid],
          password: [authMessages.loginPassword.required],
          keepLoggedIn: [authMessages.keepLoggedIn.invalid],
        },
      }),
    );
    const { fill, submit } = await setup();

    await fill({ identifier: 'teacher@greenfield.example', password: 'Secret123' });
    await submit();

    await waitFor(() =>
      expectFieldError('Email or staff ID', authMessages.identifier.emailInvalid),
    );
    expectFieldError('Password', authMessages.loginPassword.required);
    const keep = screen.getByRole('checkbox', { name: 'Keep me logged in' });
    expect(keep).toHaveAttribute('aria-invalid', 'true');
    expect(keep).toHaveAccessibleDescription(authMessages.keepLoggedIn.invalid);
    // Field errors only: no form-level alert (Figma Field error has none).
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(calls.refresh).toBe(0);
    // Focus moves to the first errored field once the submit has settled (AUTH-TC-151).
    await waitFor(() => expect(screen.getByLabelText('Email or staff ID')).toHaveFocus());
  });

  test('focus goes to the first errored field in form order, after the fields are enabled again (AUTH-TC-151)', async () => {
    const calls = track();
    useLogin(calls, () =>
      apiError(422, ERROR_CODES.VALIDATION_ERROR.code, commonMessages.invalidInput, {
        fields: {
          keepLoggedIn: [authMessages.keepLoggedIn.invalid],
          password: [authMessages.loginPassword.required],
        },
      }),
    );
    const { fill, submit } = await setup();

    await fill({ identifier: 'teacher@greenfield.example', password: 'Secret123' });
    await submit();

    await waitFor(() => expectFieldError('Password', authMessages.loginPassword.required));
    const passwordInput = screen.getByLabelText('Password');
    await waitFor(() => expect(passwordInput).toHaveFocus());
    expect(passwordInput).toBeEnabled();
  });

  test('422 whose fields match no form field: the form-level message in the alert (AUTH-TC-150)', async () => {
    const calls = track();
    useLogin(calls, () =>
      apiError(422, ERROR_CODES.VALIDATION_ERROR.code, commonMessages.invalidInput, {
        fields: { schoolId: [commonMessages.unknownField] },
      }),
    );
    const { fill, submit } = await setup();

    await fill({ identifier: 'teacher@greenfield.example', password: 'Secret123' });
    await submit();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(commonMessages.invalidInput);
    expect(alert.querySelectorAll('p')).toHaveLength(1);
    expect(screen.getByLabelText('Email or staff ID')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(commonMessages.unknownField)).not.toBeInTheDocument();
  });

  test('422 without fields: error.message in the alert (AUTH-TC-150)', async () => {
    const calls = track();
    useLogin(calls, () =>
      apiError(422, ERROR_CODES.VALIDATION_ERROR.code, commonMessages.invalidInput),
    );
    const { fill, submit } = await setup();

    await fill({ identifier: 'teacher@greenfield.example', password: 'Secret123' });
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(commonMessages.invalidInput);
  });
});

describe('AD-LOG-01 Login / Error: the alert shows error.message unchanged', () => {
  test('401 INVALID_CREDENTIALS: message + second line filled from details', async () => {
    const calls = track();
    useLogin(calls, () =>
      apiError(401, ERROR_CODES.INVALID_CREDENTIALS.code, authMessages.errors.invalidCredentials, {
        details: { threshold: 5, lockMinutes: 5 },
      }),
    );
    const { fill, submit } = await setup();

    await fill({ identifier: 'teacher@greenfield.example', password: 'Wrong1234' });
    await submit();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(authMessages.errors.invalidCredentials)).toBeInTheDocument();
    expect(
      within(alert).getByText(
        formatMessage(authMessages.alerts.invalidCredentials, { count: 5, minutes: 5 }),
      ),
    ).toBeInTheDocument();
    // The alert sits above the fields, inside the card.
    const form = screen.getByRole('form', { name: 'Log in' });
    expect(form).toContainElement(alert);
    expect(
      alert.compareDocumentPosition(screen.getByLabelText('Email or staff ID')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The form keeps the values and is usable again.
    expect(screen.getByLabelText('Email or staff ID')).toHaveValue('teacher@greenfield.example');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
    // A 401 from login never triggers the refresh (baseApi NO_REFRESH_PATHS).
    expect(calls.refresh).toBe(0);
  });

  test.each([
    [403, ERROR_CODES.ACCOUNT_DISABLED.code, authMessages.errors.accountDisabled],
    [
      403,
      ERROR_CODES.NOT_STAFF.code,
      formatMessage(authMessages.errors.notStaff, { schoolShortName: 'Greenfield' }),
    ],
    [403, ERROR_CODES.NO_MOBILE.code, authMessages.errors.noMobile],
    [429, ERROR_CODES.TOO_MANY_REQUESTS.code, commonMessages.tooManyRequests],
    [500, ERROR_CODES.INTERNAL_ERROR.code, commonMessages.internalError],
  ])('%i %s: the alert shows the API message only', async (status, code, message) => {
    const calls = track();
    useLogin(calls, () => apiError(status, code, message));
    const { fill, submit } = await setup();

    await fill({ identifier: 'GIS-STF-0006', password: 'Secret123' });
    await submit();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert.querySelectorAll('p')).toHaveLength(1);
    expect(calls.refresh).toBe(0);
  });

  test('a network failure shows the shared network message', async () => {
    const calls = track();
    useLogin(calls, () => HttpResponse.error());
    const { fill, submit } = await setup();

    await fill({ identifier: 'GIS-STF-0006', password: 'Secret123' });
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(commonMessages.networkError);
  });

  test('the alert is cleared by the next submit', async () => {
    const calls = track();
    let attempt = 0;
    useLogin(calls, () => {
      attempt += 1;
      return attempt === 1
        ? apiError(403, ERROR_CODES.ACCOUNT_DISABLED.code, authMessages.errors.accountDisabled)
        : HttpResponse.json({
            success: true,
            data: { status: 'signed_in', accessToken: 't', user: me },
          });
    });
    const { fill, submit, user } = await setup();

    await fill({ identifier: 'GIS-STF-0006', password: 'Secret123' });
    await submit();
    await screen.findByRole('alert');

    await user.clear(screen.getByLabelText('Password'));
    await submit(); // client error: the old alert goes, the field message shows
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expectFieldError('Password', authMessages.loginPassword.required);
  });

  test('404 SCHOOL_NOT_FOUND from login shows the NotFound page', async () => {
    const calls = track();
    useLogin(calls, () =>
      apiError(404, ERROR_CODES.SCHOOL_NOT_FOUND.code, authMessages.errors.schoolNotFound),
    );
    const { fill, submit } = await setup();

    await fill({ identifier: 'GIS-STF-0006', password: 'Secret123' });
    await submit();

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Log in' })).not.toBeInTheDocument();
  });
});

describe('AD-LOG-01 Login / Loading', () => {
  test('while the request runs everything is disabled and Log in shows the spinner', async () => {
    const calls = track();
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    useLogin(calls, async () => {
      await pending;
      return apiError(
        401,
        ERROR_CODES.INVALID_CREDENTIALS.code,
        authMessages.errors.invalidCredentials,
        {
          details: { threshold: 5, lockMinutes: 5 },
        },
      );
    });
    const { fill, submit, user } = await setup();

    await fill({ identifier: 'GIS-STF-0006', password: 'Secret123', keep: true });
    await submit();

    const button = screen.getByRole('button', { name: 'Log in' });
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
    expect(button).toBeDisabled();
    expect(screen.getByLabelText('Email or staff ID')).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Show password' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Keep me logged in' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeDisabled();
    expect(screen.getByRole('form', { name: 'Log in' })).toHaveAttribute('aria-busy', 'true');

    // Submit is disabled while submitting: a second click sends nothing.
    await user.click(button);
    expect(calls.login).toHaveLength(1);

    release();
    await screen.findByRole('alert');
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute('aria-busy');
    expect(screen.getByLabelText('Email or staff ID')).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Keep me logged in' })).toBeChecked();
  });
});

describe('Login answers', () => {
  test('signed_in: token and user only in the Redux auth slice, then Home', async () => {
    const calls = track();
    useLogin(calls, () =>
      HttpResponse.json({
        success: true,
        data: { status: 'signed_in', accessToken: 'access-token-1', user: me },
      }),
    );
    const { fill, submit, store, router } = await setup();

    await fill({ identifier: '  Teacher@Greenfield.Example ', password: 'Secret123', keep: true });
    await submit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Real Estate' }),
    ).toBeInTheDocument();
    expect(store.getState().auth).toMatchObject({ accessToken: 'access-token-1', user: me });
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
    // The body is the shared schema's normalized values (trimmed, lower-cased email).
    expect(calls.login).toEqual([
      { identifier: 'teacher@greenfield.example', password: 'Secret123', keepLoggedIn: true },
    ]);
  });

  test('a staff ID is sent upper-cased with keepLoggedIn false by default', async () => {
    const calls = track();
    useLogin(calls, () =>
      HttpResponse.json({
        success: true,
        data: { status: 'signed_in', accessToken: 'access-token-2', user: me },
      }),
    );
    const { fill, submit, router } = await setup();

    await fill({ identifier: 'gis-stf-0006', password: 'Secret123' });
    await submit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(calls.login).toEqual([
      { identifier: 'GIS-STF-0006', password: 'Secret123', keepLoggedIn: false },
    ]);
  });

  test('two_step_required (AUTH-004): the challenge is kept in memory and /login/verify opens', async () => {
    const calls = track();
    const challenge = {
      status: 'two_step_required',
      challengeToken: 'a'.repeat(64),
      fullName: 'Sample Principal',
      mobileMasked: '+91 90000 ••••1',
      codeExpiresAt: '2026-12-02T05:15:00.000Z',
      resendAvailableAt: '2026-12-02T05:10:30.000Z',
      triesLeft: 3,
    };
    useLogin(calls, () => HttpResponse.json({ success: true, data: challenge }));
    const { fill, submit, store, router } = await setup();

    await fill({ identifier: 'principal@greenfield.example', password: 'Secret123' });
    await submit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/login/verify'));
    expect(calls.login).toHaveLength(1);
    const { status: _status, ...fields } = challenge;
    expect(store.getState().auth).toMatchObject({
      accessToken: null,
      user: null,
      twoStep: fields,
    });
    expect(Number.isFinite(store.getState().auth.twoStep.resendReadyAt)).toBe(true);
    expect(calls.refresh).toBe(0);
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
  });
});
