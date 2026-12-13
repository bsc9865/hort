import { appGrantRequestSchema, EXTENSION_CALLBACK } from '@hort/shared';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../api/auth.js';
import { api, unwrap } from '../api/client.js';
import { AuthCard } from '../components/AuthCard.js';
import { Button } from '../components/Button.js';
import { ErrorAlert } from '../components/ErrorAlert.js';

const searchSchema = z.object({
  port: z.coerce.number().optional().catch(undefined),
  /** The iPhone app (ADR 0087) instead of a port. */
  callback: z.string().optional().catch(undefined),
  challenge: z.string().optional().catch(undefined),
  state: z.string().optional().catch(undefined),
  name: z.string().optional().catch(undefined),
});

/**
 * "Connect the app" (ADR 0083, 0087): an app opens this page in the browser; after the user
 * confirms, the browser goes back to the app (127.0.0.1 or `hort-app://`) with a one-time code.
 */
export const Route = createFileRoute('/connect-app')({
  validateSearch: searchSchema,
  beforeLoad: async ({ context, location }) => {
    const user = await context.queryClient.query({ ...meQuery, staleTime: 'static' });
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: ConnectAppPage,
});

function ConnectAppPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: user } = useSuspenseQuery(meQuery);
  const request = appGrantRequestSchema.safeParse(Route.useSearch());
  const forExtension = request.success && request.data.callback === EXTENSION_CALLBACK;
  const title = forExtension ? t('desktop.grant.extensionTitle') : t('desktop.grant.title');
  const grant = useMutation({
    mutationFn: async () => {
      if (!request.success) throw new Error('Invalid request');
      const { port, callback, challenge, state, name } = request.data;
      return unwrap(
        api.POST('/auth/app-grants', {
          body: {
            challenge,
            state,
            name,
            ...(port === undefined ? {} : { port }),
            ...(callback === undefined ? {} : { callback }),
          },
        }),
      );
    },
    onSuccess: ({ redirect: target }) => {
      window.location.assign(target);
    },
  });

  if (!request.success) {
    return (
      <AuthCard title={title}>
        <p role="alert" className="text-sm">
          {t('desktop.grant.invalid')}
        </p>
      </AuthCard>
    );
  }
  if (grant.isSuccess) {
    return (
      <AuthCard title={t('desktop.grant.doneTitle')}>
        <p role="status" className="text-sm">
          {t('desktop.grant.doneText')}
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={title}>
      <p className="mb-2 text-sm">
        {t('desktop.grant.question', { name: request.data.name, email: user?.email ?? '' })}
      </p>
      <p className="mb-4 text-sm text-muted">
        {forExtension ? t('desktop.grant.extensionWarning') : t('desktop.grant.warning')}
      </p>
      <div className="flex flex-col gap-3">
        <ErrorAlert error={grant.error} />
        <Button
          disabled={grant.isPending}
          onClick={() => {
            grant.mutate();
          }}
        >
          {t('desktop.grant.confirm')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            void navigate({ to: '/' });
          }}
        >
          {t('common.cancel')}
        </Button>
      </div>
    </AuthCard>
  );
}
