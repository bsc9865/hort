import type { User } from '@hort/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiRequestError, unwrap } from '../api/client.js';
import { desktop, deviceName, pkcePair, signedInPage } from '../lib/desktop.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';

/**
 * Desktop app (ADR 0083): sign in in the system browser – with single sign-on, passkeys or the
 * browser's password manager – and hand the session to the app.
 */
export function BrowserSignIn({
  label,
  onSignedIn,
}: {
  label: string;
  onSignedIn: (user: User) => void;
}) {
  const { t } = useTranslation();
  const signIn = useMutation({
    mutationFn: async () => {
      const { verifier, challenge, state } = await pkcePair();
      const answer = await desktop.browserSignIn({
        challenge,
        state,
        name: deviceName(),
        page: signedInPage(t('desktop.signIn.pageTitle'), t('desktop.signIn.pageText')),
      });
      if (answer.state !== state) throw new ApiRequestError('APP_GRANT_INVALID', 400);
      const { user } = await unwrap(
        api.POST('/auth/app-grants/exchange', { body: { code: answer.code, verifier } }),
      );
      return user;
    },
    onSuccess: onSignedIn,
  });
  return (
    <div className="flex flex-col gap-3">
      <Button
        className="w-full"
        disabled={signIn.isPending}
        onClick={() => {
          signIn.mutate();
        }}
      >
        {signIn.isPending ? t('desktop.signIn.waiting') : label}
      </Button>
      {signIn.isPending ? (
        <p role="status" className="text-sm text-muted">
          {t('desktop.signIn.hint')}
        </p>
      ) : null}
      {signIn.error instanceof ApiRequestError ? <ErrorAlert error={signIn.error} /> : null}
      {signIn.error && !(signIn.error instanceof ApiRequestError) ? (
        <p
          role="alert"
          className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
        >
          {t('desktop.signIn.failed')}
        </p>
      ) : null}
    </div>
  );
}
