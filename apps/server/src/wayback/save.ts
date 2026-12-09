import { bookmarks, eq, users, type Db, type DbExecutor } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { parseUserSettings } from '@hort/shared';
import { z } from 'zod';
import { isExcluded } from '../archive/service.js';
import { resolveAllowed } from '../archive/proxy.js';
import { defaultIsAllowedAddress, safeFetch } from '../fetch/safe-fetch.js';
import type { Logger } from '../logger.js';

export const WAYBACK_SAVE = 'wayback-save';

/** Queues "Save Page Now" for a new bookmark when its owner opted in (ADR 0097). */
export function enqueueWaybackSave(db: DbExecutor, bookmarkId: string): void {
  const row = db
    .select({ type: bookmarks.type, settings: users.settings })
    .from(bookmarks)
    .innerJoin(users, eq(users.id, bookmarks.userId))
    .where(eq(bookmarks.id, bookmarkId))
    .get();
  if (row?.type !== 'link' || !parseUserSettings(row.settings).waybackSave) return;
  enqueueJob(
    db,
    WAYBACK_SAVE,
    { bookmarkId },
    { dedupeKey: `${WAYBACK_SAVE}:${bookmarkId}`, maxAttempts: 2, priority: -2 },
  );
}

/**
 * Asks the Wayback Machine to archive the page. Never for addresses in private networks or on
 * the person's exclusion list – those must not leave the house, whatever the server may fetch
 * itself (ALLOW_PRIVATE_NETWORKS).
 */
export function waybackSaveJob(deps: {
  db: Db;
  saveUrl: string;
  logger: Logger;
  /** Which addresses the request to the Wayback Machine may reach (tests: the fixture). */
  isAllowedAddress?: ((address: string) => boolean) | undefined;
}) {
  return defineJob({
    type: WAYBACK_SAVE,
    payload: z.object({ bookmarkId: z.string() }),
    timeoutMs: 90_000,
    async handler({ bookmarkId }) {
      const row = deps.db
        .select({ url: bookmarks.url, status: bookmarks.status, settings: users.settings })
        .from(bookmarks)
        .innerJoin(users, eq(users.id, bookmarks.userId))
        .where(eq(bookmarks.id, bookmarkId))
        .get();
      if (!row || row.status === 'trashed') return;
      const settings = parseUserSettings(row.settings);
      if (!settings.waybackSave || isExcluded(row.url, settings.archiveExcludedDomains)) return;
      let host: string;
      try {
        const url = new URL(row.url);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
        host = url.hostname;
      } catch {
        return;
      }
      try {
        // Always the public-only rule here, also when the server may fetch private addresses.
        await resolveAllowed(host, defaultIsAllowedAddress);
      } catch {
        return; // Private, reserved or unknown: not sent.
      }
      const response = await safeFetch(`${deps.saveUrl.replace(/\/$/, '')}/${row.url}`, {
        maxBytes: 64 * 1024,
        timeoutMs: 80_000,
        headersOnly: true,
        allowErrorStatus: true,
        ...(deps.isAllowedAddress ? { isAllowedAddress: deps.isAllowedAddress } : {}),
      });
      if (response.status >= 400) {
        deps.logger.error('Wayback save failed', { bookmarkId, status: response.status });
        if (response.status === 429 || response.status >= 500) {
          throw new Error(`Wayback Machine answered HTTP ${String(response.status)}`);
        }
      }
    },
  });
}
