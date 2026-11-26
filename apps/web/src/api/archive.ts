import type { ArchiveSummary, SnapshotListResponse } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const archiveKeys = {
  all: ['archive'] as const,
  snapshots: (bookmarkId: string) => [...archiveKeys.all, 'snapshots', bookmarkId] as const,
  summary: () => [...archiveKeys.all, 'summary'] as const,
};

/** Snapshots of a bookmark; polls while the archive is being made. */
export function snapshotsQuery(bookmarkId: string) {
  return queryOptions({
    queryKey: archiveKeys.snapshots(bookmarkId),
    queryFn: ({ signal }): Promise<SnapshotListResponse> =>
      unwrap(
        api.GET('/bookmarks/{id}/snapshots', { params: { path: { id: bookmarkId } }, signal }),
      ),
    refetchInterval: (query) => (query.state.data?.archive?.state === 'pending' ? 2000 : false),
  });
}

export const archiveSummaryQuery = queryOptions({
  queryKey: archiveKeys.summary(),
  queryFn: ({ signal }): Promise<ArchiveSummary> => unwrap(api.GET('/archive/summary', { signal })),
});

/** Queues a new capture of the bookmark's page. */
export async function archiveNow(bookmarkId: string): Promise<void> {
  await unwrap(api.POST('/bookmarks/{id}/archive', { params: { path: { id: bookmarkId } } }));
}

/** Queues every bookmark without an archive; returns how many. */
export async function runArchiveBacklog(): Promise<number> {
  return (await unwrap(api.POST('/archive/run'))).scheduled;
}

/** "1.2 MB" style sizes. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)} ${units[unit] ?? 'B'}`;
}
