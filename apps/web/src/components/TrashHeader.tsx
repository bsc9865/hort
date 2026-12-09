import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, bookmarkListQuery, emptyTrash } from '../api/bookmarks.js';
import { dashboardKeys } from '../api/dashboard.js';
import { settingsQuery } from '../api/settings.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

/** Retention note and "Empty trash" (with confirmation) above the trash listing. */
export function TrashHeader() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery(settingsQuery);
  // Same cache entry as the listing below: no extra request.
  const listing = useInfiniteQuery(bookmarkListQuery('', 'trash'));
  const count = listing.data?.pages[0]?.total ?? 0;
  const [asking, setAsking] = useState(false);
  const question = useRef<HTMLDivElement>(null);
  // Focus moves into the question (its Cancel button), so Escape and Enter work right away.
  useEffect(() => {
    if (asking) question.current?.querySelector('button')?.focus();
  }, [asking]);

  const empty = useMutation({
    mutationFn: emptyTrash,
    onSuccess: async (deleted) => {
      setAsking(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]);
      toast(t('trash.emptied', { count: deleted }));
    },
  });

  // Nothing left to delete (e.g. the last one was restored): the question is moot.
  if (asking && count === 0 && listing.isSuccess) setAsking(false);

  const days = settings.data?.trashRetentionDays;
  return (
    <div className="flex flex-col gap-3">
      {days === undefined ? null : (
        <p className="text-sm text-muted">
          {days === 0 ? t('trash.retentionNever') : t('trash.retentionNote', { count: days })}{' '}
          <Link to="/settings" hash="trash-settings" className="underline">
            {t('trash.changeInSettings')}
          </Link>
        </p>
      )}
      <ErrorAlert error={empty.error} />
      {asking ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape is a shortcut for its own Cancel button
        <div
          ref={question}
          role="alert"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setAsking(false);
            }
          }}
          className="flex flex-col gap-2 rounded-md border border-danger bg-danger-bg p-3 text-sm"
        >
          <p>{t('trash.emptyQuestion', { count })}</p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t('trash.cancel')}
            </Button>
            <Button
              className="bg-danger text-bg"
              disabled={empty.isPending}
              onClick={() => {
                empty.mutate();
              }}
            >
              {t('trash.confirm')}
            </Button>
          </div>
        </div>
      ) : count > 0 ? (
        <Button
          variant="secondary"
          className="self-start text-danger"
          onClick={() => {
            setAsking(true);
          }}
        >
          {t('trash.emptyTrash')}
        </Button>
      ) : null}
    </div>
  );
}
