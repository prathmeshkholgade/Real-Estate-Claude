import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { authMessages, commonMessages, ERROR_CODES } from '@real-estate/shared';
import { renderWithProviders } from '../../../../../test/renderWithProviders.jsx';
import { API, server } from '../../../../../test/server.js';
import { BRANDING_MAX_RETRIES } from '../../../api/authApi.js';
import { portalDescriptionText } from '../../../components/SchoolBrand/SchoolBrand.jsx';

const BRANDING_URL = `${API}/schools/current/branding`;

// Synthetic school, same values as the dev sample seeder.
const branding = {
  slug: 'greenfield',
  name: 'Greenfield International School',
  shortName: 'Greenfield',
  logoUrl: null,
  primaryColor: '#1F6FEB',
  portalDescription:
    'School administration portal for students, staff, attendance, notices and transport.',
  accessNote: 'Need access? Ask your school’s system administrator.',
  currentSession: { name: '2026–2027' },
};

const useBranding = (data, status = 200) =>
  server.use(http.get(BRANDING_URL, () => HttpResponse.json({ success: true, data }, { status })));

const renderLogin = () => renderWithProviders(null, { route: '/login' });

describe('AD-LOG-01 Login / Default (/login)', () => {
  test('shows every branding field from the API next to the login card', async () => {
    useBranding(branding);
    renderLogin();

    expect(await screen.findByText(branding.name)).toBeInTheDocument();
    expect(
      screen.getByText(
        'School administration portal for students, staff, attendance, notices and transport — session 2026–2027.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(branding.accessNote)).toBeInTheDocument();
    const brandPanel = screen.getByRole('complementary');
    expect(within(brandPanel).getByText('Greenfield')).toBeInTheDocument(); // logo wordmark
    expect(within(brandPanel).getByText('G')).toBeInTheDocument(); // fallback mark (no logo)
    expect(screen.getByText('Use your Greenfield staff email or staff ID.')).toBeInTheDocument();
  });

  test('renders the school logo image instead of the fallback mark when logoUrl is set', async () => {
    useBranding({ ...branding, logoUrl: '/uploads/schools/greenfield.png' });
    const { container } = renderLogin();

    await screen.findByText(branding.name);
    const brandPanel = screen.getByRole('complementary');
    expect(within(brandPanel).queryByText('G')).not.toBeInTheDocument();
    expect(container.querySelector('aside img')).toHaveAttribute(
      'src',
      '/uploads/schools/greenfield.png',
    );
  });

  test('a logo that fails to load falls back to the letter mark (never a broken image)', async () => {
    useBranding({ ...branding, logoUrl: '/uploads/schools/missing.png' });
    const { container } = renderLogin();

    await screen.findByText(branding.name);
    const brandPanel = screen.getByRole('complementary');
    fireEvent.error(container.querySelector('aside img'));
    expect(container.querySelector('aside img')).toBeNull();
    expect(within(brandPanel).getByText('G')).toBeInTheDocument();
    expect(within(brandPanel).getByText('Greenfield')).toBeInTheDocument();
  });

  test('with no portal description there is no description line, even with a session', async () => {
    useBranding({ ...branding, portalDescription: null });
    renderLogin();

    expect(await screen.findByText(branding.name)).toBeInTheDocument();
    expect(screen.queryByText(/session/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/2026–2027/)).not.toBeInTheDocument();
  });

  test('a branding failure other than 404 (500) is retried, then keeps the empty brand panel and the form', async () => {
    let calls = 0;
    server.use(
      http.get(BRANDING_URL, () => {
        calls += 1;
        return HttpResponse.json(
          {
            success: false,
            error: { code: 'INTERNAL_ERROR', message: commonMessages.internalError },
          },
          { status: 500 },
        );
      }),
    );
    renderLogin();

    // 1 request + BRANDING_MAX_RETRIES retries (0.5 s, then 1 s).
    await waitFor(() => expect(calls).toBe(1 + BRANDING_MAX_RETRIES), { timeout: 4000 });
    const brandPanel = screen.getByRole('complementary');
    await waitFor(() => expect(brandPanel).not.toHaveAttribute('aria-busy'));
    expect(calls).toBe(1 + BRANDING_MAX_RETRIES);
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email or staff ID')).toBeInTheDocument();
    expect(brandPanel.textContent).toBe('');
    expect(screen.queryByText(commonMessages.internalError)).not.toBeInTheDocument();
  });

  test('a 404 SCHOOL_NOT_FOUND is not retried', async () => {
    let calls = 0;
    server.use(
      http.get(BRANDING_URL, () => {
        calls += 1;
        return HttpResponse.json(
          {
            success: false,
            error: {
              code: ERROR_CODES.SCHOOL_NOT_FOUND.code,
              message: authMessages.errors.schoolNotFound,
            },
          },
          { status: 404 },
        );
      }),
    );
    renderLogin();
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    await new Promise((resolve) => {
      setTimeout(resolve, 700);
    });
    expect(calls).toBe(1);
  });

  test('shows no session label when the school has no current academic session', async () => {
    useBranding({ ...branding, currentSession: null });
    renderLogin();

    expect(await screen.findByText(branding.portalDescription)).toBeInTheDocument();
    expect(screen.queryByText(/session/i)).not.toBeInTheDocument();
  });

  test('an unknown or inactive school (404 SCHOOL_NOT_FOUND) shows the NotFound page', async () => {
    server.use(
      http.get(BRANDING_URL, () =>
        HttpResponse.json(
          {
            success: false,
            error: {
              code: ERROR_CODES.SCHOOL_NOT_FOUND.code,
              message: authMessages.errors.schoolNotFound,
            },
          },
          { status: 404 },
        ),
      ),
    );
    renderLogin();

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText(commonMessages.routeNotFound)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Log in' })).not.toBeInTheDocument();
  });

  test('while the branding loads, the card is shown and the brand panel has no school texts', async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(BRANDING_URL, async () => {
        await pending;
        return HttpResponse.json({ success: true, data: branding });
      }),
    );
    renderLogin();

    expect(screen.getByRole('heading', { level: 1, name: 'Log in' })).toBeInTheDocument();
    const brandPanel = screen.getByRole('complementary');
    expect(brandPanel).toHaveAttribute('aria-busy', 'true');
    expect(brandPanel.textContent).toBe('');
    release();
    expect(await screen.findByText(branding.name)).toBeInTheDocument();
    expect(brandPanel).not.toHaveAttribute('aria-busy');
  });

  test('the login card fields are reachable by role and label', async () => {
    useBranding(branding);
    renderLogin();
    await screen.findByText(branding.name);

    const form = screen.getByRole('form', { name: 'Log in' });
    const identifier = within(form).getByLabelText('Email or staff ID');
    expect(identifier).toHaveAttribute('type', 'text');
    expect(identifier).toHaveAttribute('autocomplete', 'username');
    const password = within(form).getByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    const keep = within(form).getByRole('checkbox', { name: 'Keep me logged in' });
    expect(keep).not.toBeChecked();
    expect(within(form).getByRole('button', { name: 'Forgot password?' })).toHaveAttribute(
      'type',
      'button',
    );
    expect(within(form).getByRole('button', { name: 'Log in' })).toHaveAttribute('type', 'submit');
    expect(
      within(form).getByText('Protected by two-step verification for admin roles.'),
    ).toBeInTheDocument();
  });

  test('keyboard: Tab moves through the fields, the toggle, the checkbox and the buttons in order', async () => {
    useBranding(branding);
    const user = userEvent.setup();
    renderLogin();
    await screen.findByText(branding.name);

    await user.tab();
    expect(screen.getByLabelText('Email or staff ID')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('Password')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Keep me logged in' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('checkbox', { name: 'Keep me logged in' })).toBeChecked();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Log in' })).toHaveFocus();
  });

  test('Show password is a toggle button: fixed name, aria-pressed gives the state', async () => {
    useBranding(branding);
    const user = userEvent.setup();
    renderLogin();
    await screen.findByText(branding.name);

    const password = screen.getByLabelText('Password');
    await user.type(password, 'Secret123');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveValue('Secret123');
    expect(toggle).toHaveAccessibleName('Show password');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Hide password' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(password).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAccessibleName('Show password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  test('submitting does not send a request or show messages yet (AUTH-002)', async () => {
    useBranding(branding);
    const requests = [];
    server.events.on('request:start', ({ request }) => requests.push(request.url));
    const user = userEvent.setup();
    renderLogin();
    await screen.findByText(branding.name);
    const before = requests.length;

    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(requests.length).toBe(before);
    expect(screen.queryByText(authMessages.identifier.required)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    server.events.removeAllListeners();
  });
});

describe('portalDescriptionText', () => {
  test('adds the session before the final full stop', () => {
    expect(portalDescriptionText('Portal for staff.', { name: '2026–2027' })).toBe(
      'Portal for staff — session 2026–2027.',
    );
  });

  test('without a current session returns the description unchanged', () => {
    expect(portalDescriptionText('Portal for staff.', null)).toBe('Portal for staff.');
  });

  test('without a description there is no text at all (no invented session copy)', () => {
    expect(portalDescriptionText(null, { name: '2026–2027' })).toBe('');
    expect(portalDescriptionText('  ', { name: '2026–2027' })).toBe('');
    expect(portalDescriptionText(null, null)).toBe('');
  });
});
