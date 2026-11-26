import { defineJob } from '@hort/jobs';
import { z } from 'zod';
import { ARCHIVE_BOOKMARK, archiveBookmark, type ArchiveDeps } from './service.js';

/**
 * Archives one bookmark. One at a time (`concurrency: 1`, the jobs share one browser), so
 * archive jobs never take every worker slot from metadata fetching.
 */
export function archiveJob(deps: ArchiveDeps) {
  return defineJob({
    type: ARCHIVE_BOOKMARK,
    payload: z.object({ bookmarkId: z.string() }),
    concurrency: 1,
    timeoutMs: 3 * 60 * 1000,
    async handler({ bookmarkId }) {
      await archiveBookmark(deps, bookmarkId);
    },
  });
}
