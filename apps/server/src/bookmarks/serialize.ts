import type { BookmarkRow } from '@hort/db';
import type { Bookmark } from '@hort/shared';
import { assetUrl } from '../assets/store.js';

/** Database row → public API representation. */
export function toApiBookmark(row: BookmarkRow): Bookmark {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    description: row.description,
    note: row.note,
    type: row.type,
    status: row.status,
    readState: row.readState,
    pinned: row.pinned,
    source: row.source,
    faviconUrl: assetUrl(row.faviconAssetId),
    previewImageUrl: assetUrl(row.previewImageAssetId),
    metadataState: row.metadataState,
    openCount: row.openCount,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
