import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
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
import {
  loginNoticeCleared,
  selectLoginNotice,
  selectLoginNoticeTone,
} from '../../store/authSlice.js';
import { useRestoreAfterFailedStart } from '../../hooks/useRestoreAfterFailedStart.js';
import { returnFromOf, returnPathOf } from '../../store/returnPath.js';
import styles from './Login.module.css';

// The form's fields in screen order: a server error is shown under one of these, and the focus
// goes to the first of them that has one.
const LOGIN_FIELDS = Object.freeze(['identifier', 'password', 'keepLoggedIn']);

// setTimeout fires at once above 2^31 - 1 ms: a longer wait is split into steps.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

// The identifier as the shared schema sends it (trimmed, email lower-cased, staff ID upper-cased),
// or null when it is not a valid identifier. Used to tell whether the locked account was changed.
const identifierSchema = loginSchema.extract('identifier');
const normalizedIdentifier = (raw) => {
  const { error, value } = identifierSchema.validate(raw, VALIDATION_OPTIONS);
  return error ? null : value;
};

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
 * - Locked (Figma 289:15283, AUTH-003): a 423 ACCOUNT_LOCKED shows the error alert with the shared
 *   lockedTitle (details.lockMinutes) and the API's error.message unchanged as its body (the
 *   unlock time is already in it, in the school's time zone). Password, its toggle and Log in are
 *   disabled; Email or staff ID, Keep me logged in and Forgot password stay active (as in Figma).
 *   The focus moves to Email or staff ID (the clicked Log in is disabled); Enter or any other
 *   submit sends nothing while locked. The locked state ends, and the page is back to Default:
 *   - when the lock time has passed, measured in server time (authApi lockWaitMsOf: unlockAt
 *     minus the response's Date header, or lockMinutes without it; at least 1 s), counted from
 *     when the 423 arrived, so a wrong browser clock does not matter;
 *   - or when the identifier becomes another account: its normalized value (shared schema)
 *     differs from the one submitted. The same value typed again or re-filled keeps the lock.
 *   (Both assumed, Figma has no rule for it.) Without a wait (no unlockAt, Date or lockMinutes)
 *   only the identifier ends it.
 * - signed_in: the token and user are in the auth slice (authApi); Home opens (AUTH-Q-003).
 * - two_step_required (admin roles, AUTH-004): authApi keeps the challenge in the auth slice
 *   (memory only) and /login/verify opens (AD-LOG-02).
 * - Back from /login/verify after the attempt ended (3 wrong codes, attempt over, resend limit):
 *   the API's error.message (auth slice loginNotice) shows once in the Error alert (no design,
 *   assumed in figma.md).
 * - After Log out (AUTH-005): the shared success.loggedOut message shows once in the Alert with
 *   the info tone (developer, 2026-12-02); the next submit clears it, leaving /login drops it.
 */
export default function Login() {
  const { data: branding, error } = useGetBrandingQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [login] = useLoginMutation();
  const navigate = useNavigate();
  const location = useLocation();
  // The page asked for before /login (ProtectedRoute), safe paths only (AUTH-006 review).
  const returnFrom = returnFromOf(location.state?.from);
  const restoring = useRestoreAfterFailedStart();
  const dispatch = useDispatch();
  const loginNotice = useSelector(selectLoginNotice);
  const loginNoticeTone = useSelector(selectLoginNoticeTone);
  const [alert, setAlert] = useState(() =>
    loginNotice ? { title: loginNotice, text: null, locked: null, tone: loginNoticeTone } : null,
  );
  const [schoolMissing, setSchoolMissing] = useState(false);
  const locked = Boolean(alert?.locked);
  const lockUntil = alert?.locked?.until ?? null;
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

  // The notice of an ended two-step attempt is shown once (taken into the alert above).
  useEffect(() => {
    if (loginNotice) dispatch(loginNoticeCleared());
  }, [loginNotice, dispatch]);

  // After a server 422 the focus moves to the first errored field, but only once the submit has
  // settled: while it runs the inputs are disabled and cannot take the focus.
  useEffect(() => {
    if (!isSubmitting && focusField) setFocus(focusField);
  }, [isSubmitting, focusField, setFocus]);

  // Locked: back to Default when the lock time has passed (locked.until is on this browser's
  // clock, computed from server time in authApi). A wait longer than setTimeout allows re-arms.
  const [lockTick, setLockTick] = useState(0);
  useEffect(() => {
    if (lockUntil == null) return undefined;
    const wait = lockUntil - Date.now();
    const timer = setTimeout(
      () => (wait > MAX_TIMEOUT_MS ? setLockTick((n) => n + 1) : setAlert(null)),
      Math.max(0, Math.min(wait, MAX_TIMEOUT_MS)),
    );
    return () => clearTimeout(timer);
  }, [lockUntil, lockTick]);

  if (schoolMissing || isSchoolNotFound(error)) return <NotFound />;

  const submit = async (values) => {
    setAlert(null);
    try {
      const result = await login(values).unwrap();
      if (result?.status === LOGIN_STATUS.SIGNED_IN) {
        navigate(returnPathOf(returnFrom), { replace: true });
      } else if (result?.status === LOGIN_STATUS.TWO_STEP_REQUIRED) {
        navigate('/login/verify', { state: { from: returnFrom } });
      }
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
      // The Locked alert keeps its own title (shared lockedTitle) and body (error.message).
      const loginAlert = loginAlertOf(loginError);
      if (loginAlert.locked) {
        // Remember which account is locked; the focus goes to the identifier once settled.
        setAlert({
          ...loginAlert,
          locked: { ...loginAlert.locked, identifier: values.identifier },
        });
        setFocusField('identifier');
        return;
      }
      setAlert({ ...loginAlert, title: formMessage });
    }
  };
  const onSubmit = (event) => {
    // Locked: Enter in a field (or any other submit) sends nothing; Log in is disabled anyway.
    if (locked || restoring) {
      event.preventDefault();
      return undefined;
    }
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
          <Alert tone={alert.tone ?? 'error'} title={alert.title}>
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
          {...register('identifier', {
            // Another identifier is another account: the Locked state ends (see above).
            onChange: (event) => {
              const typed = normalizedIdentifier(event.target.value);
              setAlert((current) =>
                current?.locked && typed !== current.locked.identifier ? null : current,
              );
            },
          })}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          disabled={busy || locked}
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
        <PrimaryButton
          type="submit"
          size="L"
          fullWidth
          loading={busy}
          disabled={locked || restoring}
        >
          Log in
        </PrimaryButton>
        <p className={styles.securityNote}>Protected by two-step verification for admin roles.</p>
      </AuthCard>
    </AuthLayout>
  );
}
