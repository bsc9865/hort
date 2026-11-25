import { IMPORT_MAX_BYTES } from '@hort/shared';
import { useTranslation } from 'react-i18next';
import { ApiRequestError } from '../api/client.js';

/** Shows a translated message for an API or network error. */
export function ErrorAlert({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  const code = error instanceof ApiRequestError ? error.code : 'INTERNAL';
  return (
    <div
      role="alert"
      className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
    >
      {t(`errors.${code}`, { max: IMPORT_MAX_BYTES / 1024 / 1024 })}
    </div>
  );
}
