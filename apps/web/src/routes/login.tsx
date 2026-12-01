import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authKeys, authStatusQuery, meQuery } from '../api/auth.js';
import { AuthCard } from '../components/AuthCard.js';
import { LoginForm } from '../components/LoginForm.js';
import { changeLocale } from '../i18n.js';
import { redirectSearchSchema, safeRedirect } from '../lib/redirect.js';
import { OrDivider, SsoButton } from '../components/SsoButton.js';
import { ssoErrorSchema } from '@hort/shared';

const loginSearchSchema = redirectSearchSchema.extend({
  /** Why a single sign-on attempt came back here (ADR 0080). */
  sso: ssoErrorSchema.optional().catch(undefined),
});

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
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
  const passwordForm = (
    <LoginForm
      onSuccess={(user) => {
        queryClient.setQueryData(authKeys.me, user);
        void changeLocale(user.locale);
        void navigate({ to: safeRedirect(search.redirect) });
      }}
    />
  );

  return (
    <AuthCard title={t('auth.loginTitle')}>
      {search.sso ? (
        <p role="alert" className="mb-4 rounded-md border border-danger bg-danger-bg p-3 text-sm">
          {t(`sso.errors.${search.sso}`)}
        </p>
      ) : null}
      {status.ssoLabel ? (
        <>
          <SsoButton label={status.ssoLabel} redirect={search.redirect} />
          {status.ssoOnly ? null : <OrDivider />}
        </>
      ) : null}
      {status.ssoOnly ? (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted">{t('sso.adminPassword')}</summary>
          <div className="mt-3">{passwordForm}</div>
        </details>
      ) : (
        passwordForm
      )}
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
