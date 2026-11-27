import { PASSWORD_MIN_LENGTH } from '@hort/shared';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { checkResetLink, resetPassword } from '../api/auth.js';
import { AuthCard } from '../components/AuthCard.js';
import { Button } from '../components/Button.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { TextField } from '../components/TextField.js';
import { formString } from '../lib/form.js';
import { validateNewPassword } from '../lib/validation.js';

/** Set a new password with a link from an administrator (ADR 0042). */
export const Route = createFileRoute('/reset-password')({
  validateSearch: (search): { token?: string } =>
    typeof search.token === 'string' && search.token !== '' ? { token: search.token } : {},
  beforeLoad: async ({ search }) => ({
    link: search.token ? await checkResetLink(search.token) : { valid: false, email: null },
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useTranslation();
  const { link } = Route.useRouteContext();
  const { token } = Route.useSearch();
  const [error, setError] = useState<string>();
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const toLogin = (
    <p className="mt-4 text-center text-sm">
      <Link to="/login" className="text-accent underline">
        {t('reset.toLogin')}
      </Link>
    </p>
  );

  if (!link.valid || !token) {
    return (
      <AuthCard title={t('reset.title')}>
        <p role="status" className="text-sm">
          {t('reset.invalid')}
        </p>
        {toLogin}
      </AuthCard>
    );
  }
  if (done) {
    return (
      <AuthCard title={t('reset.title')}>
        <p role="status" className="text-sm">
          {t('reset.done')}
        </p>
        {toLogin}
      </AuthCard>
    );
  }

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = formString(new FormData(event.currentTarget), 'password');
    const message = validateNewPassword(password, t);
    setError(message);
    if (message) return;
    setBusy(true);
    setFailure(null);
    resetPassword(token, password).then(
      () => {
        setDone(true);
      },
      (caught: unknown) => {
        setBusy(false);
        setFailure(caught);
      },
    );
  };

  return (
    <AuthCard title={t('reset.title')}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t('reset.for', { email: link.email ?? '' })}</p>
        <ErrorAlert error={failure} />
        <TextField
          label={t('reset.password')}
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
          error={error}
        />
        <Button type="submit" disabled={busy}>
          {t('reset.submit')}
        </Button>
      </form>
    </AuthCard>
  );
}
