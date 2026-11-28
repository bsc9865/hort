import type { Bookmark } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { rediscoverKeys } from '../api/rediscover.js';
import { markChangesSeen, pageChangesQuery, watchKeys } from '../api/watch.js';
import { Button } from './Button.js';
import { Dialog, DIALOG_ACTIONS } from './Dialog.js';
import { ErrorAlert } from './ErrorAlert.js';

/** The paragraph diff of the last change, with "seen" (ADR 0055). */
function ChangesView({ bookmark, onClose }: { bookmark: Bookmark; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const changes = useQuery(pageChangesQuery(bookmark.id));
  const [error, setError] = useState<unknown>(null);
  const changedAt = changes.data?.watch?.changedAt;

  const seen = () => {
    setError(null);
    markChangesSeen(bookmark.id).then(
      async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
          queryClient.invalidateQueries({ queryKey: watchKeys.all }),
          queryClient.invalidateQueries({ queryKey: rediscoverKeys.all }),
        ]);
        onClose();
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <ErrorAlert error={changes.error ?? error} />
      {changedAt ? (
        <p className="text-sm text-muted">
          {t('watch.changedOn', {
            date: new Intl.DateTimeFormat(i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(changedAt)),
          })}
        </p>
      ) : null}
      <ol
        aria-label={t('watch.diffLabel')}
        className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto"
      >
        {(changes.data?.diff ?? []).map((part, index) =>
          part.kind === 'same' && part.text === '' ? (
            <li key={index} aria-hidden="true" className="text-center text-muted">
              …
            </li>
          ) : (
            <li
              key={index}
              className={`rounded-md border-l-4 px-3 py-1.5 text-sm ${
                part.kind === 'added'
                  ? 'border-palette-green bg-palette-green/10'
                  : part.kind === 'removed'
                    ? 'border-danger bg-danger-bg line-through'
                    : 'border-border text-muted'
              }`}
            >
              {part.kind === 'same' ? null : (
                <span className="sr-only">
                  {part.kind === 'added' ? t('watch.added') : t('watch.removed')}:{' '}
                </span>
              )}
              {part.text}
            </li>
          ),
        )}
      </ol>
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onClose}>
          {t('watch.close')}
        </Button>
        <Button onClick={seen}>{t('watch.markSeen')}</Button>
      </div>
    </div>
  );
}

/** "Page changed" button that opens the diff; nothing unless an unseen change exists. */
export function PageChangedBadge({ bookmark, name }: { bookmark: Bookmark; name: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  if (!bookmark.watch?.unseen) return null;
  return (
    <>
      <button
        type="button"
        className="ml-2 min-h-6 rounded border border-accent px-1.5 py-0.5 align-middle text-xs hover:bg-bg"
        aria-label={t('watch.showChangesLabel', { title: name })}
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('watch.badge')}
      </button>
      <Dialog open={open} onClose={close} title={t('watch.dialogTitle', { title: name })}>
        {open ? <ChangesView bookmark={bookmark} onClose={close} /> : null}
      </Dialog>
    </>
  );
}
