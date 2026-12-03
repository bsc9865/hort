import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { authKeys, authStatusQuery, checkInvite, meQuery } from '../api/auth.js';
import { AuthCard } from '../components/AuthCard.js';
import { RegisterForm } from '../components/RegisterForm.js';
import { OrDivider, SsoButton } from '../components/SsoButton.js';
import { desktopNeedsServer } from '../lib/desktop.js';

export const Route = createFileRoute('/register')({
  validateSearch: (search): { invite?: string } =>
    typeof search.invite === 'string' && search.invite !== '' ? { invite: search.invite } : {},
  beforeLoad: async ({ context, search }) => {
    if (await desktopNeedsServer()) throw redirect({ to: '/connect' });
    if (await context.queryClient.query({ ...meQuery, staleTime: 'static' }))
      throw redirect({ to: '/' });
    // Always fetch fresh: the first registration closes it for everyone else.
    const status = await context.queryClient.query(authStatusQuery);
    const inviteValid = search.invite ? await checkInvite(search.invite) : null;
    return { status, inviteValid };
  },
  component: RegisterPage,
});

function RegisterPage() {
  const { t } = useTranslation();
  const { status, inviteValid } = Route.useRouteContext();
  const { invite } = Route.useSearch();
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

  if (invite) {
    return (
      <AuthCard title={t('invite.title')}>
        {inviteValid ? (
          <>
            <p className="mb-4 text-sm text-muted">
              {status.ssoOnly ? t('sso.inviteHint') : t('invite.hint')}
            </p>
            {status.ssoLabel ? (
              <>
                <SsoButton label={status.ssoLabel} invite={invite} />
                {status.ssoOnly ? null : <OrDivider />}
              </>
            ) : null}
            {status.ssoOnly ? null : (
              <RegisterForm
                invite={invite}
                onSuccess={(user) => {
                  queryClient.setQueryData(authKeys.me, user);
                  void navigate({ to: '/' });
                }}
              />
            )}
          </>
        ) : (
          <p role="status" className="text-sm">
            {t('invite.invalid')}
          </p>
        )}
        {login}
      </AuthCard>
    );
  }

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
