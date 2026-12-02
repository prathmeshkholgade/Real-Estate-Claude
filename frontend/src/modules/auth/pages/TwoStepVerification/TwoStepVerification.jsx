import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { joiResolver } from '@hookform/resolvers/joi';
import {
  AUTH_RULES,
  authMessages,
  ERROR_CODES,
  formatMessage,
  twoStepVerifySchema,
  VALIDATION_OPTIONS,
} from '@real-estate/shared';
import {
  Alert,
  AuthCard,
  AuthLayout,
  BrandLogo,
  PrimaryButton,
  TertiaryButton,
  TextInput,
} from '../../../../components/ui/index.js';
import NotFound from '../../../../pages/NotFound/NotFound.jsx';
import { applyServerErrors } from '../../../../lib/applyServerErrors.js';
import {
  apiErrorCodeOf,
  isSchoolNotFound,
  LOGIN_STATUS,
  useGetBrandingQuery,
  useResendTwoStepMutation,
  useVerifyTwoStepMutation,
} from '../../api/authApi.js';
import { SchoolAccessNote, SchoolBrandMessage } from '../../components/SchoolBrand/SchoolBrand.jsx';
import { selectTwoStep, twoStepEnded, twoStepUpdated } from '../../store/authSlice.js';
import { returnFromOf, returnPathOf } from '../../store/returnPath.js';
import styles from './TwoStepVerification.module.css';

// How long the Success state ("Verified / Opening your dashboard…") shows before Home opens.
// Figma has no duration (assumed).
export const SUCCESS_REDIRECT_MS = 1000;
const CODE_MINUTES = AUTH_RULES.twoStepCodeTtlSeconds / 60;

// API answers that end the attempt: back to /login, the API's error.message in the Login alert.
const ENDING_CODES = new Set([
  ERROR_CODES.TWO_STEP_ATTEMPTS_EXHAUSTED.code,
  ERROR_CODES.TWO_STEP_CHALLENGE_ENDED.code,
  ERROR_CODES.TWO_STEP_RESEND_LIMIT.code,
]);

// "10:31 AM" in this browser's time zone, with a plain space before AM/PM (as the backend's
// formatClockTime writes its times).
const clockTimeFormat = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
export const formatSentTime = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? null
    : clockTimeFormat.format(date).replace(/\p{Zs}/gu, ' ');
};

// "0:24": the Resend code countdown (Figma "Resend code (again in 0:24)").
const countdownText = (ms) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Milliseconds until `readyAt` (this browser's clock), re-rendered every second until then. */
const useMsUntil = (readyAt) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (readyAt == null) return undefined;
    let interval = null;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= readyAt && interval) clearInterval(interval);
    };
    // At once (a new readyAt after a resend), then every second.
    const first = setTimeout(tick, 0);
    interval = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [readyAt]);
  return readyAt == null ? 0 : Math.max(0, readyAt - now);
};

/**
 * AD-LOG-02 Two-step verification (route /login/verify, AUTH-004), Figma 322:32637 and states.
 * Opened by Login after a two_step_required answer; the challenge lives only in the auth slice
 * (memory). Without one (a reload, a typed URL) the page goes to /login.
 * - Default (322:32637): subtitle with the masked mobile and the full name; Resend code is
 *   disabled with a countdown until resendReadyAt (server time, authApi resendReadyAtOf).
 * - Verifying (339:36214): the code field is read-only (locked, same look as in Figma), Resend is
 *   disabled and Verify code shows its spinner.
 * - Success (322:32933): signed_in stores the token and user (authApi, memory only) and shows the
 *   success alert from shared alerts.verifiedTitle / verifiedText, then Home opens (AUTH-Q-003).
 * - Wrong code (322:32705): 401 TWO_STEP_CODE_WRONG puts the API's error.message (tries left)
 *   under the field; the typed code stays.
 * - Code expired (322:32781): 401 TWO_STEP_CODE_EXPIRED shows the alert (title the API's
 *   error.message, body alerts.codeExpiredText), clears the field and disables Verify code until a
 *   code is typed. The Figma frame uses the error tint and icon, so the error tone is used.
 * - Resend (322:32856): a new code shows the info alert (alerts.codeResentTitle with the time the
 *   SMS was sent, codeResentText with the masked mobile), clears the field and restarts the
 *   countdown from resendAvailableAt. 429 TWO_STEP_RESEND_TOO_EARLY restarts it from
 *   details.retryAfterSeconds and shows the API's message.
 * - TWO_STEP_ATTEMPTS_EXHAUSTED, TWO_STEP_CHALLENGE_ENDED, TWO_STEP_RESEND_LIMIT (and a 422 on the
 *   challenge token) end the attempt: back to /login with the API's message in the Login alert
 *   (no design, assumed in figma.md). Other failures (429, 500, network) show the error alert.
 */
