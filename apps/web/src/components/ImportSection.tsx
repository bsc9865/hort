import { IMPORT_MAX_BYTES, type ImportResult } from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { ApiRequestError } from '../api/client.js';
import { importBookmarks } from '../api/imports.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';

const RESULT_KEYS = [
  'created',
  'duplicatesSkipped',
  'merged',
  'invalidSkipped',
  'collectionsCreated',
  'tagsCreated',
  'tabsCreated',
] as const satisfies readonly (keyof ImportResult)[];

export function ImportSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileId = useId();
  const fileErrorId = useId();
  const [fileError, setFileError] = useState<string>();
  const [clientError, setClientError] = useState<unknown>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const skipInput = useRef<HTMLInputElement>(null);

  const mutation = useMutation({
    mutationFn: ({ file, skipDuplicates }: { file: File; skipDuplicates: boolean }) =>
      importBookmarks(file, skipDuplicates),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setClientError(null);
    const file = fileInput.current?.files?.[0];
    if (!file || file.size === 0) {
      setFileError(t('import.noFile'));
      return;
    }
    setFileError(undefined);
    if (file.size > IMPORT_MAX_BYTES) {
      // Checked locally too, so nobody waits for a pointless upload.
      setClientError(new ApiRequestError('FILE_TOO_LARGE', 413));
      return;
    }
    mutation.mutate({ file, skipDuplicates: skipInput.current?.checked ?? true });
  }

  const result = mutation.data;

  return (
    <section
      aria-labelledby="import-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="import-title" className="text-lg font-semibold">
        {t('import.title')}
      </h2>
      <p className="text-sm text-muted">{t('import.intro')}</p>

      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <ErrorAlert error={clientError ?? mutation.error} />
        <div className="flex flex-col gap-1">
          <label htmlFor={fileId} className="text-sm font-medium">
            {t('import.file')}
          </label>
          <input
            ref={fileInput}
            id={fileId}
            name="file"
            type="file"
            accept=".html,.htm,.json,.csv,.zip,text/html,application/json,text/csv,application/zip"
            aria-invalid={fileError ? true : undefined}
            aria-describedby={fileError ? fileErrorId : undefined}
            className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-bg file:px-3 file:py-1.5 file:text-sm"
          />
          {fileError ? (
            <p id={fileErrorId} className="text-sm text-danger">
              {fileError}
            </p>
          ) : null}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input ref={skipInput} type="checkbox" name="skipDuplicates" defaultChecked />
          {t('import.skipDuplicates')}
        </label>
        <Button type="submit" className="self-start" disabled={mutation.isPending}>
          {mutation.isPending ? t('import.importing') : t('import.submit')}
        </Button>
      </form>

      <div role="status">
        {result ? (
          <div className="rounded-lg border border-border p-4">
            <h3 className="mb-2 font-semibold">{t('import.resultTitle')}</h3>
            <p className="mb-2 text-sm">
              {t('import.format', { name: t(`import.formats.${result.format}`) })}
            </p>
            <ul className="list-disc pl-5 text-sm">
              {RESULT_KEYS.filter((key) => key === 'created' || result[key] > 0).map((key) => (
                <li key={key}>{t(`import.${key}`, { count: result[key] })}</li>
              ))}
            </ul>
            {result.created > 0 ? (
              <p className="mt-2 text-sm text-muted">{t('import.backgroundHint')}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
