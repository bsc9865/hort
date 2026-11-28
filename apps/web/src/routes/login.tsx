import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authKeys, authStatusQuery, meQuery } from '../api/auth.js';
import { AuthCard } from '../components/AuthCard.js';
import { LoginForm } from '../components/LoginForm.js';
import { changeLocale } from '../i18n.js';
import { redirectSearchSchema, safeRedirect } from '../lib/redirect.js';

export const Route = createFileRoute('/login')({
  validateSearch: redirectSearchSchema,
  beforeLoad: async ({ context, search }) => {
    if (await context.queryClient.query({ ...meQuery, staleTime: 'static' })) {
      throw redirect({ to: safeRedirect(search.redirect) });
    }
    const status = await context.queryClient.query({ ...authStatusQuery, staleTime: 'static' });
    if (status.setupRequired) throw redirect({ to: '/register' });
    return { status };
  },
  component: LoginPage,
});

function LoginPage() {
  const { t } = useTranslation();
  const { status } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return (
    <AuthCard title={t('auth.loginTitle')}>
      <LoginForm
        onSuccess={(user) => {
          queryClient.setQueryData(authKeys.me, user);
          void changeLocale(user.locale);
          void navigate({ to: safeRedirect(search.redirect) });
        }}
      />
      {status.mailEnabled ? (
        <p className="mt-4 text-center text-sm">
          <Link to="/forgot-password" className="text-accent underline">
            {t('forgot.link')}
          </Link>
        </p>
      ) : null}
      {status.registrationOpen ? (
        <p className="mt-4 text-center text-sm text-muted">
          {t('auth.noAccount')}{' '}
          <Link to="/register" className="text-accent underline">
            {t('auth.register')}
          </Link>
        </p>
      ) : null}
    </AuthCard>
  );
}
