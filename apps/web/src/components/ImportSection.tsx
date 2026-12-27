import { IMPORT_MAX_BYTES, type ImportResult } from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { api, ApiRequestError, unwrap } from '../api/client.js';
import { collectionKeys } from '../api/collections.js';
import { dashboardKeys } from '../api/dashboard.js';
import { importBookmarks } from '../api/imports.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { HelpButton } from '../help/HelpButton.js';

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
    onSuccess: async (data) => {
      setLast(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
        // A Hort backup brings its cockpit along.
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]);
    },
  });
  // Hacker News has no export file: its favorites are read by user name (ADR 0068).
  const hnId = useId();
  const [hnUser, setHnUser] = useState('');
  const hackerNews = useMutation({
    mutationFn: (username: string) =>
      unwrap(api.POST('/imports/hackernews', { body: { username, skipDuplicates: true } })),
    onSuccess: async (data) => {
      setLast(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
      ]);
    },
  });
  const [last, setLast] = useState<ImportResult | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  // A finished import: shown right away (it may be below the fold); its status box announces it.
  // No toast: it would only repeat the first line and cover the next-step buttons (review 3, N-K6).
  useEffect(() => {
    if (!last) return;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- jsdom (tests) has no scrollIntoView
    resultRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [last]);

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setClientError(null);
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setFileError(t('import.noFile'));
      return;
    }
    if (file.size === 0) {
      setFileError(t('import.emptyFile'));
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

  const result = last;

  return (
    <section
      aria-labelledby="import-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="import-title" className="text-lg font-semibold">
          {t('import.title')}
        </h2>
        <HelpButton topic="import" label={t('import.title')} />
      </div>
      <p className="text-sm text-muted">{t('import.intro')}</p>
      <details className="rounded-lg border border-border px-4 py-2 text-sm">
        <summary className="cursor-pointer py-1 font-medium">{t('import.howTo.title')}</summary>
        <ul className="mt-2 flex flex-col gap-1.5">
          {(['chrome', 'edge', 'firefox', 'safari'] as const).map((browser) => (
            <li key={browser}>{t(`import.howTo.${browser}`)}</li>
          ))}
        </ul>
        <p className="mt-2 mb-1 text-muted">{t('import.howTo.then')}</p>
      </details>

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

      {/* Right below the button, scrolled into view: the result is not missed. */}
      <div role="status" ref={resultRef} className="scroll-mt-4">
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
              <>
                <p className="mt-2 text-sm text-muted">{t('import.backgroundHint')}</p>
                {/* The next steps after an import (ADR 0091). A restored backup brought its
                    cockpit along: building one from the collections would add a second set. */}
                <div className="mt-3 flex flex-wrap gap-2">
                  {result.collectionsCreated > 0 && result.tabsCreated === 0 ? (
                    <Link
                      to="/"
                      search={{ create: 'from-collections' }}
                      className="inline-flex min-h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-fg hover:opacity-90"
                    >
                      {t('import.nextCockpit')}
                    </Link>
                  ) : null}
                  <Link
                    to="/library"
                    className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted"
                  >
                    {t('import.nextLibrary')}
                  </Link>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      <details className="border-t border-border pt-3 text-sm">
        <summary className="cursor-pointer py-1 font-medium">{t('import.otherSources')}</summary>
        <p className="mt-2 text-muted">{t('import.otherIntro')}</p>
        <form
          noValidate
          className="mt-4 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (hnUser.trim() !== '') hackerNews.mutate(hnUser.trim());
          }}
        >
          <ErrorAlert error={hackerNews.error} />
          <label htmlFor={hnId} className="text-sm font-medium">
            {t('import.hackerNews')}
          </label>
          <p className="text-xs text-muted">{t('import.hackerNewsHint')}</p>
          <div className="flex flex-wrap gap-2">
            <input
              id={hnId}
              value={hnUser}
              autoComplete="off"
              maxLength={15}
              onChange={(event) => {
                setHnUser(event.target.value);
              }}
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={hackerNews.isPending || hnUser.trim() === ''}
            >
              {hackerNews.isPending ? t('import.importing') : t('import.hackerNewsSubmit')}
            </Button>
          </div>
        </form>
      </details>
    </section>
  );
}
