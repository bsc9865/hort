import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthCard } from '../components/AuthCard.js';
import { Button } from '../components/Button.js';
import { TextField } from '../components/TextField.js';
import { desktop, desktopInfo, isDesktop, type ServerError } from '../lib/desktop.js';
import { formString } from '../lib/form.js';

/** Desktop app (ADR 0083): which Hort server to use. */
export const Route = createFileRoute('/connect')({
  beforeLoad: async () => {
    if (!isDesktop) throw redirect({ to: '/' });
    return { current: (await desktopInfo()).serverUrl };
  },
  component: ConnectPage,
});

const SERVER_ERRORS: ServerError[] = ['invalid', 'unreachable', 'not_hort'];

function ConnectPage() {
  const { t } = useTranslation();
  const { current } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ServerError | null>(null);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = formString(new FormData(event.currentTarget), 'server');
    if (url.trim() === '') {
      setError('invalid');
      return;
    }
    setBusy(true);
    setError(null);
    desktop.setServer(url).then(
      async (origin) => {
        if (origin !== current) queryClient.clear();
        await desktopInfo(true);
        await navigate({ to: '/login' });
      },
      (caught: unknown) => {
        setBusy(false);
        setError(
          SERVER_ERRORS.includes(caught as ServerError) ? (caught as ServerError) : 'unreachable',
        );
      },
    );
  };

  return (
    <AuthCard title={t('desktop.connect.title')}>
      <p className="mb-4 text-sm text-muted">{t('desktop.connect.intro')}</p>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <TextField
          label={t('desktop.connect.server')}
          name="server"
          type="url"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://hort.example.org"
          defaultValue={current ?? ''}
          hint={t('desktop.connect.serverHint')}
          error={error ? t(`desktop.connect.errors.${error}`) : undefined}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the only field of the setup page
          autoFocus
        />
        <Button type="submit" disabled={busy}>
          {busy ? t('desktop.connect.checking') : t('desktop.connect.submit')}
        </Button>
        {current ? (
          <Button
            variant="ghost"
            onClick={() => {
              void navigate({ to: '/' });
            }}
          >
            {t('common.cancel')}
          </Button>
        ) : null}
      </form>
    </AuthCard>
  );
}
