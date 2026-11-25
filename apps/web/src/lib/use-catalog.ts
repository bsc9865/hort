import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, updateBookmark } from '../api/bookmarks.js';
import { dashboardKeys } from '../api/dashboard.js';
import { useToast } from '../components/Toast.js';

/**
 * Moves a cockpit link's bookmark to the catalog (its placement is kept hidden) and offers
 * undo, which brings it back to the same position.
 */
export function useMoveToCatalog() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);

  const invalidate = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      ]),
    [queryClient],
  );

  const moveToCatalog = useCallback(
    async (bookmarkId: string) => {
      setError(null);
      try {
        await updateBookmark(bookmarkId, { status: 'catalog' });
      } catch (caught) {
        setError(caught);
        return;
      }
      await invalidate();
      toast(t('catalog.movedToCatalog'), {
        action: {
          label: t('bookmarks.undo'),
          onClick: () => {
            void updateBookmark(bookmarkId, { status: 'active' }).then(
              invalidate,
              (caught: unknown) => {
                setError(caught);
              },
            );
          },
        },
      });
    },
    [invalidate, t, toast],
  );

  return { moveToCatalog, error };
}