export default function TwoStepVerification() {
  const challenge = useSelector(selectTwoStep);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  // The page asked for before /login, carried here by Login (AUTH-006 review); safe paths only.
  const fromState = useLocation().state?.from;
  const returnFrom = returnFromOf(fromState);
  const returnTo = returnPathOf(fromState);
  const { data: branding, error: brandingError } = useGetBrandingQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [verifyTwoStep] = useVerifyTwoStepMutation();
  const [resendTwoStep, { isLoading: resending }] = useResendTwoStepMutation();
  const [alert, setAlert] = useState(null);
  const [expired, setExpired] = useState(false);
  const [verified, setVerified] = useState(null);
  const [schoolMissing, setSchoolMissing] = useState(false);
  const [focusCode, setFocusCode] = useState(false);
  const msUntilResend = useMsUntil(challenge?.resendReadyAt ?? null);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    setValue,
    clearErrors,
    control,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: joiResolver(twoStepVerifySchema, VALIDATION_OPTIONS),
    defaultValues: { challengeToken: challenge?.challengeToken ?? '', code: '' },
  });
  const code = useWatch({ control, name: 'code' });

  // The field takes the focus once the request has settled (focusCode is reset when the next
  // request starts).
  useEffect(() => {
    if (!isSubmitting && !resending && focusCode) setFocus('code');
  }, [isSubmitting, resending, focusCode, setFocus]);

  // Success: Home opens after a moment (the challenge was already dropped from memory when the
  // answer arrived; `verified` is the page's own copy for the Success display).
  useEffect(() => {
    if (!verified) return undefined;
    const timer = setTimeout(() => navigate(returnTo, { replace: true }), SUCCESS_REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [verified, navigate, returnTo]);

  if (schoolMissing || isSchoolNotFound(brandingError)) return <NotFound />;
  // No attempt in memory (reload, typed URL, or the attempt ended): back to /login.
  const shown = challenge ?? verified;
  if (!shown) return <Navigate to="/login" replace state={{ from: returnFrom }} />;

  const endAttempt = (message) => dispatch(twoStepEnded({ notice: message }));

  // A failure shared by verify and resend. Returns true when it was handled here.
  const handleCommonError = (requestError) => {
    if (isSchoolNotFound(requestError)) {
      setSchoolMissing(true);
      return true;
    }
    const apiError = requestError?.data?.error;
    if (ENDING_CODES.has(apiError?.code) && apiError.message) {
      endAttempt(apiError.message);
      return true;
    }
    // A 422 on the challenge token (not typed by the person): the attempt cannot go on.
    const tokenMessage = apiError?.fields?.challengeToken?.[0];
    if (tokenMessage) {
      endAttempt(tokenMessage);
      return true;
    }
    return false;
  };

  const submit = async (values) => {
    setAlert(null);
    setExpired(false);
    setFocusCode(false);
    try {
      const result = await verifyTwoStep(values).unwrap();
      if (result?.status === LOGIN_STATUS.SIGNED_IN) {
        // The attempt is over: the challenge leaves memory at once, even if the page is left
        // before Home opens. The Success state keeps showing the page's copy.
        setVerified(challenge);
        dispatch(twoStepEnded());
        setAlert({
          tone: 'success',
          title: authMessages.alerts.verifiedTitle,
          text: authMessages.alerts.verifiedText,
        });
      }
    } catch (verifyError) {
      if (handleCommonError(verifyError)) return;
      const apiError = verifyError?.data?.error;
      if (apiError?.code === ERROR_CODES.TWO_STEP_CODE_WRONG.code && apiError.message) {
        if (Number.isFinite(apiError.details?.triesLeft)) {
          dispatch(twoStepUpdated({ triesLeft: apiError.details.triesLeft }));
        }
        setError('code', { type: 'server', message: apiError.message });
        setFocusCode(true);
        return;
      }
      if (apiError?.code === ERROR_CODES.TWO_STEP_CODE_EXPIRED.code && apiError.message) {
        setValue('code', '');
        setExpired(true);
        setAlert({
          tone: 'error',
          title: apiError.message,
          text: authMessages.alerts.codeExpiredText,
        });
        setFocusCode(true);
        return;
      }
      // 422: the messages go under the field; anything else goes into the alert.
      const formMessage = applyServerErrors(verifyError, setError);
      if (apiError?.fields?.code?.length) {
        setFocusCode(true);
        return;
      }
      setAlert({ tone: 'error', title: formMessage, text: null });
    }
  };

  const onInvalid = (formErrors) => {
    setAlert((current) => (current?.tone === 'error' && !expired ? null : current));
    // The challenge token is not typed by the person: an invalid one ends the attempt.
    if (formErrors.challengeToken?.message) endAttempt(formErrors.challengeToken.message);
  };

  const resend = async () => {
    setFocusCode(false);
    try {
      const result = await resendTwoStep({ challengeToken: challenge.challengeToken }).unwrap();
      dispatch(
        twoStepUpdated({
          codeExpiresAt: result.codeExpiresAt,
          resendAvailableAt: result.resendAvailableAt,
          mobileMasked: result.mobileMasked ?? challenge.mobileMasked,
          resendReadyAt: result.resendReadyAt,
        }),
      );
      setValue('code', '');
      clearErrors('code');
      setExpired(false);
      setAlert({
        tone: 'info',
        title: formatMessage(authMessages.alerts.codeResentTitle, {
          // An unreadable codeSentAt shows the time the answer arrived, never "null".
          time: formatSentTime(result.codeSentAt) ?? formatSentTime(new Date().toISOString()),
        }),
        text: formatMessage(authMessages.alerts.codeResentText, {
          mobile: result.mobileMasked ?? challenge.mobileMasked,
        }),
      });
      setFocusCode(true);
    } catch (resendError) {
      if (handleCommonError(resendError)) return;
      const apiError = resendError?.data?.error;
      if (apiErrorCodeOf(resendError) === ERROR_CODES.TWO_STEP_RESEND_TOO_EARLY.code) {
        const seconds = apiError.details?.retryAfterSeconds;
        if (Number.isFinite(seconds)) {
          const arrived = Number.isFinite(resendError.receivedAt)
            ? resendError.receivedAt
            : Date.now();
          dispatch(twoStepUpdated({ resendReadyAt: arrived + seconds * 1000 }));
        }
      }
      setAlert({ tone: 'error', title: applyServerErrors(resendError, setError), text: null });
    }
  };

  const busy = isSubmitting;
  // Verifying or verified: the field is read-only and Verify code shows its spinner.
  const verifying = busy || Boolean(verified);
  // A resend in flight also locks the field and Verify code (without the spinner).
  const locked = verifying || resending;
  const waiting = msUntilResend > 0;
  const resendLabel = waiting
    ? `Resend code (again in ${countdownText(msUntilResend)})`
    : 'Resend code';

  return (
    <AuthLayout
      brandBusy={!branding && !brandingError}
      brandTop={branding && <BrandLogo logoUrl={branding.logoUrl} shortName={branding.shortName} />}
      brandMessage={<SchoolBrandMessage branding={branding} />}
      brandFooter={<SchoolAccessNote branding={branding} />}
    >
      <AuthCard
        as="form"
        noValidate
        onSubmit={(event) => {
          // A resend in flight: Enter in the field sends nothing (Verify code is disabled).
          if (resending) {
            event.preventDefault();
            return undefined;
          }
          return handleSubmit(submit, onInvalid)(event);
        }}
        aria-labelledby="two-step-title"
        aria-busy={busy || undefined}
      >
        <div className={styles.heading}>
          <h1 id="two-step-title" className={styles.title}>
            Enter the 6-digit code
          </h1>
          <p className={styles.subtitle}>
            We sent it by SMS to <span className={styles.nowrap}>{shown.mobileMasked}</span> for{' '}
            {shown.fullName}. The code works for {CODE_MINUTES} minutes.
          </p>
        </div>
        {alert && (
          <Alert tone={alert.tone} title={alert.title}>
            {alert.text}
          </Alert>
        )}
        <TextInput
          label="Verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          spellCheck={false}
          readOnly={locked}
          aria-readonly={locked || undefined}
          error={errors.code?.message}
          {...register('code')}
        />
        <div className={styles.options}>
          <TertiaryButton size="S" disabled={locked || waiting || resending} onClick={resend}>
            {resendLabel}
          </TertiaryButton>
        </div>
        <PrimaryButton
          type="submit"
          size="L"
          fullWidth
          loading={verifying}
          disabled={resending || (expired && !code)}
        >
          Verify code
        </PrimaryButton>
        <p className={styles.securityNote}>
          Two-step verification is required for school admin roles.
        </p>
      </AuthCard>
    </AuthLayout>
  );
}
