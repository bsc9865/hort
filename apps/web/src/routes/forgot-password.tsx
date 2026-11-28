import { createFileRoute, Link } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, unwrap } from '../api/client.js';
import { AuthCard } from '../components/AuthCard.js';
import { Button } from '../components/Button.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { TextField } from '../components/TextField.js';
import { formString } from '../lib/form.js';

/** Ask for a reset link by e-mail (ADR 0065); the answer never reveals whether the address exists. */
export const Route = createFileRoute('/forgot-password')({ component: ForgotPasswordPage });

function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [error, setError] = useState<string>();

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = formString(new FormData(event.currentTarget), 'email').trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
      setError(t('validation.emailInvalid'));
      return;
    }
    setBusy(true);
    setFailure(null);
    unwrap(api.POST('/auth/forgot-password', { body: { email } }))
      .then(() => {
        setSent(true);
      })
      .catch((caught: unknown) => {
        setFailure(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <AuthCard title={t('forgot.title')}>
      {sent ? (
        <p role="status" className="text-sm">
          {t('forgot.sent')}
        </p>
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-muted">{t('forgot.intro')}</p>
          <ErrorAlert error={failure} />
          <TextField
            label={t('auth.email')}
            name="email"
            type="email"
            autoComplete="email"
            required
            error={error}
            onChange={() => {
              setError(undefined);
            }}
          />
          <Button type="submit" disabled={busy}>
            {t('forgot.submit')}
          </Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link to="/login" className="text-accent underline">
          {t('reset.toLogin')}
        </Link>
      </p>
    </AuthCard>
  );
}
