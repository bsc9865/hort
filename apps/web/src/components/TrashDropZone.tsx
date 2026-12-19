import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, bulkAction, undoBulk } from '../api/bookmarks.js';
import { collectionKeys } from '../api/collections.js';
import { dashboardKeys } from '../api/dashboard.js';
import { isBookmarkDrag, readBookmarkDrag } from '../lib/bookmark-drag.js';
import { TrashIcon } from './icons.js';
import { useToast } from './Toast.js';

/**
 * While a bookmark (or a selection) is dragged from the list, a drop zone appears at the bottom
 * of the window: dropping there moves them to the trash, with Undo (issue #7). The same bulk
 * action as Select → Trash; keyboard users keep the trash button and Select.
 */
export function TrashDropZone() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const start = (event: globalThis.DragEvent) => {
      if (isBookmarkDrag(event.dataTransfer)) setDragging(true);
    };
    const end = () => {
      setDragging(false);
      setOver(false);
    };
    document.addEventListener('dragstart', start);
    document.addEventListener('dragend', end);
    document.addEventListener('drop', end);
    return () => {
      document.removeEventListener('dragstart', start);
      document.removeEventListener('dragend', end);
      document.removeEventListener('drop', end);
    };
  }, []);

  const refresh = () =>
    Promise.all(
      [bookmarkKeys.all, collectionKeys.all, dashboardKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  const trash = useMutation({
    mutationFn: (ids: string[]) => bulkAction(ids, { type: 'trash' }),
    onSuccess: async (result) => {
      await refresh();
      const { operationId } = result;
      const message = t('bookmarks.droppedInTrash', { count: result.affected });
      if (result.affected === 0 || !operationId) {
        toast(result.affected === 0 ? t('bulk.nothingChanged') : message);
        return;
      }
      toast(message, {
        action: {
          label: t('bookmarks.undo'),
          onClick: () => {
            undoBulk(operationId).then(
              async (restored) => {
                await refresh();
                toast(t('bulk.undone', { count: restored }));
              },
              (error: unknown) => {
                console.warn('Undo failed', error);
                toast(t('bulk.undoFailed'));
              },
            );
          },
        },
      });
    },
    onError: (error) => {
      console.warn('Moving to the trash failed', error);
      toast(t('bookmarks.dropTrashFailed'));
    },
  });

  if (!dragging) return null;
  return (
    <div
      // A mouse shortcut only, like dropping on a collection (ADR 0100): not a focus stop.
      aria-hidden="true"
      data-testid="trash-drop-zone"
      onDragOver={(event: DragEvent) => {
        if (!isBookmarkDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDragLeave={(event: DragEvent) => {
        // Moving onto the icon or the text inside is not leaving.
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setOver(false);
      }}
      onDrop={(event: DragEvent) => {
        const ids = readBookmarkDrag(event.dataTransfer);
        setOver(false);
        setDragging(false);
        if (!ids) return;
        event.preventDefault();
        trash.mutate(ids);
      }}
      className={`fixed inset-x-0 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit items-center gap-3 rounded-full border-2 border-dashed px-6 py-4 text-sm font-semibold shadow-lg transition-colors ${
        over
          ? 'border-danger bg-danger-bg text-danger scale-105'
          : 'border-border bg-surface text-fg-secondary'
      }`}
    >
      <TrashIcon className="size-5" />
      {t('bookmarks.dropToTrash')}
    </div>
  );
}
