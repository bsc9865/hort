import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authKeys, authStatusQuery, meQuery } from '../api/auth.js';
import { AuthCard } from '../components/AuthCard.js';
import { LoginForm } from '../components/LoginForm.js';
import { changeLocale } from '../i18n.js';
import { redirectSearchSchema, safeRedirect } from '../lib/redirect.js';
import { OrDivider, SsoButton } from '../components/SsoButton.js';
import { ssoErrorSchema, type User } from '@hort/shared';
import { BrowserSignIn } from '../components/BrowserSignIn.js';
import { desktopInfo, desktopNeedsServer, isDesktop } from '../lib/desktop.js';
import { hostname } from '../lib/url.js';

const loginSearchSchema = redirectSearchSchema.extend({
  /** Why a single sign-on attempt came back here (ADR 0080). */
  sso: ssoErrorSchema.optional().catch(undefined),
});

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    if (await desktopNeedsServer()) throw redirect({ to: '/connect' });
    if (await context.queryClient.query({ ...meQuery, staleTime: 'static' })) {
      throw redirect({ to: safeRedirect(search.redirect) });
    }
    const status = await context.queryClient.query({ ...authStatusQuery, staleTime: 'static' });
    if (status.setupRequired) throw redirect({ to: '/register' });
    const info = isDesktop ? await desktopInfo() : null;
    // The iPhone app signs in with the password for now (browser sign-in follows, ADR 0087).
    return {
      status,
      server: info?.serverUrl ?? null,
      browserSignIn: info !== null && !info.mobile,
    };
  },
  component: LoginPage,
});

function LoginPage() {
  const { t } = useTranslation();
  const { status, server, browserSignIn } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const signedIn = (user: User) => {
    queryClient.setQueryData(authKeys.me, user);
    void changeLocale(user.locale);
    void navigate({ to: safeRedirect(search.redirect) });
  };
  const passwordForm = <LoginForm onSuccess={signedIn} />;

  return (
    <AuthCard title={t('auth.loginTitle')}>
      {search.sso ? (
        <p role="alert" className="mb-4 rounded-md border border-danger bg-danger-bg p-3 text-sm">
          {t(`sso.errors.${search.sso}`)}
        </p>
      ) : null}
      {browserSignIn ? (
        // The provider's pages run in the browser; the app gets the session from there.
        <>
          <BrowserSignIn
            label={
              status.ssoLabel
                ? t('sso.button', { label: status.ssoLabel })
                : t('desktop.signIn.button')
            }
            onSignedIn={signedIn}
          />
          {status.ssoOnly ? null : <OrDivider />}
        </>
      ) : status.ssoLabel ? (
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
      {server ? (
        <p className="mt-4 text-center text-sm text-muted">
          {t('desktop.connect.current', { server: hostname(server) })}{' '}
          <Link to="/connect" className="text-accent underline">
            {t('desktop.connect.change')}
          </Link>
        </p>
      ) : null}
    </AuthCard>
  );
}
