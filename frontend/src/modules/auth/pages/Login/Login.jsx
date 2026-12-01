import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { joiResolver } from '@hookform/resolvers/joi';
import { loginSchema, VALIDATION_OPTIONS } from '@real-estate/shared';
import {
  Alert,
  AuthCard,
  AuthLayout,
  BrandLogo,
  Checkbox,
  PasswordInput,
  PrimaryButton,
  TertiaryButton,
  TextInput,
} from '../../../../components/ui/index.js';
import NotFound from '../../../../pages/NotFound/NotFound.jsx';
import { applyServerErrors } from '../../../../lib/applyServerErrors.js';
import {
  isSchoolNotFound,
  LOGIN_STATUS,
  loginAlertOf,
  useGetBrandingQuery,
  useLoginMutation,
} from '../../api/authApi.js';
import { SchoolAccessNote, SchoolBrandMessage } from '../../components/SchoolBrand/SchoolBrand.jsx';
import styles from './Login.module.css';

// The form's fields in screen order: a server error is shown under one of these, and the focus
// goes to the first of them that has one.
const LOGIN_FIELDS = Object.freeze(['identifier', 'password', 'keepLoggedIn']);

/**
 * AD-LOG-01 Login / Default (Figma 263:2), route /login.
 * Branding comes from GET /api/schools/current/branding, asked again on every visit. While it
 * loads (or if it fails for a reason other than SCHOOL_NOT_FOUND, after the retries in authApi)
 * the layout and card render without the school texts: there is no design for a failed state
 * (design question in docs/modules/auth/figma.md), so nothing else is shown.
 * An unknown or inactive school (404 SCHOOL_NOT_FOUND, from the branding or the login) shows the
 * app's NotFound page.
 *
 * Submit (AUTH-002): react-hook-form with joiResolver(loginSchema, VALIDATION_OPTIONS), then the
 * login mutation.
 * - Field error (Figma 289:15225): the message under the field, from the shared schema or from the
 *   API's error.fields (422, applyServerErrors), the same text either way. After a server 422 the
 *   first errored field gets the focus once the submit has settled. A 422 whose fields match no
 *   field of this form shows applyServerErrors' form-level message in the alert.
 * - Error (Figma 263:56): any other failure shows the Error alert above the fields with the API's
 *   error.message unchanged (+ the second line for INVALID_CREDENTIALS, loginAlertOf).
 * - Loading (Figma 263:114): while the request runs, the fields, the toggle, the checkbox and
 *   Forgot password are disabled and Log in shows its spinner.
 * - signed_in: the token and user are in the auth slice (authApi); Home opens (AUTH-Q-003).
 * - two_step_required (admin roles): nothing is stored and the page stays on /login. TEMPORARY:
 *   AUTH-004 adds the challenge and the /login/verify screen.
 */
export default function Login() {
  const { data: branding, error } = useGetBrandingQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [login] = useLoginMutation();
  const navigate = useNavigate();
  const [alert, setAlert] = useState(null);
  const [schoolMissing, setSchoolMissing] = useState(false);
  // The field to focus after a server 422; cleared when the next submit starts.
  const [focusField, setFocusField] = useState(null);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: joiResolver(loginSchema, VALIDATION_OPTIONS),
    defaultValues: { identifier: '', password: '', keepLoggedIn: false },
  });

  // After a server 422 the focus moves to the first errored field, but only once the submit has
  // settled: while it runs the inputs are disabled and cannot take the focus.
  useEffect(() => {
    if (!isSubmitting && focusField) setFocus(focusField);
  }, [isSubmitting, focusField, setFocus]);

  if (schoolMissing || isSchoolNotFound(error)) return <NotFound />;

  const submit = async (values) => {
    setAlert(null);
    try {
      const result = await login(values).unwrap();
      if (result?.status === LOGIN_STATUS.SIGNED_IN) navigate('/', { replace: true });
      // two_step_required: stay on /login without tokens until AUTH-004 (see above).
    } catch (loginError) {
      if (isSchoolNotFound(loginError)) {
        setSchoolMissing(true);
        return;
      }
      // applyServerErrors puts error.fields under the fields and returns the form-level message.
      const formMessage = applyServerErrors(loginError, setError);
      const fields = loginError?.data?.error?.fields ?? {};
      const firstField = LOGIN_FIELDS.find((name) => fields[name]?.length);
      if (firstField) {
        setFocusField(firstField);
        return;
      }
      // No message belongs to a field of this form (no fields, or only unknown keys): the
      // form-level message goes into the alert (+ the INVALID_CREDENTIALS second line).
      setAlert({ ...loginAlertOf(loginError), title: formMessage });
    }
  };
  const onSubmit = (event) => {
    setFocusField(null);
    return handleSubmit(submit, () => setAlert(null))(event);
  };
  const busy = isSubmitting;

  return (
    <AuthLayout
      brandBusy={!branding && !error}
      brandTop={branding && <BrandLogo logoUrl={branding.logoUrl} shortName={branding.shortName} />}
      brandMessage={<SchoolBrandMessage branding={branding} />}
      brandFooter={<SchoolAccessNote branding={branding} />}
    >
      <AuthCard
        as="form"
        noValidate
        onSubmit={onSubmit}
        aria-labelledby="login-title"
        aria-busy={busy || undefined}
      >
        <div className={styles.heading}>
          <h1 id="login-title" className={styles.title}>
            Log in
          </h1>
          <p className={styles.subtitle}>
            {branding?.shortName && `Use your ${branding.shortName} staff email or staff ID.`}
          </p>
        </div>
        {alert && (
          <Alert tone="error" title={alert.title}>
            {alert.text}
          </Alert>
        )}
        <TextInput
          label="Email or staff ID"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          disabled={busy}
          error={errors.identifier?.message}
          {...register('identifier')}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          disabled={busy}
          error={errors.password?.message}
          {...register('password')}
        />
        <div className={styles.options}>
          <Checkbox
            label="Keep me logged in"
            disabled={busy}
            error={errors.keepLoggedIn?.message}
            {...register('keepLoggedIn')}
          />
          {/* AD-LOG-03 Forgot password has no design yet (AUTH-Q-002, AUTH-007): not wired. */}
          <TertiaryButton size="S" disabled={busy}>
            Forgot password?
          </TertiaryButton>
        </div>
        <PrimaryButton type="submit" size="L" fullWidth loading={busy}>
          Log in
        </PrimaryButton>
        <p className={styles.securityNote}>Protected by two-step verification for admin roles.</p>
      </AuthCard>
    </AuthLayout>
  );
}
