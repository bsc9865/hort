import { PASSWORD_MIN_LENGTH, isLocale, type User } from '@hort/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { register } from '../api/auth.js';
import { validateEmail, validateNewPassword } from '../lib/validation.js';
import { formString } from '../lib/form.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';

interface FieldErrors {
  email?: string | undefined;
  password?: string | undefined;
}

export function RegisterForm({
  onSuccess,
  invite,
}: {
  onSuccess: (user: User) => void;
  /** Token of an invite link (ADR 0042). */
  invite?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const mutation = useMutation({ mutationFn: register, onSuccess });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = formString(data, 'email');
    const password = formString(data, 'password');
    const next = { email: validateEmail(email, t), password: validateNewPassword(password, t) };
    setErrors(next);
    if (next.email || next.password) return;
    const locale = isLocale(i18n.language) ? i18n.language : undefined;
    mutation.mutate({
      email,
      password,
      ...(locale ? { locale } : {}),
      ...(invite ? { invite } : {}),
    });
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
        autoComplete="new-password"
        required
        hint={t('auth.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        error={errors.password}
      />
      <Button type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? t('auth.submitting') : t('auth.register')}
      </Button>
    </form>
  );
}
