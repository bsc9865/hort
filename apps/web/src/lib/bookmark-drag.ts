import { BULK_IDS_MAX } from '@hort/shared';
import { z } from 'zod';

/**
 * Bookmarks dragged from the list onto a collection (ADR 0100). The browser's own drag of the
 * title link or picture carries them, so the address still drops into other apps and tabs.
 */
export const BOOKMARK_DRAG_TYPE = 'application/x-hort-bookmarks';

const payloadSchema = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1).max(BULK_IDS_MAX),
});

export function writeBookmarkDrag(data: DataTransfer, ids: string[]): void {
  data.setData(BOOKMARK_DRAG_TYPE, JSON.stringify({ ids }));
}

/** While dragging the content cannot be read, only its type. */
export function isBookmarkDrag(data: DataTransfer | null): boolean {
  return data?.types.includes(BOOKMARK_DRAG_TYPE) ?? false;
}

export function readBookmarkDrag(data: DataTransfer): string[] | null {
  try {
    const parsed = payloadSchema.safeParse(JSON.parse(data.getData(BOOKMARK_DRAG_TYPE)));
    return parsed.success ? parsed.data.ids : null;
  } catch {
    // Not our JSON (another page's drag with the same type): nothing to drop.
    return null;
  }
}

/**
 * Which bookmarks a drag that starts on one of them takes: all selected ones when it is among
 * them, otherwise just that one.
 */
export function draggedIds(id: string, selected: readonly string[]): string[] {
  return selected.includes(id) ? [...selected] : [id];
}
