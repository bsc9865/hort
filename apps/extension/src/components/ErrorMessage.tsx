import { useTranslation } from 'react-i18next';
import { HortError } from '../lib/client.js';

/** Translated message for a failed API call. */
export function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  const code = error instanceof HortError ? error.code : 'INTERNAL';
  return (
    <p
      role="alert"
      className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
    >
      {code === 'UNAUTHORIZED' || code === 'FORBIDDEN'
        ? t('extension.unauthorized')
        : t(`errors.${code}`, { max: 0 })}
    </p>
  );
}
