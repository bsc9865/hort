import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { User } from '@hort/shared';
import { login } from '../api/auth.js';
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
  const mutation = useMutation({ mutationFn: login, onSuccess });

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
