import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, unwrap } from '../api/client.js';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { onStartTour } from '../lib/tour.js';
import { Tour } from './Tour.js';

/** Whether the account has saved anything yet (a fresh account gets the tour right away). */
async function hasBookmarks(): Promise<boolean> {
  const list = await unwrap(api.GET('/bookmarks', { params: { query: { limit: 1 } } }));
  return list.items.length > 0;
}

/**
 * Offers the introduction once per account (ADR 0104): a fresh account starts it right away,
 * an account that is already in use gets a small note instead. Taking or skipping it settles it
 * for every device; the help page and the command palette start it again.
 */
export function TourHost() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQuery);
  const [mode, setMode] = useState<'off' | 'tour' | 'hint'>('off');
  const decided = useRef(false);

  useEffect(
    () =>
      onStartTour(() => {
        setMode('tour');
      }),
    [],
  );

  useEffect(() => {
    if (decided.current || settings.data?.tour !== 'pending') return;
    decided.current = true;
    hasBookmarks().then(
      (has) => {
        setMode((current) => (current === 'off' ? (has ? 'hint' : 'tour') : current));
      },
      (error: unknown) => {
        // Not offered now; it is offered again on the next visit.
        console.warn('Could not check for the introduction', error);
      },
    );
  }, [settings.data]);

  const settle = useMutation({
    mutationFn: () => updateSettings({ tour: 'done' }),
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsKeys.all, saved);
    },
  });
  const finish = useCallback(() => {
    setMode('off');
    if (settings.data?.tour !== 'done') settle.mutate();
  }, [settings.data?.tour, settle]);

  if (mode === 'tour') return <Tour onFinish={finish} />;
  if (mode !== 'hint') return null;
  return (
    <aside
      aria-labelledby="tour-hint-title"
      className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-accent bg-accent-soft/50 p-4"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 id="tour-hint-title" className="font-semibold">
          {t('tour.hintTitle')}
        </h2>
        <p className="text-sm text-fg-secondary">{t('tour.hintText')}</p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={finish}
          className="rounded-full border border-border bg-surface px-4 py-1.5 text-sm font-medium"
        >
          {t('tour.hintLater')}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('tour');
          }}
          className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-accent-fg"
        >
          {t('tour.hintStart')}
        </button>
      </div>
    </aside>
  );
}
