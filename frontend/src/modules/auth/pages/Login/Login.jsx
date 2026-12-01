import { useForm } from 'react-hook-form';
import { joiResolver } from '@hookform/resolvers/joi';
import { loginSchema, VALIDATION_OPTIONS } from '@real-estate/shared';
import {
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
import { isSchoolNotFound, useGetBrandingQuery } from '../../api/authApi.js';
import { SchoolAccessNote, SchoolBrandMessage } from '../../components/SchoolBrand/SchoolBrand.jsx';
import styles from './Login.module.css';

/**
 * AD-LOG-01 Login / Default (Figma 263:2), route /login.
 * Branding comes from GET /api/schools/current/branding, asked again on every visit. While it
 * loads (or if it fails for a reason other than SCHOOL_NOT_FOUND, after the retries in authApi)
 * the layout and card render without the school texts: there is no design for a failed state
 * (design question in docs/modules/auth/figma.md), so nothing else is shown.
 * An unknown or inactive school (404 SCHOOL_NOT_FOUND) shows the app's NotFound page.
 * Submitting is AUTH-002: the form is wired to react-hook-form with the shared loginSchema, but
 * submit does nothing yet.
 */
export default function Login() {
  const { data: branding, error } = useGetBrandingQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const {
    register,
    formState: { errors },
  } = useForm({
    resolver: joiResolver(loginSchema, VALIDATION_OPTIONS),
    defaultValues: { identifier: '', password: '', keepLoggedIn: false },
  });

  if (isSchoolNotFound(error)) return <NotFound />;

  const onSubmit = (event) => {
    // AUTH-002 replaces this with handleSubmit(login).
    event.preventDefault();
  };

  return (
    <AuthLayout
      brandBusy={!branding && !error}
      brandTop={branding && <BrandLogo logoUrl={branding.logoUrl} shortName={branding.shortName} />}
      brandMessage={<SchoolBrandMessage branding={branding} />}
      brandFooter={<SchoolAccessNote branding={branding} />}
    >
      <AuthCard as="form" noValidate onSubmit={onSubmit} aria-labelledby="login-title">
        <div className={styles.heading}>
          <h1 id="login-title" className={styles.title}>
            Log in
          </h1>
          <p className={styles.subtitle}>
            {branding?.shortName && `Use your ${branding.shortName} staff email or staff ID.`}
          </p>
        </div>
        <TextInput
          label="Email or staff ID"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.identifier?.message}
          {...register('identifier')}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <div className={styles.options}>
          <Checkbox
            label="Keep me logged in"
            error={errors.keepLoggedIn?.message}
            {...register('keepLoggedIn')}
          />
          {/* AD-LOG-03 Forgot password has no design yet (AUTH-Q-002, AUTH-007): not wired. */}
          <TertiaryButton size="S">Forgot password?</TertiaryButton>
        </div>
        <PrimaryButton type="submit" size="L" fullWidth>
          Log in
        </PrimaryButton>
        <p className={styles.securityNote}>Protected by two-step verification for admin roles.</p>
      </AuthCard>
    </AuthLayout>
  );
}
