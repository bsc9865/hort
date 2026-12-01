import { useTranslation } from 'react-i18next';

/**
 * "Sign in with …" (ADR 0080): a plain link, the server redirects to the identity provider.
 * `invite` lets a new account be created for the signed-in address.
 */
export function SsoButton({
  label,
  redirect,
  invite,
}: {
  label: string;
  redirect?: string | undefined;
  invite?: string | undefined;
}) {
  const { t } = useTranslation();
  const params = new URLSearchParams({
    ...(redirect ? { redirect } : {}),
    ...(invite ? { invite } : {}),
  }).toString();
  return (
    <a
      href={`/api/auth/oidc/login${params ? `?${params}` : ''}`}
      className="flex w-full items-center justify-center rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:brightness-95"
    >
      {t('sso.button', { label })}
    </a>
  );
}

/** "or" between single sign-on and the password form. */
export function OrDivider() {
  const { t } = useTranslation();
  return (
    <div className="my-4 flex items-center gap-3 text-xs text-muted" aria-hidden="true">
      <span className="h-px flex-1 bg-border" />
      {t('sso.or')}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
