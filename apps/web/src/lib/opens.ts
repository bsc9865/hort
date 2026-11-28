import { api } from '../api/client.js';

/**
 * Counts that a bookmark was opened from Hort (ADR 0049). Fire and forget: `keepalive` lets the
 * request finish while the page navigates; the server ignores it when tracking is turned off.
 */
export function recordOpen(bookmarkId: string): void {
  api
    .POST('/bookmarks/{id}/opened', { params: { path: { id: bookmarkId } }, keepalive: true })
    .catch((error: unknown) => {
      // Counting is best effort and must never get in the way of opening the link.
      console.warn('Could not count the opening', error);
    });
}

/** Click handlers for a link to a bookmark: left, middle (new tab) and keyboard Enter. */
export function openTracking(bookmarkId: string) {
  return {
    onClick: () => {
      recordOpen(bookmarkId);
    },
    onAuxClick: (event: { button: number }) => {
      if (event.button === 1) recordOpen(bookmarkId);
    },
  };
}
