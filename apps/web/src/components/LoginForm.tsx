import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { User } from '@hort/shared';
import { login, loginWithSecondFactor } from '../api/auth.js';
import { validateEmail, validateRequired } from '../lib/validation.js';
import { formString } from '../lib/form.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';

interface FieldErrors {
  email?: string | undefined;
  password?: string | undefined;
}

export function LoginForm({ onSuccess }: { onSuccess: (user: User) => void }) {
  const { t } = useTranslation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [challenge, setChallenge] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: login,
    onSuccess: (result) => {
      if ('challenge' in result) setChallenge(result.challenge);
      else onSuccess(result.user);
    },
  });

  if (challenge) {
    return (
      <SecondFactorForm
        challenge={challenge}
        onSuccess={onSuccess}
        onBack={() => {
          setChallenge(null);
          mutation.reset();
        }}
      />
    );
  }

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = formString(data, 'email');
    const password = formString(data, 'password');
    const next = { email: validateEmail(email, t), password: validateRequired(password, t) };
    setErrors(next);
    if (next.email || next.password) return;
    mutation.mutate({ email, password });
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={mutation.error} />
      <TextField
        label={t('auth.email')}
        name="email"
        type="email"
        autoComplete="email"
        required
        error={errors.email}
      />
      <TextField
        label={t('auth.password')}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        error={errors.password}
      />
      <Button type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? t('auth.submitting') : t('auth.login')}
      </Button>
    </form>
  );
}

/** Second sign-in step: a code from the authenticator app or a recovery code. */
function SecondFactorForm({
  challenge,
  onSuccess,
  onBack,
}: {
  challenge: string;
  onSuccess: (user: User) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState<string>();
  const mutation = useMutation({
    mutationFn: (code: string) => loginWithSecondFactor(challenge, code),
    onSuccess: (user) => {
      onSuccess(user);
    },
  });
  // The password form was replaced: continue in the code field.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector('input')?.focus();
  }, []);

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = formString(new FormData(event.currentTarget), 'code');
    const required = validateRequired(code, t);
    setError(required);
    if (!required) mutation.mutate(code);
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t('twoFactor.loginTitle')}</h2>
      <p className="text-sm text-muted">{t('twoFactor.loginIntro')}</p>
      <ErrorAlert error={mutation.error} />
      <TextField
        label={t('twoFactor.loginCode')}
        name="code"
        autoComplete="one-time-code"
        inputMode="text"
        required
        error={error}
      />
      <Button type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? t('auth.submitting') : t('twoFactor.verify')}
      </Button>
      <Button variant="ghost" onClick={onBack}>
        {t('twoFactor.back')}
      </Button>
    </form>
  );
}
