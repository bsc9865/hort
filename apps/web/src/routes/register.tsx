import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authKeys, authStatusQuery, meQuery } from '../api/auth.js';
import { AuthCard } from '../components/AuthCard.js';
import { RegisterForm } from '../components/RegisterForm.js';

export const Route = createFileRoute('/register')({
  beforeLoad: async ({ context }) => {
    if (await context.queryClient.query({ ...meQuery, staleTime: 'static' }))
      throw redirect({ to: '/' });
    // Always fetch fresh: the first registration closes it for everyone else.
    const status = await context.queryClient.query(authStatusQuery);
    return { status };
  },
  component: RegisterPage,
});

function RegisterPage() {
  const { t } = useTranslation();
  const { status } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const login = (
    <p className="mt-4 text-center text-sm text-muted">
      {t('auth.haveAccount')}{' '}
      <Link to="/login" className="text-accent underline">
        {t('auth.login')}
      </Link>
    </p>
  );

  if (!status.registrationOpen) {
    return (
      <AuthCard title={t('auth.registerTitle')}>
        <p role="status" className="text-sm">
          {t('errors.REGISTRATION_CLOSED')}
        </p>
        {login}
      </AuthCard>
    );
  }

  return (
    <AuthCard title={status.setupRequired ? t('auth.setupTitle') : t('auth.registerTitle')}>
      {status.setupRequired ? (
        <p className="mb-4 text-sm text-muted">
          {t('auth.setupIntro')} {t('auth.firstUserHint')}
        </p>
      ) : null}
      <RegisterForm
        onSuccess={(user) => {
          queryClient.setQueryData(authKeys.me, user);
          void queryClient.invalidateQueries({ queryKey: authKeys.status });
          void navigate({ to: '/' });
        }}
      />
      {status.setupRequired ? null : login}
    </AuthCard>
  );
}
