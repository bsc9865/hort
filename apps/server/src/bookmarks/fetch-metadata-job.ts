import { bookmarks, eq, type Db } from '@hort/db';
import { PermanentJobError, defineJob } from '@hort/jobs';
import { z } from 'zod';
import { FetchFailedError, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import type { Logger } from '../logger.js';
import type { MetadataService } from '../metadata/service.js';
import { enqueueTagSuggestions } from '../ai/job.js';
import type { Config } from '../config.js';
import { enqueueApplyRules } from '../rules/job.js';
import { enqueueWaybackSave } from '../wayback/save.js';

export const FETCH_METADATA = 'fetch-metadata';

/** Client errors that will not change on retry (gone, forbidden, not found, …). */
function isPermanent(error: unknown): boolean {
  if (error instanceof UrlNotAllowedError) return true;
  return (
    error instanceof FetchFailedError &&
    error.kind === 'http_status' &&
    error.status !== undefined &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

/**
 * Fetches favicon, preview image and – if the user left them empty – title and description
 * for a bookmark. User-entered values are never overwritten. With `applyRules` (new bookmarks,
 * not imports), the on-save rules (ADR 0045) and AI tag suggestions (ADR 0048) run afterwards –
 * also when the page could not be loaded – so they see the loaded title.
 */
export function fetchMetadataJob(deps: {
  db: Db;
  config: Config;
  metadata: MetadataService;
  logger: Logger;
}) {
  return defineJob({
    type: FETCH_METADATA,
    payload: z.object({ bookmarkId: z.string(), applyRules: z.boolean().optional() }),
    timeoutMs: 30_000,
    async handler({ bookmarkId, applyRules }, { signal, isLastAttempt }) {
      const { db } = deps;
      const bookmark = db.select().from(bookmarks).where(eq(bookmarks.id, bookmarkId)).get();
      if (!bookmark || bookmark.status === 'trashed') return;
      // Notes and uploads have no page to load (ADR 0060).
      if (bookmark.type !== 'link') {
        db.update(bookmarks)
          .set({ metadataState: 'done' })
          .where(eq(bookmarks.id, bookmarkId))
          .run();
        if (applyRules) enqueueApplyRules(db, bookmarkId);
        return;
      }
      const done = () => {
        if (!applyRules) return;
        enqueueApplyRules(db, bookmarkId);
        // AI tag suggestions (ADR 0048) read the loaded title and description.
        enqueueTagSuggestions(db, deps.config, bookmarkId);
        // A public copy at the Wayback Machine, if the person opted in (ADR 0097).
        enqueueWaybackSave(db, bookmarkId);
      };

      try {
        const meta = await deps.metadata.fetch(bookmark.url, signal);
        // Re-read: the user may have edited the bookmark while the page was loading.
        const current = db.select().from(bookmarks).where(eq(bookmarks.id, bookmarkId)).get();
        if (current?.url !== bookmark.url) {
          done();
          return;
        }
        db.update(bookmarks)
          .set({
            // Only fill fields the user left empty.
            title: current.title !== '' ? current.title : (meta.title ?? ''),
            description:
              current.description !== '' ? current.description : (meta.description ?? ''),
            // Keep existing images (e.g. favicons embedded in an import) when the page has none.
            faviconAssetId: meta.faviconAssetId ?? current.faviconAssetId,
            previewImageAssetId: meta.previewImageAssetId ?? current.previewImageAssetId,
            metadataState: 'done',
          })
          .where(eq(bookmarks.id, bookmarkId))
          .run();
        done();
      } catch (error) {
        const permanent = isPermanent(error);
        if (permanent || isLastAttempt) {
          db.update(bookmarks)
            .set({ metadataState: 'failed' })
            .where(eq(bookmarks.id, bookmarkId))
            .run();
          done();
        }
        if (permanent) {
          throw new PermanentJobError(error instanceof Error ? error.message : String(error), {
            cause: error,
          });
        }
        throw error;
      }
    },
  });
}
